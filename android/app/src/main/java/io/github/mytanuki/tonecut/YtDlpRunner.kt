package io.github.mytanuki.tonecut

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.util.Log
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLException
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.ThreadFactory
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/**
 * Runs yt-dlp (youtubedl-android) for one link at a time. The argv is YtDlpArgs.build();
 * the URL is passed as the request URL after "--" and is never put into a shell string.
 *
 * Every task catches Throwable, so a Java Error (e.g. UnsatisfiedLinkError while the library
 * unpacks Python) can neither kill a pool thread unhandled nor leave a JS promise hanging:
 * a fetch's onResult is always called exactly once.
 */
class YtDlpRunner(context: Context, private val dlRoot: File) {

    class Result(val file: File, val filename: String, val size: Long)

    private class Job(val id: String, val dir: File) {
        val cancelled = AtomicBoolean(false)
        val timedOut = AtomicBoolean(false)
        /** Set when yt-dlp prints "File is larger than max-filesize" (stdout, exit 0). */
        val tooLarge = AtomicBoolean(false)
        @Volatile var lastEmitMs = 0L
        @Volatile var lastRatio = -1.0
    }

    private val appContext: Context = context.applicationContext
    private val pool: ExecutorService = Executors.newCachedThreadPool(namedFactory("tonecut-ytdlp"))
    private val timer: ScheduledExecutorService =
        Executors.newSingleThreadScheduledExecutor(namedFactory("tonecut-ytdlp-timer"))
    @Volatile private var cliVersion: String? = null
    /** dl/<id> of the most recent successful job: JS may still be reading it. */
    @Volatile private var lastResultDir: File? = null

    // Download/update exclusion, guarded by stateLock. Times use System.nanoTime().
    private val stateLock = Any()
    private var downloading = false
    private var updateInFlight = false
    private var updateStartedNanos = 0L

    private val current = AtomicReference<Job?>(null)
    /** Each fetch() gets a number; cancel() marks every fetch up to the latest as cancelled. */
    private val fetchSeq = AtomicLong(0)
    private val cancelledUpTo = AtomicLong(0)

    /** Unzips Python/yt-dlp in the background so the first fetch starts faster. */
    fun warmUp() {
        submit {
            try {
                ensureInit()
            } catch (t: Throwable) {
                Log.w(TAG, "yt-dlp init failed", t)
            }
        }
    }

    /**
     * Starts a download. [url] must already have passed Validators.validateSourceUrl.
     * [onProgress] and [onResult] are called on background threads; [onResult] exactly once.
     * If another job is still finishing (for example right after a cancel), waits up to
     * [BUSY_WAIT_MS] for it before failing with a "busy:" message.
     */
    fun fetch(
        url: String,
        onProgress: (ratio: Double, etaSec: Long?) -> Unit,
        onResult: (Result?, ToneCutException?) -> Unit,
    ) {
        val seq = fetchSeq.incrementAndGet()
        val delivered = AtomicBoolean(false)
        val finish: (Result?, ToneCutException?) -> Unit = { r, e ->
            if (delivered.compareAndSet(false, true)) {
                try {
                    onResult(r, e)
                } catch (t: Throwable) {
                    Log.w(TAG, "fetch result listener failed", t)
                }
            }
        }
        val queued = submit {
            var acquired = false
            var job: Job? = null
            try {
                acquired = acquireDownload()
                if (!acquired) {
                    finish(null, busyError())
                } else {
                    val id = UUID.randomUUID().toString().replace("-", "")
                    val j = Job(id, File(dlRoot, id))
                    job = j
                    current.set(j)
                    if (cancelledUpTo.get() >= seq) j.cancelled.set(true)
                    val outcome = runJob(j, url, onProgress)
                    if (outcome.first != null) lastResultDir = j.dir
                    // Deliver BEFORE releasing the slot, so a queued fetch cannot start (and
                    // clear dl/) between the result and its delivery.
                    finish(outcome.first, outcome.second)
                }
            } catch (t: Throwable) {
                Log.w(TAG, "fetch task failed", t)
                finish(null, ToneCutException(ToneCutException.YTDLP_FAILED, "Download failed", t))
            } finally {
                // Whatever happened after acquireDownload(), release (finish() is idempotent).
                val j = job
                if (j != null) current.compareAndSet(j, null)
                if (acquired) releaseDownload()
            }
        }
        if (!queued) {
            finish(null, ToneCutException(ToneCutException.YTDLP_FAILED, "The download engine is shutting down"))
        }
    }

