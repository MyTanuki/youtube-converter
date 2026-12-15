package io.github.mytanuki.tonecut

import android.Manifest
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import org.json.JSONObject
import java.io.File
import java.nio.file.Path
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Native side of src/platform/android.js (see the CONTRACT comment at the top of that file).
 *
 * Threading: Capacitor runs @PluginMethod bodies on its single plugin thread, so anything
 * slow (yt-dlp, file copies, MediaStore, resolver queries) is moved to our own executors and
 * the call is resolved from there. Activity/UI work goes through runOnUiThread.
 *
 * Errors use only the adapter's codes: ytdlp-failed, offline, permission-denied, cancelled,
 * unsupported.
 */
@CapacitorPlugin(
    name = "ToneCut",
    permissions = [
        Permission(strings = [Manifest.permission.WRITE_EXTERNAL_STORAGE], alias = ToneCutPlugin.STORAGE_ALIAS),
    ],
)
class ToneCutPlugin : Plugin() {

    private lateinit var cacheRoot: File
    private lateinit var dlRoot: File
    private lateinit var sharedRoot: File
    private lateinit var outRoot: File
    private lateinit var runner: YtDlpRunner
    private lateinit var writer: ChunkWriter
    private lateinit var saver: MediaSaver
    private lateinit var shareIntake: ShareIntake

    /** Ordered work: chunk writes, saves, cache sweep. */
    private val io: ExecutorService = Executors.newSingleThreadExecutor(YtDlpRunner.namedFactory("tonecut-io"))
    /** Long independent work: resolver queries for setAsSound. */
    private val bg: ExecutorService = Executors.newCachedThreadPool(YtDlpRunner.namedFactory("tonecut-bg"))
    /**
     * Shared-file copies, one at a time and in arrival order: a second quick share waits
     * for the first copy, then replaces it (ShareIntake deletes earlier shared/ folders
     * before copying), so two shares can neither delete each other's file mid-copy nor be
     * delivered out of order.
     */
    private val shareExec: ExecutorService = Executors.newSingleThreadExecutor(YtDlpRunner.namedFactory("tonecut-share"))

    /** Only touched on Capacitor's plugin thread (see deliverShare/getPendingShare). */
    private val shareLock = Any()
    private var pendingShare: JSObject? = null

    override fun load() {
        cacheRoot = context.cacheDir
        dlRoot = File(cacheRoot, Validators.DIR_DL)
        sharedRoot = File(cacheRoot, Validators.DIR_SHARED)
        outRoot = File(cacheRoot, Validators.DIR_OUT)
        for (d in listOf(dlRoot, sharedRoot, outRoot)) d.mkdirs()

        runner = YtDlpRunner(context, dlRoot)
        writer = ChunkWriter(outRoot)
        saver = MediaSaver(context)
        shareIntake = ShareIntake(context, sharedRoot, shareExec)

        // Stale files from earlier runs (older than 24 h).
        runIo {
            for (d in listOf(dlRoot, sharedRoot, outRoot)) SafeFiles.sweepStale(d.toPath())
        }
        runner.warmUp()

        // Cold start: the launching intent may be a share. Kept until getPendingShare().
        // (MainActivity already neutralised it when the activity is restored from saved
        // state, so a share is not re-delivered after process death.)
        takeShare(activity?.intent)
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        takeShare(intent)
    }

    /** Main thread. Handles a share intent once, then clears it on the activity. */
    private fun takeShare(intent: Intent?) {
        try {
            if (intent == null) return
            val handled = shareIntake.handle(intent) { deliverShare(it) }
            val act = activity
            if (handled && act != null && act.intent === intent) {
                act.intent = Intent(intent).setAction(null)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "share intent ignored", t)
        }
    }

