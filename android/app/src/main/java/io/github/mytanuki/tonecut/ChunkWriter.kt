package io.github.mytanuki.tonecut

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * beginWrite / appendChunk / endWrite: JS streams a result Blob into cacheDir/out/<id>/<name>
 * in independent base64 chunks of at most 1 MiB raw bytes each.
 *
 * Not thread-safe per session by design: the plugin calls it from one ordered executor.
 * Pure JVM apart from the cache folder it is given (unit-testable).
 */
class ChunkWriter(private val outRoot: File) {

    private class Session(val dir: File, val file: File, val stream: FileOutputStream) {
        var bytes: Long = 0
        var lastTouchMs: Long = System.currentTimeMillis()
    }

    private val sessions = ConcurrentHashMap<String, Session>()

    /** Starts a session for a file called [name] (sanitised here). Returns the session id. */
    fun begin(name: String?): String {
        dropIdle()
        sweepFinished()
        if (sessions.size >= MAX_SESSIONS) {
            throw ToneCutException(ToneCutException.UNSUPPORTED, "Too many unfinished writes")
        }
        val id = UUID.randomUUID().toString().replace("-", "")
        val dir = File(outRoot, id)
        if (!dir.mkdirs()) throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not create the output folder")
        val file = File(dir, Validators.sanitizeFileName(name))
        val stream = try {
            FileOutputStream(file)
        } catch (e: IOException) {
            SafeFiles.deleteTree(dir.toPath())
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not create the output file", e)
        }
        sessions[id] = Session(dir, file, stream)
        return id
    }

    fun append(id: String?, base64: String?) {
        val session = session(id)
        if (base64 == null || base64.length > MAX_BASE64_CHARS) {
            abort(id)
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Chunk is missing or larger than 1 MiB")
        }
        val bytes = try {
            Base64.getDecoder().decode(base64)
        } catch (e: IllegalArgumentException) {
            abort(id)
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Chunk is not valid base64")
        }
        if (bytes.size > MAX_CHUNK_BYTES || session.bytes + bytes.size > MAX_TOTAL_BYTES) {
            abort(id)
            throw ToneCutException(ToneCutException.UNSUPPORTED, "File is too large")
        }
        try {
            session.stream.write(bytes)
        } catch (e: IOException) {
            abort(id)
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not write the file (storage full?)", e)
        }
        session.bytes += bytes.size
        session.lastTouchMs = System.currentTimeMillis()
    }

    /** Closes the session and returns the finished file. */
    fun end(id: String?): File {
        val session = session(id)
        sessions.remove(id!!)
        try {
            session.stream.fd.sync()
        } catch (e: IOException) {
            // sync is best effort
        }
        try {
            session.stream.close()
        } catch (e: IOException) {
            SafeFiles.deleteTree(session.dir.toPath())
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not finish the file", e)
        }
        // The folder's mtime is what sweepFinished() ages; start the clock at completion.
        session.dir.setLastModified(System.currentTimeMillis())
        return session.file
    }

    fun abort(id: String?) {
        val session = (if (id == null) null else sessions.remove(id)) ?: return
        try {
            session.stream.close()
        } catch (e: IOException) {
            // ignore
        }
        SafeFiles.deleteTree(session.dir.toPath())
    }

    fun abortAll() {
        for (id in sessions.keys.toList()) abort(id)
    }

    private fun session(id: String?): Session {
        val key = id ?: throw ToneCutException(ToneCutException.NATIVE_FAILED, "Unknown write id")
        if (!Validators.isJobId(key)) throw ToneCutException(ToneCutException.NATIVE_FAILED, "Unknown write id")
        return sessions[key] ?: throw ToneCutException(ToneCutException.NATIVE_FAILED, "Unknown write id")
    }

    /**
     * Deletes finished results (out/<id> folders that are not an open session) that are
     * older than [FINISHED_KEEP_MS], and beyond the newest [FINISHED_KEEP_COUNT] in any case.
     * They were already saved to MediaStore or handed to a share target; the hour leaves the
     * receiving app time to read a shared file. Open sessions are never touched.
     */
    fun sweepFinished(nowMs: Long = System.currentTimeMillis()) {
        val children = outRoot.listFiles() ?: return
        val cutoff = nowMs - FINISHED_KEEP_MS
        val finished = children
            .filter { !sessions.containsKey(it.name) }
            .map { Pair(it, it.lastModified()) }
            .sortedByDescending { it.second }
        finished.forEachIndexed { index, (dir, modified) ->
            if (index >= FINISHED_KEEP_COUNT || modified < cutoff) SafeFiles.deleteTree(dir.toPath())
        }
    }

    private fun dropIdle() {
        val cutoff = System.currentTimeMillis() - IDLE_MS
        for ((id, s) in sessions.entries.toList()) {
            if (s.lastTouchMs < cutoff) abort(id)
        }
    }

    companion object {
        const val MAX_CHUNK_BYTES = 1024 * 1024
        /** base64 of 1 MiB = 1,398,104 chars; a little slack for padding. */
        const val MAX_BASE64_CHARS = 1_398_200
        const val MAX_TOTAL_BYTES: Long = 600L * 1024 * 1024
        const val MAX_SESSIONS = 4
        const val IDLE_MS: Long = 10L * 60 * 1000
        const val FINISHED_KEEP_MS: Long = 60L * 60 * 1000
        const val FINISHED_KEEP_COUNT = 5
    }
}
