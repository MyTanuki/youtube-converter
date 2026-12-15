package io.github.mytanuki.tonecut

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class YtDlpArgsTest {

    private val dir = "/data/user/0/io.github.mytanuki.tonecut/cache/dl/0123456789abcdef0123456789abcdef"
    private val url = "https://youtu.be/abc"

    @Test
    fun urlIsLastRightAfterDoubleDash() {
        val argv = YtDlpArgs.withUrl(dir, url)
        assertEquals(url, argv.last())
        assertEquals("--", argv[argv.size - 2])
        assertEquals(1, argv.count { it == "--" })
        assertEquals("--", YtDlpArgs.build(dir).last())
    }

    @Test
    fun positiveExtractorListComesBeforeDoubleDash() {
        val argv = YtDlpArgs.withUrl(dir, url)
        val i = argv.indexOf("--use-extractors")
        assertTrue(i >= 0)
        assertEquals(YtDlpArgs.EXTRACTOR_LIST, argv[i + 1])
        assertTrue(i < argv.indexOf("--"))
        assertEquals(1, argv.count { it == "--use-extractors" })
    }

    @Test
    fun extractorListIsPositiveAndClosed() {
        val names = YtDlpArgs.EXTRACTOR_LIST.split(",")
        assertEquals(YtDlpArgs.EXTRACTORS, names)
        // No keyword that widens the set, no exclusions-only form.
        for (forbidden in listOf("default", "all", "end", "generic", "generic:quoted-html")) {
            assertFalse(forbidden, forbidden in names)
        }
        assertTrue(names.none { it.startsWith("-") })
        // No redirect/shortener/embed-forwarding extractors (IE names from yt-dlp --list-extractors).
        for (forbidden in listOf(
            "twitter:shortener", "facebookredirecturl", "facebookpluginsvideo", "facebook:ads",
            "soundcloudembed", "twitter:card",
        )) {
            assertFalse(forbidden, forbidden in names)
        }
        // YouTube links with list= (the user's own test link) need youtube:tab.
        assertTrue("youtube:tab" in names)
        assertTrue("youtubeytbe" in names)
        // yt-dlp full-matches each entry as a regex against lower-case names: entries must be
        // lower-case and must not contain wildcards that could match foreign extractors.
        for (n in names) {
            assertEquals(n, n.lowercase())
            assertFalse(n, n.contains(".*") || n.contains("+") || n.contains("|"))
        }
        // Every platform has an extractor.
        for (required in listOf(
            "youtube", "tiktok", "facebook", "instagram", "twitter", "soundcloud", "vimeo",
            "bilibili", "reddit", "twitch:vod", "dailymotion", "pinterest", "tumblr", "streamable",
        )) {
            assertTrue(required, required in names)
        }
    }

    @Test
    fun matchesTheDesktopHelperArgv() {
        val argv = YtDlpArgs.build(dir)
        fun valueOf(flag: String): String = argv[argv.indexOf(flag) + 1]
        assertEquals("bestaudio[ext=m4a]/bestaudio/best", valueOf("-f"))
        assertEquals("1", valueOf("--playlist-items"))
        assertEquals("500M", valueOf("--max-filesize"))
        assertEquals("30", valueOf("--socket-timeout"))
        assertEquals("$dir/media.%(ext)s", valueOf("-o"))
        val p = argv.indexOf("--print-to-file")
        assertEquals("after_move:%(title)j", argv[p + 1])
        assertEquals("$dir/title.json", argv[p + 2])
        for (flag in listOf("--ignore-config", "--no-playlist", "--no-mtime", "--no-part")) {
            assertTrue(flag, flag in argv)
        }
        // The library adds quickjs itself; we must not pass a JS runtime, and we need progress lines.
        assertFalse("--js-runtimes" in argv)
        assertFalse("--no-progress" in argv)
    }

    @Test
    fun percentInPathsIsEscaped() {
        val argv = YtDlpArgs.build("/x/100%/job/")
        assertEquals("/x/100%%/job/media.%(ext)s", argv[argv.indexOf("-o") + 1])
        assertEquals("/x/100%%/job/title.json", argv[argv.indexOf("--print-to-file") + 2])
    }
}