    override fun handleOnDestroy() {
        // The bridge (and this plugin instance) goes away with the activity: stop the
        // download, drop unfinished writes and release the threads.
        runner.shutdown()
        runIo { writer.abortAll() }
        io.shutdown()
        bg.shutdown()
        shareExec.shutdown()
        super.handleOnDestroy()
    }

    // ------------------------------------------------------------------ fetch

    @PluginMethod
    fun fetchMedia(call: PluginCall) {
        val url = Validators.validateSourceUrl(call.getString("url"))
        if (url == null) {
            call.reject("unsupported: only http(s) links to the supported platforms are allowed", ToneCutException.UNSUPPORTED)
            return
        }
        runner.fetch(
            url,
            onProgress = { ratio, eta ->
                val data = JSObject()
                data.put("ratio", ratio)
                if (eta != null) data.put("etaSec", eta) else data.put("etaSec", JSONObject.NULL)
                // Post to the plugin thread, like every other plugin call (not a pool thread).
                try {
                    bridge.execute(Runnable {
                        try {
                            notifyListeners(EVENT_FETCH_PROGRESS, data)
                        } catch (t: Throwable) {
                            Log.w(TAG, "progress delivery failed", t)
                        }
                    })
                } catch (t: Throwable) {
                    Log.w(TAG, "could not post progress", t)
                }
            },
            onResult = { result, error ->
                if (result != null) {
                    val ret = JSObject()
                    ret.put("path", result.file.absolutePath)
                    ret.put("filename", result.filename)
                    ret.put("size", result.size)
                    call.resolve(ret)
                } else {
                    reject(call, error ?: ToneCutException(ToneCutException.YTDLP_FAILED, "Download failed"))
                }
            },
        )
    }

    @PluginMethod
    fun cancelFetch(call: PluginCall) {
        runner.cancel()
        call.resolve()
    }

    @PluginMethod
    fun ytdlpVersion(call: PluginCall) {
        val queued = runner.submit {
            try {
                val ret = JSObject()
                ret.put("version", runner.version())
                call.resolve(ret)
            } catch (t: Throwable) {
                reject(call, t, ToneCutException.YTDLP_FAILED)
            }
        }
        if (!queued) call.reject("The download engine is shutting down", ToneCutException.YTDLP_FAILED)
    }

    @PluginMethod
    fun updateYtdlp(call: PluginCall) {
        val queued = runner.submit {
            try {
                val ret = JSObject()
                ret.put("version", runner.update())
                call.resolve(ret)
            } catch (t: Throwable) {
                reject(call, t, ToneCutException.YTDLP_FAILED)
            }
        }
        if (!queued) call.reject("The download engine is shutting down", ToneCutException.YTDLP_FAILED)
    }

    // ------------------------------------------------------------------ chunked write