    /** Cancels the running (or queued) download, if any. */
    fun cancel() {
        cancelledUpTo.set(fetchSeq.get())
        val job = current.get() ?: return
        job.cancelled.set(true)
        destroy(job)
    }

    /**
     * Installed yt-dlp version (blocking; call off the main thread). The library's version()
     * only knows versions written by its updater, so before the first update this asks the
     * bundled yt-dlp itself (`yt-dlp --version`, no URL; executeImpl has no URL check) and
     * caches the answer.
     */
    fun version(): String {
        ensureInit()
        val fromPrefs = try {
            YoutubeDL.getInstance().version(appContext)
        } catch (t: Throwable) {
            null
        }
        if (!fromPrefs.isNullOrBlank()) return fromPrefs.trim()
        cliVersion?.let { return it }
        val request = YoutubeDLRequest(emptyList<String>())
        request.addOption("--version")
        val response = YoutubeDL.getInstance().execute(request, null, null)
        val v = response.out.trim().lineSequence().firstOrNull()?.trim().orEmpty()
        if (v.isNotEmpty()) cliVersion = v
        return v
    }

    /** Runs [block] on the runner's pool. Returns false if the pool refused the task. */
    fun submit(block: () -> Unit): Boolean = try {
        pool.execute {
            try {
                block()
            } catch (t: Throwable) {
                Log.w(TAG, "task failed", t)
            }
        }
        true
    } catch (t: Throwable) {
        Log.w(TAG, "pool rejected a task", t)
        false
    }

