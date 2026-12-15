package io.github.mytanuki.tonecut

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import com.getcapacitor.JSObject
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ExecutorService

/**
 * "Share to ToneCut": turns an ACTION_SEND intent into the adapter payload
 *   {kind:'url', text}  or  {kind:'file', path, name, mime, size}.
 * Only EXTRA_TEXT and EXTRA_STREAM are read; everything else in the intent is ignored.
 * Shared streams are copied to cacheDir/shared/<id>/<name> on [executor] with a size cap.
 * [executor] must be single-threaded: each copy first deletes earlier shared/ folders, which
 * is only safe (and keeps deliveries in arrival order) when copies never overlap.
 * Nothing in here may crash the app: every entry point catches Throwable.
 */
class ShareIntake(
    context: Context,
    private val sharedRoot: File,
    private val executor: ExecutorService,
) {
    private val appContext: Context = context.applicationContext

    /**
     * Handles [intent] if it is a share; [deliver] is called (possibly later, on a background
     * thread) with the payload. Returns true when the intent was a share we accepted.
     * The caller should neutralise the activity's intent afterwards (see ToneCutPlugin).
     */
    fun handle(intent: Intent?, deliver: (JSObject) -> Unit): Boolean = try {
        handleUnsafe(intent, deliver)
    } catch (t: Throwable) {
        Log.w(TAG, "share intent rejected", t)
        false
    }

    private fun handleUnsafe(intent: Intent?, deliver: (JSObject) -> Unit): Boolean {
        if (intent == null || intent.action != Intent.ACTION_SEND) return false
        if ((intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false

        val type = intent.type?.lowercase() ?: ""
        val stream = streamExtra(intent)
        if (stream == null || type.startsWith("text/")) {
            val text = textExtra(intent) ?: return false
            val payload = JSObject()
            payload.put("kind", "url")
            payload.put("text", text)
            // Same single-thread executor as file shares, so deliveries keep arrival order
            // and the newest share wins (a text share cannot overtake a file still copying).
            executor.execute {
                try {
                    deliver(payload)
                } catch (t: Throwable) {
                    Log.w(TAG, "shared text rejected", t)
                }
            }
            return true
        }
        if (!acceptableStream(stream)) return false
        executor.execute {
            try {
                val payload = copyStream(stream, type)
                if (payload != null) deliver(payload)
            } catch (t: Throwable) {
                Log.w(TAG, "shared file rejected", t)
            }
        }
        return true
    }

    private fun textExtra(intent: Intent): String? {
        val text = (intent.getCharSequenceExtra(Intent.EXTRA_TEXT) ?: return null).toString().trim()
        if (text.isEmpty()) return null
        return if (text.length > MAX_TEXT) text.substring(0, MAX_TEXT) else text
    }

    @Suppress("DEPRECATION")
    private fun streamExtra(intent: Intent): Uri? = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
        } else {
            intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
        }
    } catch (t: Throwable) {
        null // malformed extras (BadParcelableException, ClassCastException, ...)
    }

    /** content:// only (a file:// URI could name our own private files), never our own provider. */
    private fun acceptableStream(uri: Uri): Boolean {
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
        val authority = uri.authority ?: return false
        return authority != appContext.packageName + ".fileprovider"
    }

    private fun copyStream(uri: Uri, intentType: String): JSObject? {
        val resolver = appContext.contentResolver
        val resolverType = try {
            resolver.getType(uri)
        } catch (t: Throwable) {
            null
        }

        var displayName: String? = null
        var declaredSize = -1L
        try {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val si = c.getColumnIndex(OpenableColumns.SIZE)
                    if (ni >= 0 && !c.isNull(ni)) displayName = c.getString(ni)
                    if (si >= 0 && !c.isNull(si)) declaredSize = c.getLong(si)
                }
            }
        } catch (t: Throwable) {
            // name/size are optional
        }
        if (declaredSize > MAX_BYTES) return null

        val mime = Validators.mimeForSharedFile(resolverType, intentType, displayName) ?: return null
        val (stem, ext) = Validators.splitExtension(displayName ?: "")
        val finalExt = ext ?: Validators.defaultExtension(mime) ?: "bin"
        val name = Validators.sanitizeTitle(stem.ifEmpty { "shared" }) + "." + finalExt

        // A new share replaces the previous one: drop earlier copies first.
        sharedRoot.listFiles()?.forEach { SafeFiles.deleteTree(it.toPath()) }

        val dir = File(sharedRoot, UUID.randomUUID().toString().replace("-", ""))
        if (!dir.mkdirs()) return null
        val dest = File(dir, name)
        var copied = 0L
        try {
            val input = resolver.openInputStream(uri) ?: throw IOException("no input stream")
            input.use { i ->
                dest.outputStream().use { o ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = i.read(buf)
                        if (n < 0) break
                        copied += n
                        if (copied > MAX_BYTES) throw IOException("shared file is larger than the limit")
                        o.write(buf, 0, n)
                    }
                }
            }
        } catch (t: Throwable) {
            SafeFiles.deleteTree(dir.toPath())
            throw t
        }
        if (copied == 0L) {
            SafeFiles.deleteTree(dir.toPath())
            return null
        }
        val payload = JSObject()
        payload.put("kind", "file")
        payload.put("path", dest.absolutePath)
        payload.put("name", name)
        payload.put("mime", mime)
        payload.put("size", copied)
        return payload
    }

    companion object {
        private const val TAG = "ToneCutShare"
        const val MAX_BYTES: Long = 600L * 1024 * 1024
        const val MAX_TEXT = 4096
    }
}
