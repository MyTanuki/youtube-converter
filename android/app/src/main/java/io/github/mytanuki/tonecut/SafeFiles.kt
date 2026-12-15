package io.github.mytanuki.tonecut

import java.io.IOException
import java.nio.file.FileVisitResult
import java.nio.file.Files
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.SimpleFileVisitor
import java.nio.file.attribute.BasicFileAttributes

/** File helpers that never follow symbolic links. Pure JVM (unit-tested). */
object SafeFiles {

    const val STALE_MS: Long = 24L * 60 * 60 * 1000

    /**
     * Deletes [root] and everything below it. Symbolic links are removed as links; their
     * targets are never visited. Best effort: returns false if anything could not be deleted.
     */
    fun deleteTree(root: Path): Boolean {
        if (!Files.exists(root, LinkOption.NOFOLLOW_LINKS)) return true
        var ok = true
        try {
            if (!Files.isDirectory(root, LinkOption.NOFOLLOW_LINKS)) {
                Files.deleteIfExists(root)
                return true
            }
            // walkFileTree does not follow links unless FOLLOW_LINKS is passed.
            Files.walkFileTree(root, object : SimpleFileVisitor<Path>() {
                override fun visitFile(file: Path, attrs: BasicFileAttributes): FileVisitResult {
                    try { Files.deleteIfExists(file) } catch (e: IOException) { ok = false }
                    return FileVisitResult.CONTINUE
                }

                override fun visitFileFailed(file: Path, exc: IOException): FileVisitResult {
                    try { Files.deleteIfExists(file) } catch (e: IOException) { ok = false }
                    return FileVisitResult.CONTINUE
                }

                override fun postVisitDirectory(dir: Path, exc: IOException?): FileVisitResult {
                    try { Files.deleteIfExists(dir) } catch (e: IOException) { ok = false }
                    return FileVisitResult.CONTINUE
                }
            })
        } catch (e: IOException) {
            ok = false
        } catch (e: SecurityException) {
            ok = false
        }
        return ok
    }

    /**
     * Deletes the direct children of [dir] whose last-modified time is older than [maxAgeMs]
     * (measured from [nowMs]). Returns the number of entries deleted.
     */
    fun sweepStale(dir: Path, maxAgeMs: Long = STALE_MS, nowMs: Long = System.currentTimeMillis()): Int {
        if (!Files.isDirectory(dir, LinkOption.NOFOLLOW_LINKS)) return 0
        var removed = 0
        val cutoff = nowMs - maxAgeMs
        try {
            Files.newDirectoryStream(dir).use { stream ->
                for (child in stream) {
                    val modified = try {
                        Files.getLastModifiedTime(child, LinkOption.NOFOLLOW_LINKS).toMillis()
                    } catch (e: IOException) {
                        continue
                    }
                    if (modified < cutoff && deleteTree(child)) removed++
                }
            }
        } catch (e: IOException) {
            // best effort
        } catch (e: SecurityException) {
            // best effort
        }
        return removed
    }
}