    @PluginMethod
    fun beginWrite(call: PluginCall) {
        val name = call.getString("name")
        runIo(call) {
            val ret = JSObject()
            ret.put("id", writer.begin(name))
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun appendChunk(call: PluginCall) {
        val id = call.getString("id")
        val base64 = call.getString("base64")
        runIo(call) {
            writer.append(id, base64)
            call.resolve()
        }
    }

    @PluginMethod
    fun endWrite(call: PluginCall) {
        val id = call.getString("id")
        runIo(call) {
            val file = writer.end(id)
            val ret = JSObject()
            ret.put("path", file.absolutePath)
            call.resolve(ret)
        }
    }

    // ------------------------------------------------------------------ save / share / sound

    @PluginMethod
    fun saveToLibrary(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
            getPermissionState(STORAGE_ALIAS) != PermissionState.GRANTED
        ) {
            requestPermissionForAlias(STORAGE_ALIAS, call, "storagePermissionCallback")
            return
        }
        doSave(call)
    }

    /** Called by Capacitor after the WRITE_EXTERNAL_STORAGE prompt (API 26-28 only). */
    @PermissionCallback
    fun storagePermissionCallback(call: PluginCall) {
        if (getPermissionState(STORAGE_ALIAS) == PermissionState.GRANTED) {
            doSave(call)
        } else {
            call.reject("permission-denied: storage permission was not granted", ToneCutException.PERMISSION_DENIED)
        }
    }

    private fun doSave(call: PluginCall) {
        val path = call.getString("path")
        val displayName = call.getString("displayName")
        val mimeRaw = call.getString("mime")
        val collectionRaw = call.getString("collection")
        runIo(call) {
            val src = requireCacheFile(path)
            val mime = Validators.normalizeMime(mimeRaw, allowVideo = false, requireKnown = true)
                ?: throw ToneCutException(ToneCutException.UNSUPPORTED, "Only audio files can be saved")
            val collection = Validators.parseCollection(collectionRaw)
                ?: throw ToneCutException(ToneCutException.UNSUPPORTED, "Unknown collection")
            val name = Validators.displayNameFor(displayName, mime)
            val uri = saver.save(src.toFile(), name, mime, collection)
            val ret = JSObject()
            ret.put("contentUri", uri.toString())
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun shareFile(call: PluginCall) {
        val path = call.getString("path")
        val mimeRaw = call.getString("mime")
        runIo(call) {
            val file = requireCacheFile(path).toFile()
            val mime = Validators.normalizeMime(mimeRaw, allowVideo = true, requireKnown = false)
                ?: throw ToneCutException(ToneCutException.UNSUPPORTED, "Only audio or video files can be shared")
            val uri = FileProvider.getUriForFile(context, context.packageName + ".fileprovider", file)
            val send = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                clipData = ClipData.newRawUri(file.name, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            val chooser = Intent.createChooser(send, null).apply {
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            onUi(call) { act ->
                act.startActivity(chooser)
                call.resolve()
            }
        }
    }

    @PluginMethod
    fun setAsSound(call: PluginCall) {
        val type = Validators.parseSoundType(call.getString("type"))
        val contentUri: String? = call.getString("contentUri")
        if (contentUri == null || type == null || !Validators.isMediaStoreAudioUri(contentUri)) {
            call.reject("unsupported: expected a MediaStore audio URI and ringtone|notification|alarm", ToneCutException.UNSUPPORTED)
            return
        }
        val uriString: String = contentUri
        runBg(call) {
            val result = SoundSetter.set(context, Uri.parse(uriString), type)
            val ret = JSObject()
            ret.put("result", result)
            call.resolve(ret)
        }
    }

    @PluginMethod
    fun openWriteSettings(call: PluginCall) {
        onUi(call) { act ->
            val intent = Intent(Settings.ACTION_MANAGE_WRITE_SETTINGS, Uri.parse("package:" + act.packageName))
            try {
                act.startActivity(intent)
                call.resolve()
            } catch (e: ActivityNotFoundException) {
                call.reject("unsupported: this phone has no write-settings screen", ToneCutException.UNSUPPORTED)
            }
        }
    }

    // ------------------------------------------------------------------ share intake

    @PluginMethod
    fun getPendingShare(call: PluginCall) {
        val data = synchronized(shareLock) {
            val p = pendingShare
            pendingShare = null
            p
        }
        call.resolve(data ?: JSObject())
    }

    /**
     * Any thread. The emit-vs-store decision is posted to Capacitor's plugin thread
     * (Bridge.execute = taskHandler.post, the "CapacitorPlugins" thread), which is also where
     * addListener/removeListener and getPendingShare run. So hasListeners() sees the same
     * listener state the JS calls produced, in order, and a share is delivered exactly once:
     * as an event if JS listens, else via getPendingShare. [shareLock] is kept only as a
     * guard should that threading ever change; on one thread it is uncontended.
     */
    private fun deliverShare(data: JSObject) {
        val task = Runnable {
            try {
                synchronized(shareLock) {
                    if (hasListeners(EVENT_SHARE_RECEIVED)) {
                        pendingShare = null
                        notifyListeners(EVENT_SHARE_RECEIVED, data)
                    } else {
                        pendingShare = data // newest share wins
                    }
                }
            } catch (t: Throwable) {
                Log.w(TAG, "share delivery failed", t)
            }
        }
        try {
            bridge.execute(task)
        } catch (t: Throwable) {
            Log.w(TAG, "could not post share delivery", t)
        }
    }

    // ------------------------------------------------------------------ clipboard

    @PluginMethod
    fun readClipboard(call: PluginCall) {
        onUi(call) { act ->
            // Android 10+ only lets the focused foreground app read the clipboard; enforce the
            // same rule on every version so a background page can never read it.
            if (act.isFinishing || !act.hasWindowFocus()) {
                call.reject("permission-denied: the app is not in the foreground", ToneCutException.PERMISSION_DENIED)
                return@onUi
            }
            val cm = act.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
            val clip = try {
                cm?.primaryClip
            } catch (e: SecurityException) {
                null
            }
            var text = ""
            if (clip != null && clip.itemCount > 0) {
                text = clip.getItemAt(0).text?.toString() ?: ""
            }
            if (text.length > MAX_CLIPBOARD_CHARS) text = text.substring(0, MAX_CLIPBOARD_CHARS)
            val ret = JSObject()
            ret.put("text", text)
            call.resolve(ret)
        }
    }

    // ------------------------------------------------------------------ helpers

    private fun requireCacheFile(path: String?): Path {
        return Validators.resolveCachePath(cacheRoot.toPath(), path, Validators.ALL_CACHE_DIRS)
            ?: throw ToneCutException(ToneCutException.PERMISSION_DENIED, "permission-denied: file is not inside the app cache")
    }

    private fun runIo(block: () -> Unit) {
        try {
            io.execute {
                try {
                    block()
                } catch (t: Throwable) {
                    Log.w(TAG, "io task failed", t)
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "io executor rejected a task", t)
        }
    }

    /** Runs [block] on the ordered IO thread and turns any exception into a reject. */
    private fun runIo(call: PluginCall, block: () -> Unit) = runOn(io, call, block)

    private fun runBg(call: PluginCall, block: () -> Unit) = runOn(bg, call, block)

    private fun runOn(executor: ExecutorService, call: PluginCall, block: () -> Unit) {
        try {
            executor.execute {
                try {
                    block()
                } catch (t: Throwable) {
                    reject(call, t, ToneCutException.NATIVE_FAILED)
                }
            }
        } catch (t: Throwable) {
            call.reject("The app is shutting down", ToneCutException.NATIVE_FAILED)
        }
    }

    private fun onUi(call: PluginCall, block: (AppCompatActivity) -> Unit) {
        val act = activity
        if (act == null) {
            call.reject("No activity", ToneCutException.NATIVE_FAILED)
            return
        }
        act.runOnUiThread {
            try {
                block(act)
            } catch (t: Throwable) {
                reject(call, t, ToneCutException.NATIVE_FAILED)
            }
        }
    }

    private fun reject(call: PluginCall, e: Throwable, fallbackCode: String = ToneCutException.NATIVE_FAILED) {
        try {
            if (e is ToneCutException) {
                call.reject(e.message ?: e.code, e.code)
            } else {
                Log.w(TAG, "${call.methodName} failed", e)
                val code = when (e) {
                    is SecurityException -> ToneCutException.PERMISSION_DENIED
                    else -> fallbackCode
                }
                call.reject("${e.javaClass.simpleName}: ${(e.message ?: "").take(200)}", code)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "reject failed", t)
        }
    }

    companion object {
        const val STORAGE_ALIAS = "storage"
        const val EVENT_FETCH_PROGRESS = "fetchProgress"
        const val EVENT_SHARE_RECEIVED = "shareReceived"
        private const val TAG = "ToneCut"
        private const val MAX_CLIPBOARD_CHARS = 4096
    }
}