    /**
     * Updates yt-dlp from the official STABLE release (user-tapped only, decision D3).
     * Blocking for at most [UPDATE_TIMEOUT_MS]; call off the main thread. Returns the
     * installed version afterwards.
     *
     * The library's updater reads the GitHub API with no timeout, so the update runs in its
     * own Future. On timeout this call fails with "timeout:"; the update thread keeps running
     * and fetch() reports busy only while it really runs, and never longer than
     * [UPDATE_STALE_MS] (after that a hung update no longer blocks downloads).
     */
    fun update(): String {
        if (!isOnline()) throw ToneCutException(ToneCutException.OFFLINE, "offline: no network")
        if (!startUpdate()) throw busyError()
        val future: Future<*>
        try {
            future = pool.submit(Callable<Unit> {
                try {
                    ensureInit()
                    YoutubeDL.getInstance().updateYoutubeDL(appContext, YoutubeDL.UpdateChannel.STABLE)
                    cliVersion = null
                } finally {
                    endUpdate()
                }
                Unit
            })
        } catch (t: Throwable) {
            endUpdate()
            throw ToneCutException(ToneCutException.YTDLP_FAILED, "Engine update could not start", t)
        }
        try {
            future.get(UPDATE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
        } catch (e: TimeoutException) {
            // Do not interrupt: the updater may be mid-write on the yt-dlp file. The update
            // thread keeps running and clears updateInFlight itself when it ends. Meanwhile:
            // - another update() fails with "busy:" until it ends (no stale override, so two
            //   updaters never write the same file);
            // - fetch() fails with "busy:" until it ends or UPDATE_STALE_MS has passed since it
            //   started, whichever is first; after that downloads run alongside the hung update.
            future.cancel(false)
            throw ToneCutException(ToneCutException.YTDLP_FAILED, "timeout: the engine update took longer than 60 seconds")
        } catch (e: ExecutionException) {
            val cause = e.cause ?: e
            if (cause is ToneCutException) throw cause
            val text = cause.toString() + " " + (cause.cause?.toString() ?: "")
            if (Validators.looksOffline(text)) {
                throw ToneCutException(ToneCutException.OFFLINE, "offline: could not reach the update server", cause)
            }
            throw ToneCutException(ToneCutException.YTDLP_FAILED, "Engine update failed: ${(cause.message ?: "").take(200)}", cause)
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            throw ToneCutException(ToneCutException.YTDLP_FAILED, "Engine update interrupted", e)
        }
        return version()
    }

    fun shutdown() {
        cancel()
        pool.shutdown()
        timer.shutdownNow()
    }

    // ------------------------------------------------------------------ state

    private fun tryStartDownload(): Boolean = synchronized(stateLock) {
        val updateBlocks = updateInFlight &&
            System.nanoTime() - updateStartedNanos < TimeUnit.MILLISECONDS.toNanos(UPDATE_STALE_MS)
        if (downloading || updateBlocks) {
            false
        } else {
            downloading = true
            true
        }
    }

    private fun releaseDownload() = synchronized(stateLock) { downloading = false }

    private fun startUpdate(): Boolean = synchronized(stateLock) {
        if (downloading || updateInFlight) {
            false
        } else {
            updateInFlight = true
            updateStartedNanos = System.nanoTime()
            true
        }
    }

    private fun endUpdate() = synchronized(stateLock) { updateInFlight = false }

    private fun acquireDownload(): Boolean {
        // Monotonic clock: wall-clock changes must not stretch or skip the wait.
        val start = System.nanoTime()
        val limit = TimeUnit.MILLISECONDS.toNanos(BUSY_WAIT_MS)
        while (!tryStartDownload()) {
            if (System.nanoTime() - start >= limit) return false
            Thread.sleep(50)
        }
        return true
    }

    // ------------------------------------------------------------------ internals

    /** Process-wide: a recreated plugin/runner never calls YoutubeDL.init again. */
    private fun ensureInit() {
        if (initialized) return
        synchronized(initLock) {
            if (initialized) return
            try {
                YoutubeDL.getInstance().init(appContext)
            } catch (t: Throwable) {
                throw ToneCutException(ToneCutException.YTDLP_FAILED, "Could not start the download engine", t)
            }
            initialized = true
        }
    }

    /**
     * ensureInit() for a fetch, with a bounded wait: init runs on its own pool thread and this
     * returns early (throwing) as soon as the job is cancelled or its timeout fired, so a
     * blocked init can never leave a fetch unresolved while it holds the download slot.
     */
    private fun awaitInit(job: Job) {
        if (initialized) return
        val future: Future<Unit> = try {
            pool.submit(Callable<Unit> {
                ensureInit()
                Unit
            })
        } catch (t: Throwable) {
            throw ToneCutException(ToneCutException.YTDLP_FAILED, "The download engine is shutting down", t)
        }
        while (true) {
            if (job.cancelled.get()) throw cancelledError()
            if (job.timedOut.get()) throw timeoutError()
            try {
                future.get(INIT_POLL_MS, TimeUnit.MILLISECONDS)
                return
            } catch (e: TimeoutException) {
                // still unpacking; poll the flags again
            } catch (e: ExecutionException) {
                val cause = e.cause
                if (cause is ToneCutException) throw cause
                throw ToneCutException(ToneCutException.YTDLP_FAILED, "Could not start the download engine", cause ?: e)
            }
        }
    }

    private fun buildRequest(url: String, dir: File): YoutubeDLRequest {
        val request = YoutubeDLRequest(url)
        request.addCommands(YtDlpArgs.build(dir.absolutePath, File.separator))
        return request
    }

    /** Called with the download slot held (the caller releases it). Never throws. */
    private fun runJob(
        job: Job,
        url: String,
        onProgress: (Double, Long?) -> Unit,
    ): Pair<Result?, ToneCutException?> {
        var result: Result? = null
        var error: ToneCutException? = null
        var timeout: ScheduledFuture<*>? = null
        try {
            // Armed first, so the 10-minute limit also covers init (see awaitInit).
            timeout = timer.schedule(Runnable {
                job.timedOut.set(true)
                destroy(job)
            }, TIMEOUT_MS, TimeUnit.MILLISECONDS)
            // One job at a time: anything left in dl/ belongs to an earlier job.
            clearOldJobs()
            if (!isOnline()) throw ToneCutException(ToneCutException.OFFLINE, "offline: no network")
            awaitInit(job)
            if (job.cancelled.get()) throw cancelledError()
            if (job.timedOut.get()) throw timeoutError()
            if (!job.dir.mkdirs() && !job.dir.isDirectory) {
                throw ToneCutException(ToneCutException.YTDLP_FAILED, "Could not create the download folder")
            }
            val request = buildRequest(url, job.dir)

            // Called for every stdout line. The max-filesize abort is printed on stdout,
            // so it is caught here even when the exception only carries stderr.
            val callback: (Float, Long, String) -> Unit = { percent, eta, line ->
                if (Validators.looksTooLarge(line)) job.tooLarge.set(true)
                if (job.cancelled.get() || job.timedOut.get()) {
                    destroy(job) // covers a cancel that raced with the process start
                } else {
                    emitProgress(job, percent, eta, onProgress)
                }
            }
            val response = YoutubeDL.getInstance().execute(request, job.id, callback)
            if (job.cancelled.get()) throw cancelledError()
            if (job.timedOut.get()) throw timeoutError()
            result = collect(job, response.out + "\n" + response.err)
        } catch (e: ToneCutException) {
            error = e
        } catch (e: YoutubeDL.CanceledException) {
            error = if (job.timedOut.get() && !job.cancelled.get()) timeoutError() else cancelledError()
        } catch (e: InterruptedException) {
            Thread.currentThread().interrupt()
            error = cancelledError()
        } catch (e: YoutubeDLException) {
            error = when {
                job.cancelled.get() -> cancelledError()
                job.timedOut.get() -> timeoutError()
                job.tooLarge.get() -> tooLargeError()
                else -> classify(e.message)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "yt-dlp job failed", t)
            error = when {
                job.cancelled.get() -> cancelledError()
                job.timedOut.get() -> timeoutError()
                else -> ToneCutException(ToneCutException.YTDLP_FAILED, "Download failed", t)
            }
        } finally {
            try {
                timeout?.cancel(false)
                if (error != null || result == null) SafeFiles.deleteTree(job.dir.toPath())
            } catch (t: Throwable) {
                Log.w(TAG, "cleanup failed", t)
            }
        }
        val ok = result
        return if (error == null && ok != null) {
            Pair(ok, null)
        } else {
            Pair(null, error ?: ToneCutException(ToneCutException.YTDLP_FAILED, "Download failed"))
        }
    }

    private fun clearOldJobs() {
        val children = dlRoot.listFiles() ?: return
        // Keep the newest delivered result: JS may still be reading it (fetch -> save/share).
        val keep = lastResultDir
        for (child in children) {
            if (keep != null && child == keep) continue
            SafeFiles.deleteTree(child.toPath())
        }
    }

    private fun collect(job: Job, output: String): Result {
        val dir = job.dir
        val media = dir.listFiles()
            ?.filter { it.isFile && Validators.isMediaFileName(it.name) }
            ?.sortedBy { it.name }
            ?.firstOrNull()
        if (media == null) {
            if (job.tooLarge.get() || Validators.looksTooLarge(output)) throw tooLargeError()
            val line = Validators.lastErrorLine(output)
            throw ToneCutException(ToneCutException.YTDLP_FAILED, line ?: "yt-dlp produced no file")
        }
        val titleFile = File(dir, YtDlpArgs.TITLE_FILE)
        val titleText = try {
            if (titleFile.isFile && titleFile.length() <= MAX_TITLE_FILE_BYTES) titleFile.readText(Charsets.UTF_8) else null
        } catch (e: Exception) {
            null
        }
        val ext = media.name.substringAfterLast('.')
        val filename = Validators.sanitizeTitle(Validators.parseTitleLine(titleText)) + "." + ext
        return Result(media, filename, media.length())
    }

    private fun classify(stderr: String?): ToneCutException {
        val text = stderr ?: ""
        if (Validators.looksOffline(text)) {
            return ToneCutException(ToneCutException.OFFLINE, "offline: ${Validators.lastErrorLine(text) ?: "network error"}")
        }
        if (Validators.looksTooLarge(text)) return tooLargeError()
        val line = Validators.lastErrorLine(text)
        return ToneCutException(ToneCutException.YTDLP_FAILED, line ?: "yt-dlp failed")
    }

    private fun emitProgress(job: Job, percent: Float, eta: Long, onProgress: (Double, Long?) -> Unit) {
        val ratio = Validators.progressRatio(percent) ?: return // not a progress line yet
        if (ratio == job.lastRatio) return // the library repeats the last value on other lines
        val now = System.currentTimeMillis()
        // Throttle bridge traffic: at most ~4 events/s unless the ratio jumps by >= 1 %.
        if (now - job.lastEmitMs < 250 && ratio - job.lastRatio < 0.01 && ratio < 1.0) return
        job.lastEmitMs = now
        job.lastRatio = ratio
        try {
            onProgress(ratio, Validators.etaOrNull(eta))
        } catch (t: Throwable) {
            Log.w(TAG, "progress listener failed", t)
        }
    }

    private fun destroy(job: Job) {
        try {
            YoutubeDL.getInstance().destroyProcessById(job.id)
        } catch (t: Throwable) {
            Log.w(TAG, "destroyProcessById failed", t)
        }
    }

    private fun isOnline(): Boolean {
        val cm = appContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return true
        return try {
            val network = cm.activeNetwork ?: return false
            val caps = cm.getNetworkCapabilities(network) ?: return false
            caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        } catch (e: SecurityException) {
            true // cannot tell; let yt-dlp try
        }
    }

    private fun busyError() =
        ToneCutException(ToneCutException.YTDLP_FAILED, "busy: another download or engine update is running")

    private fun tooLargeError() =
        ToneCutException(ToneCutException.YTDLP_FAILED, "too-large: the media is larger than 500 MB")

    private fun cancelledError() = ToneCutException(ToneCutException.CANCELLED, "cancelled: download stopped")

    private fun timeoutError() =
        ToneCutException(ToneCutException.YTDLP_FAILED, "timeout: the download took longer than 10 minutes")

    companion object {
        private const val TAG = "ToneCutYtDlp"
        private const val MAX_TITLE_FILE_BYTES = 64L * 1024
        const val TIMEOUT_MS: Long = 10L * 60 * 1000
        const val BUSY_WAIT_MS: Long = 2000
        const val UPDATE_TIMEOUT_MS: Long = 60L * 1000
        /** A still-running update stops blocking downloads after this long. */
        const val UPDATE_STALE_MS: Long = 5L * 60 * 1000
        private const val INIT_POLL_MS: Long = 200

        // Process-wide (YoutubeDL is a process singleton): a plugin/runner recreated after
        // an Activity restart sees the earlier init and never re-enters YoutubeDL.init.
        private val initLock = Any()
        @Volatile private var initialized = false

        fun namedFactory(name: String): ThreadFactory = ThreadFactory { r ->
            Thread(r, name).apply { isDaemon = true }
        }
    }
}
