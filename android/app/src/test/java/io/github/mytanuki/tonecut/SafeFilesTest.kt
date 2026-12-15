package io.github.mytanuki.tonecut

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.nio.file.Files
import java.nio.file.Path
import java.nio.file.attribute.FileTime

class SafeFilesTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private fun write(p: Path): Path {
        Files.createDirectories(p.parent)
        Files.write(p, byteArrayOf(1, 2, 3))
        return p
    }

    @Test
    fun deleteTreeRemovesNestedFiles() {
        val root = tmp.newFolder("tree").toPath()
        write(root.resolve("a/b/c.bin"))
        write(root.resolve("d.bin"))
        assertTrue(SafeFiles.deleteTree(root))
        assertFalse(Files.exists(root))
        assertTrue(SafeFiles.deleteTree(root)) // already gone
    }

    @Test
    fun deleteTreeDoesNotFollowSymlinks() {
        val root = tmp.newFolder("tree2").toPath()
        val outside = write(tmp.newFolder("keep").toPath().resolve("precious.bin"))
        val linked = try {
            Files.createSymbolicLink(root.resolve("link"), outside.parent)
            true
        } catch (e: Exception) {
            false
        }
        assumeTrue("symbolic links are not supported here", linked)
        assertTrue(SafeFiles.deleteTree(root))
        assertFalse(Files.exists(root))
        assertTrue(Files.exists(outside))
    }

    @Test
    fun sweepStaleDeletesOnlyOldEntries() {
        val dir = tmp.newFolder("dl").toPath()
        val old = Files.createDirectories(dir.resolve("old"))
        write(old.resolve("media.m4a"))
        val fresh = Files.createDirectories(dir.resolve("fresh"))
        write(fresh.resolve("media.m4a"))
        val now = System.currentTimeMillis()
        Files.setLastModifiedTime(old, FileTime.fromMillis(now - SafeFiles.STALE_MS - 60_000))
        Files.setLastModifiedTime(fresh, FileTime.fromMillis(now - 60_000))
        assertEquals(1, SafeFiles.sweepStale(dir, SafeFiles.STALE_MS, now))
        assertFalse(Files.exists(old))
        assertTrue(Files.exists(fresh.resolve("media.m4a")))
        assertEquals(0, SafeFiles.sweepStale(dir.resolve("missing"), SafeFiles.STALE_MS, now))
    }
}
