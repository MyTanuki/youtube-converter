package io.github.mytanuki.tonecut

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.Base64

class ChunkWriterTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private fun b64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

    @Test
    fun roundTripTwoChunks() {
        val out = tmp.newFolder("out")
        val w = ChunkWriter(out)
        val id = w.begin("My Song.mp3")
        assertTrue(Validators.isJobId(id))
        w.append(id, b64(byteArrayOf(1, 2, 3)))
        w.append(id, b64(byteArrayOf(4, 5)))
        val file = w.end(id)
        assertEquals("My Song.mp3", file.name)
        assertArrayEquals(byteArrayOf(1, 2, 3, 4, 5), file.readBytes())
        assertEquals(File(out, id).canonicalPath, file.parentFile!!.canonicalPath)
        // The session is gone after end().
        val e = assertThrows(ToneCutException::class.java) { w.end(id) }
        // Internal/IO failures use 'native-failed', never one of the 5 contract codes.
        assertEquals(ToneCutException.NATIVE_FAILED, e.code)
    }

    @Test
    fun ioAndInputFailuresAreNativeFailedButSizeLimitsUnsupported() {
        val w = ChunkWriter(tmp.newFolder("out9"))
        val a = w.begin("a.mp3")
        assertEquals(
            ToneCutException.NATIVE_FAILED,
            assertThrows(ToneCutException::class.java) { w.append(a, "not base64 !!") }.code,
        )
        val b = w.begin("b.mp3")
        assertEquals(
            ToneCutException.UNSUPPORTED,
            assertThrows(ToneCutException::class.java) { w.append(b, b64(ByteArray(ChunkWriter.MAX_CHUNK_BYTES + 3))) }.code,
        )
    }

    @Test
    fun nameCannotEscapeTheOutputFolder() {
        val out = tmp.newFolder("out2")
        val w = ChunkWriter(out)
        val id = w.begin("../../evil.mp3")
        val file = w.end(id)
        assertEquals("evil.mp3", file.name)
        assertTrue(file.canonicalPath.startsWith(out.canonicalPath + File.separator))
    }

    @Test
    fun invalidBase64AbortsTheSession() {
        val out = tmp.newFolder("out3")
        val w = ChunkWriter(out)
        val id = w.begin("a.mp3")
        assertThrows(ToneCutException::class.java) { w.append(id, "not base64 !!") }
        assertFalse(File(out, id).exists())
        assertThrows(ToneCutException::class.java) { w.end(id) }
    }

    @Test
    fun oversizedChunkIsRejected() {
        val out = tmp.newFolder("out4")
        val w = ChunkWriter(out)
        val id = w.begin("a.mp3")
        val tooBig = b64(ByteArray(ChunkWriter.MAX_CHUNK_BYTES + 3))
        assertThrows(ToneCutException::class.java) { w.append(id, tooBig) }
        assertFalse(File(out, id).exists())
    }

    @Test
    fun exactlyOneMebibyteIsAccepted() {
        val out = tmp.newFolder("out5")
        val w = ChunkWriter(out)
        val id = w.begin("a.mp3")
        w.append(id, b64(ByteArray(ChunkWriter.MAX_CHUNK_BYTES)))
        assertEquals(ChunkWriter.MAX_CHUNK_BYTES.toLong(), w.end(id).length())
    }

    @Test
    fun unknownOrMalformedIdsAreRejected() {
        val w = ChunkWriter(tmp.newFolder("out6"))
        assertThrows(ToneCutException::class.java) { w.append("0123456789abcdef0123456789abcdef", b64(byteArrayOf(1))) }
        assertThrows(ToneCutException::class.java) { w.append("../x", b64(byteArrayOf(1))) }
        assertThrows(ToneCutException::class.java) { w.end(null) }
    }

    @Test
    fun finishedResultsAreSweptButOpenSessionsKept() {
        val out = tmp.newFolder("out8")
        val w = ChunkWriter(out)
        val doneId = w.begin("done.mp3")
        val done = w.end(doneId)
        val openId = w.begin("open.mp3")
        val old = System.currentTimeMillis() - ChunkWriter.FINISHED_KEEP_MS - 60_000
        File(out, doneId).setLastModified(old)
        File(out, openId).setLastModified(old)
        w.sweepFinished()
        assertFalse(done.exists())
        assertTrue(File(out, openId).exists())
        // A fresh finished result survives.
        val freshId = w.begin("fresh.mp3")
        val fresh = w.end(freshId)
        w.sweepFinished()
        assertTrue(fresh.exists())
    }

    @Test
    fun endRestartsTheKeepClock() {
        val out = tmp.newFolder("out10")
        val w = ChunkWriter(out)
        val id = w.begin("slow.mp3")
        // A session that was opened long ago and finishes now must not be swept.
        File(out, id).setLastModified(System.currentTimeMillis() - ChunkWriter.FINISHED_KEEP_MS - 60_000)
        val file = w.end(id)
        w.sweepFinished()
        assertTrue(file.exists())
    }

    @Test
    fun onlyTheNewestFinishedResultsAreKept() {
        val out = tmp.newFolder("out11")
        val w = ChunkWriter(out)
        val now = System.currentTimeMillis()
        val ids = (0 until ChunkWriter.FINISHED_KEEP_COUNT + 2).map { i ->
            val id = w.begin("f$i.mp3")
            w.end(id)
            File(out, id).setLastModified(now - (10 - i) * 1000L) // later i = newer
            id
        }
        w.sweepFinished(now)
        val kept = ids.filter { File(out, it).exists() }
        assertEquals(ids.takeLast(ChunkWriter.FINISHED_KEEP_COUNT), kept)
    }

    @Test
    fun sessionLimitAndAbortAll() {
        val out = tmp.newFolder("out7")
        val w = ChunkWriter(out)
        val ids = (1..ChunkWriter.MAX_SESSIONS).map { w.begin("f$it.mp3") }
        assertThrows(ToneCutException::class.java) { w.begin("extra.mp3") }
        w.abortAll()
        for (id in ids) assertFalse(File(out, id).exists())
        w.begin("again.mp3") // room again
    }
}
