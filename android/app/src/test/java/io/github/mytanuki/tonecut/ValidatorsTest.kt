package io.github.mytanuki.tonecut

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.nio.file.Files
import java.nio.file.Path

class ValidatorsTest {

    @get:Rule
    val tmp = TemporaryFolder()

    // ------------------------------------------------------------------ URLs

    private val ytUrl = "https://www.youtube.com/watch?v=l6zCSCrnIDE&list=RDl6zCSCrnIDE&start_radio=1"

    @Test
    fun acceptsPlatformHttpsUrls() {
        assertEquals(ytUrl, Validators.validateSourceUrl(ytUrl))
        assertNotNull(Validators.validateSourceUrl("https://youtu.be/abc"))
        assertNotNull(Validators.validateSourceUrl("https://music.youtube.com/watch?v=abc"))
        assertNotNull(Validators.validateSourceUrl("https://www.tiktok.com/@user/video/1"))
        assertNotNull(Validators.validateSourceUrl("https://soundcloud.com/artist/track"))
        assertNotNull(Validators.validateSourceUrl("https://dai.ly/x94cnnk"))
        assertNotNull(Validators.validateSourceUrl("https://www.youtube-nocookie.com/embed/abc"))
        assertEquals("https://www.youtube.com/watch?v=1", Validators.validateSourceUrl("HTTPS://WWW.YOUTUBE.COM/watch?v=1"))
        assertEquals("https://youtu.be/abc", Validators.validateSourceUrl("  https://youtu.be/abc \n"))
    }

    @Test
    fun percentEncodesNonAsciiOutsideTheHost() {
        val out = Validators.validateSourceUrl("https://www.youtube.com/results?search_query=\u0e40\u0e1e\u0e25\u0e07")
        assertNotNull(out)
        assertTrue(out!!.all { it.code < 0x80 })
        assertTrue(out.contains("%E0%B9%80"))
        assertEquals("%C3%A9", Validators.percentEncodeNonAscii("\u00e9"))
        assertEquals("abc", Validators.percentEncodeNonAscii("abc"))
    }

    @Test
    fun rejectsTheDesktopHelperBadUrls() {
        val bad = listOf(
            "file:///etc/passwd",
            "https://example.com/watch?v=1",
            "-o",
            "https://user:pw@www.youtube.com/watch?v=abc",
            "https://youtube.com.evil.test/watch?v=abc",
            "https://notyoutube.com/watch?v=abc",
            "ftp://www.youtube.com/watch?v=abc",
            "",
            "   ",
            "https://127.0.0.1/x",
            "http://localhost/x",
            "https://youtube.com@evil.test/x",
        )
        for (u in bad) assertNull("should reject: $u", Validators.validateSourceUrl(u))
        assertNull(Validators.validateSourceUrl(null))
    }

    @Test
    fun normalisesSchemeAndHostButNotTheRest() {
        assertEquals(
            "https://www.youtube.com/Watch?V=AbC#Frag",
            Validators.validateSourceUrl("https://WWW.YouTube.com/Watch?V=AbC#Frag"),
        )
        assertEquals("https://m.youtube.com", Validators.validateSourceUrl("HTTP://M.YOUTUBE.COM"))
    }

    @Test
    fun encodesUnsafeCharactersOutsideTheAuthority() {
        assertEquals(
            "https://www.youtube.com/watch?v=abc&x=%5B1%5D%7C%7B2%7D%5E%22%60%3C%3E",
            Validators.validateSourceUrl("https://www.youtube.com/watch?v=abc&x=[1]|{2}^\"`<>"),
        )
        assertEquals("https://www.youtube.com/a%5Cb", Validators.validateSourceUrl("https://www.youtube.com/a\\b"))
        assertEquals("https://vimeo.com/1#t=%7Bx%7D", Validators.validateSourceUrl("https://vimeo.com/1#t={x}"))
        // ... but never in the scheme/authority part
        assertNull(Validators.validateSourceUrl("https://www.youtube.com\\@evil.test/"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com\\evil.test"))
        assertNull(Validators.validateSourceUrl("https://[www.youtube.com]/x"))
        assertNull(Validators.validateSourceUrl("https://www.you|tube.com/x"))
        assertEquals("a%7Cb", Validators.encodeChars("a|b", "|"))
        assertEquals("ab", Validators.encodeChars("ab", "|"))
    }

    @Test
    fun rejectsTheYtDlpSmuggleMarker() {
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=1#__youtubedl_smuggle=%7B%22a%22%3A1%7D"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=1&x=__YOUTUBEDL_SMUGGLE"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=1#%5F%5Fyoutubedl_smuggle=x"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=1#%5f%5Fyoutubedl_smuggle=x"))
    }

    @Test
    fun upgradesHttpOnlyForAllowListedHosts() {
        assertEquals("https://www.youtube.com/watch?v=x", Validators.validateSourceUrl("http://www.youtube.com/watch?v=x"))
        assertEquals("https://youtu.be/abc", Validators.validateSourceUrl("HTTP://youtu.be/abc"))
        assertNull(Validators.validateSourceUrl("http://evil.test/watch?v=x"))
        assertNull(Validators.validateSourceUrl("http://localhost/x"))
        assertNull(Validators.validateSourceUrl("http://user:pw@www.youtube.com/watch?v=x"))
        assertNull(Validators.validateSourceUrl("http://www.youtube.com:80/watch?v=x"))
        assertNull(Validators.validateSourceUrl("http://t.co/abc"))
    }

    @Test
    fun rejectsRedirectOnlyShortLinkHosts() {
        for (u in listOf(
            "https://t.co/abc", "https://pin.it/abc", "https://b23.tv/abc", "https://redd.it/abc",
            "https://fb.watch/abc", "https://fb.com/abc", "https://on.soundcloud.com/abc",
            "https://www.fb.com/abc",
        )) {
            assertNull("should reject: $u", Validators.validateSourceUrl(u))
        }
    }

    @Test
    fun rejectsNonHttpsUserinfoAndPorts() {
        assertNull(Validators.validateSourceUrl("https://user@www.youtube.com/watch?v=1"))
        assertNull(Validators.validateSourceUrl("https://:pw@www.youtube.com/watch?v=1"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com:443/watch?v=1"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com:8080/watch?v=1"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com:/watch?v=1"))
        assertNull(Validators.validateSourceUrl("javascript:alert(1)"))
        assertNull(Validators.validateSourceUrl("https:youtube.com/watch"))
        assertNull(Validators.validateSourceUrl("https:///www.youtube.com/watch"))
        assertNull(Validators.validateSourceUrl("https://[::1]/watch"))
    }

    @Test
    fun rejectsLookAlikeAndIdnTricks() {
        // Cyrillic small o (U+043E) in "youtube"
        assertNull(Validators.validateSourceUrl("https://www.y\u043eutube.com/watch?v=1"))
        // Full-width dot (U+FF0E) between labels
        assertNull(Validators.validateSourceUrl("https://youtube\uff0ecom/watch?v=1"))
        // Punycode look-alike is simply not on the allow-list
        assertNull(Validators.validateSourceUrl("https://xn--yutube-wqf.com/watch?v=1"))
        // Percent-encoded host
        assertNull(Validators.validateSourceUrl("https://you%74ube.com/watch?v=1"))
        // Backslash parser-differential trick
        assertNull(Validators.validateSourceUrl("https://evil.test\\@www.youtube.com/"))
        // Whitespace / control characters
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=a b"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=a\u0000"))
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=a\tb"))
        // Too long
        assertNull(Validators.validateSourceUrl("https://www.youtube.com/watch?v=" + "a".repeat(2100)))
    }

    @Test
    fun hostAllowList() {
        assertTrue(Validators.isAllowedHost("youtube.com"))
        assertTrue(Validators.isAllowedHost("m.youtube.com"))
        assertTrue(Validators.isAllowedHost("YOUTUBE.COM"))
        assertTrue(Validators.isAllowedHost("www.youtube.com."))
        assertTrue(Validators.isAllowedHost("soundcloud.com"))
        assertTrue(Validators.isAllowedHost("m.soundcloud.com"))
        assertFalse(Validators.isAllowedHost("on.soundcloud.com"))
        assertFalse(Validators.isAllowedHost("t.co"))
        assertFalse(Validators.isAllowedHost("notyoutube.com"))
        assertFalse(Validators.isAllowedHost("youtube.com.evil.test"))
        assertFalse(Validators.isAllowedHost("x.co"))
        assertFalse(Validators.isAllowedHost("evilt.co"))
        assertFalse(Validators.isAllowedHost(""))
        assertFalse(Validators.isAllowedHost("you_tube.com"))
    }

    // ------------------------------------------------------------------ names

    @Test
    fun sanitizeTitleMatchesDesktopRules() {
        assertEquals("a b c d", Validators.sanitizeTitle("a/b\\c:d"))
        assertEquals("abc", Validators.sanitizeTitle("a\u0000b\u202ec"))
        assertEquals("x".repeat(80), Validators.sanitizeTitle("x".repeat(100)))
        assertEquals("hidden", Validators.sanitizeTitle("...hidden"))
        assertEquals("name", Validators.sanitizeTitle("name. . "))
        assertEquals("_CON", Validators.sanitizeTitle("CON"))
        assertEquals("_lpt1", Validators.sanitizeTitle("lpt1"))
        assertEquals("audio", Validators.sanitizeTitle(""))
        assertEquals("audio", Validators.sanitizeTitle(null))
        assertEquals("audio", Validators.sanitizeTitle("..."))
        assertEquals("multiple spaces", Validators.sanitizeTitle("  multiple \u3000  spaces "))
        assertEquals("\u00e9", Validators.sanitizeTitle("e\u0301")) // NFC
        assertEquals("a b", Validators.sanitizeTitle("a<>|?*b"))
    }

    @Test
    fun sanitizeTitleCapsByCodePointNotByChar() {
        val note = "\ud83c\udfb5" // one code point, two chars
        val out = Validators.sanitizeTitle(note.repeat(81))
        assertEquals(80, out.codePointCount(0, out.length))
        assertFalse(Character.isHighSurrogate(out[out.length - 1]))
    }

    @Test
    fun displayNameTakesExtensionFromMime() {
        assertEquals("Song.mp3", Validators.displayNameFor("Song.mp3", "audio/mpeg"))
        assertEquals("Song.m4r", Validators.displayNameFor("Song.m4r", "audio/mp4"))
        assertEquals("Song.m4a", Validators.displayNameFor("Song.mp3", "audio/mp4"))
        assertEquals("Song.mp3", Validators.displayNameFor("Song.exe", "audio/mpeg"))
        assertEquals("Song.opus", Validators.displayNameFor("Song.opus", "audio/ogg; codecs=opus"))
        assertEquals("noext.wav", Validators.displayNameFor("noext", "audio/wav"))
        assertEquals("audio.mp3", Validators.displayNameFor(null, "audio/mpeg"))
        // A dot-file name is a stem, not an extension; the leading dot is stripped.
        assertEquals("flac.flac", Validators.displayNameFor(".flac", "audio/flac"))
    }

    @Test
    fun displayNameHasNoSeparatorsOrLeadingDots() {
        for (input in listOf("../../etc/passwd", "..\\..\\x.mp3", "/abs/path.mp3", "a\nb.mp3", ". .x.mp3")) {
            val out = Validators.displayNameFor(input, "audio/mpeg")
            assertFalse(out, out.contains('/'))
            assertFalse(out, out.contains('\\'))
            assertFalse(out, out.startsWith("."))
            assertFalse(out, out.any { it.code < 0x20 })
            assertTrue(out, out.endsWith(".mp3"))
        }
    }

    @Test
    fun sanitizeFileName() {
        assertEquals("Song.mp3", Validators.sanitizeFileName("Song.MP3"))
        assertEquals("a b.bin", Validators.sanitizeFileName("a/b"))
        assertEquals("audio.bin", Validators.sanitizeFileName(null))
        assertEquals("evil.mp3", Validators.sanitizeFileName("../evil.mp3"))
    }

    @Test
    fun splitExtension() {
        assertEquals(Pair("a", "mp3"), Validators.splitExtension("a.MP3"))
        assertEquals(Pair("a.tar", "gz"), Validators.splitExtension("a.tar.gz"))
        assertEquals(Pair(".hidden", null), Validators.splitExtension(".hidden"))
        assertEquals(Pair("a.", null), Validators.splitExtension("a."))
        assertEquals(Pair("a.toolong", null), Validators.splitExtension("a.toolong"))
    }

    // ------------------------------------------------------------------ MIME

    @Test
    fun mimeChecks() {
        assertEquals("audio/mpeg", Validators.normalizeMime("audio/mpeg", allowVideo = false, requireKnown = true))
        assertEquals("audio/mpeg", Validators.normalizeMime("AUDIO/MPEG", allowVideo = false, requireKnown = true))
        assertEquals("audio/ogg", Validators.normalizeMime("audio/ogg; codecs=opus", allowVideo = false, requireKnown = true))
        assertNull(Validators.normalizeMime("video/mp4", allowVideo = false, requireKnown = false))
        assertEquals("video/mp4", Validators.normalizeMime("video/mp4", allowVideo = true, requireKnown = false))
        assertNull(Validators.normalizeMime("image/png", allowVideo = true, requireKnown = false))
        assertNull(Validators.normalizeMime("text/html", allowVideo = true, requireKnown = false))
        assertNull(Validators.normalizeMime("application/octet-stream", allowVideo = true, requireKnown = false))
        assertNull(Validators.normalizeMime("audio/../x", allowVideo = false, requireKnown = false))
        assertNull(Validators.normalizeMime("audio/", allowVideo = false, requireKnown = false))
        assertNull(Validators.normalizeMime(null, allowVideo = true, requireKnown = false))
        assertNull(Validators.normalizeMime("audio/x-unknown", allowVideo = false, requireKnown = true))
        assertEquals("audio/x-unknown", Validators.normalizeMime("audio/x-unknown", allowVideo = false, requireKnown = false))
    }

    @Test
    fun extensionMapping() {
        assertEquals("mp3", Validators.defaultExtension("audio/mpeg"))
        assertEquals("m4a", Validators.defaultExtension("audio/mp4"))
        assertEquals("wav", Validators.defaultExtension("audio/wav"))
        assertEquals("flac", Validators.defaultExtension("audio/flac"))
        assertEquals("ogg", Validators.defaultExtension("audio/ogg"))
        assertEquals("mkv", Validators.defaultExtension("video/x-matroska"))
        assertNull(Validators.defaultExtension("audio/x-unknown"))
        // Every output format of src/lib/formats.js is known.
        for (m in listOf("audio/mpeg", "audio/mp4", "audio/wav", "audio/flac", "audio/ogg")) {
            assertNotNull(m, Validators.normalizeMime(m, allowVideo = false, requireKnown = true))
        }
    }

    @Test
    fun sharedFileMime() {
        // Provider type wins
        assertEquals("audio/mpeg", Validators.mimeForSharedFile("audio/mpeg", "audio/*", "x.bin"))
        // Concrete intent type when the provider says octet-stream / nothing
        assertEquals("audio/ogg", Validators.mimeForSharedFile("application/octet-stream", "audio/ogg", "x"))
        // Wildcard intent: derive from the extension, the family settles ambiguous ones
        assertEquals("audio/mpeg", Validators.mimeForSharedFile(null, "audio/*", "Song.MP3"))
        assertEquals("audio/mp4", Validators.mimeForSharedFile(null, "audio/*", "clip.mp4"))
        assertEquals("video/mp4", Validators.mimeForSharedFile("application/octet-stream", "video/*", "clip.mp4"))
        assertEquals("video/quicktime", Validators.mimeForSharedFile(null, "video/*", "a.mov"))
        // Unknown extension: generic value of the intent family
        assertEquals("audio/mp4", Validators.mimeForSharedFile(null, "audio/*", "noext"))
        assertEquals("video/mp4", Validators.mimeForSharedFile(null, "video/*", null))
        // Nothing says audio/video
        assertNull(Validators.mimeForSharedFile("application/pdf", "*/*", "doc.pdf"))
        assertNull(Validators.mimeForSharedFile(null, null, "doc.txt"))
        // */* but a known media extension
        assertEquals("audio/flac", Validators.mimeForSharedFile(null, "*/*", "a.flac"))
    }

    // ------------------------------------------------------------------ paths

    private fun write(p: Path, text: String = "x"): Path {
        Files.createDirectories(p.parent)
        Files.write(p, text.toByteArray())
        return p
    }

    @Test
    fun resolveCachePathAcceptsFilesInsideAllowedDirs() {
        val root = tmp.newFolder("cache").toPath()
        val f = write(root.resolve("dl/job/media.m4a"))
        val g = write(root.resolve("out/id/a.mp3"))
        assertEquals(f.toRealPath(), Validators.resolveCachePath(root, f.toString(), Validators.ALL_CACHE_DIRS))
        assertEquals(g.toRealPath(), Validators.resolveCachePath(root, g.toString(), Validators.ALL_CACHE_DIRS))
        // Restricted to one sub-folder
        assertNull(Validators.resolveCachePath(root, f.toString(), listOf(Validators.DIR_SHARED)))
    }

    @Test
    fun resolveCachePathRejectsTraversalAndOutsiders() {
        val root = tmp.newFolder("cache2").toPath()
        val inside = write(root.resolve("dl/job/media.m4a"))
        val secret = write(root.resolve("other/secret.txt"))
        val sibling = write(root.resolve("dlx/file.mp3"))
        val outside = write(tmp.newFolder("elsewhere").toPath().resolve("x.mp3"))
        val all = Validators.ALL_CACHE_DIRS
        assertNull(Validators.resolveCachePath(root, root.resolve("dl").toString() + "/../other/secret.txt", all))
        assertNull(Validators.resolveCachePath(root, root.resolve("dl").toString() + "/./job/media.m4a", all))
        assertNull(Validators.resolveCachePath(root, secret.toString(), all))
        assertNull(Validators.resolveCachePath(root, sibling.toString(), all))
        assertNull(Validators.resolveCachePath(root, outside.toString(), all))
        assertNull(Validators.resolveCachePath(root, root.resolve("dl").toString(), all))
        assertNull(Validators.resolveCachePath(root, inside.parent.toString(), all))
        assertNull(Validators.resolveCachePath(root, root.resolve("dl/job/missing.m4a").toString(), all))
        assertNull(Validators.resolveCachePath(root, "dl/job/media.m4a", all))
        assertNull(Validators.resolveCachePath(root, inside.toString() + "\u0000", all))
        assertNull(Validators.resolveCachePath(root, "", all))
        assertNull(Validators.resolveCachePath(root, null, all))
    }

    @Test
    fun resolveCachePathRejectsSymlinkEscapes() {
        val root = tmp.newFolder("cache3").toPath()
        val outside = write(tmp.newFolder("outside3").toPath().resolve("secret.mp3"))
        val target = write(root.resolve("dl/job/media.m4a"))
        Files.createDirectories(root.resolve("out"))
        val escape = root.resolve("out/escape.mp3")
        val internal = root.resolve("out/internal.m4a")
        val dirLink = root.resolve("shared/dirlink")
        Files.createDirectories(root.resolve("shared"))
        val linksWork = try {
            Files.createSymbolicLink(escape, outside)
            Files.createSymbolicLink(internal, target)
            Files.createSymbolicLink(dirLink, outside.parent)
            true
        } catch (e: Exception) {
            false // e.g. Windows without the symlink privilege
        }
        assumeTrue("symbolic links are not supported here", linksWork)
        val all = Validators.ALL_CACHE_DIRS
        assertNull(Validators.resolveCachePath(root, escape.toString(), all))
        assertNull(Validators.resolveCachePath(root, dirLink.resolve("secret.mp3").toString(), all))
        // A link that stays inside resolves to its real target.
        assertEquals(target.toRealPath(), Validators.resolveCachePath(root, internal.toString(), all))
    }

    @Test
    fun mediaStoreUriCheck() {
        assertTrue(Validators.isMediaStoreAudioUri("content://media/external_primary/audio/media/42"))
        assertTrue(Validators.isMediaStoreAudioUri("content://media/external/audio/media/7"))
        assertFalse(Validators.isMediaStoreAudioUri("content://media/external/images/media/1"))
        assertFalse(Validators.isMediaStoreAudioUri("content://evil/audio/media/1"))
        assertFalse(Validators.isMediaStoreAudioUri("file:///sdcard/x.mp3"))
        assertFalse(Validators.isMediaStoreAudioUri("content://media/external/audio/media/1/../2"))
        assertFalse(Validators.isMediaStoreAudioUri("content://media/external/audio/media/"))
        assertFalse(Validators.isMediaStoreAudioUri(null))
    }

    @Test
    fun ids() {
        assertTrue(Validators.isJobId("0123456789abcdef0123456789abcdef"))
        assertFalse(Validators.isJobId("0123456789ABCDEF0123456789ABCDEF"))
        assertFalse(Validators.isJobId("../x"))
        assertFalse(Validators.isJobId(null))
        assertTrue(Validators.isMediaFileName("media.m4a"))
        assertFalse(Validators.isMediaFileName("media.m4a.part"))
        assertFalse(Validators.isMediaFileName("title.json"))
    }

    @Test
    fun uniqueName() {
        val taken = setOf("a.mp3", "a (1).mp3")
        assertEquals("a (2).mp3", Validators.uniqueName("a", "mp3") { it in taken })
        assertEquals("b.mp3", Validators.uniqueName("b", "mp3") { it in taken })
        assertNull(Validators.uniqueName("a", "mp3", maxTries = 1) { it in taken })
    }

    @Test
    fun enums() {
        assertEquals(Validators.MediaCollection.MUSIC, Validators.parseCollection("music"))
        assertEquals("Music/ToneCut", Validators.parseCollection("music")!!.relativePath)
        assertEquals("Ringtones", Validators.parseCollection("ringtones")!!.relativePath)
        assertTrue(Validators.parseCollection("notifications")!!.isNotification)
        assertTrue(Validators.parseCollection("alarms")!!.isAlarm)
        assertNull(Validators.parseCollection("Music"))
        assertNull(Validators.parseCollection("../Download"))
        assertNull(Validators.parseCollection(null))
        assertEquals(Validators.SoundType.ALARM, Validators.parseSoundType("alarm"))
        assertNull(Validators.parseSoundType("ringtones"))
    }

    // ------------------------------------------------------------------ yt-dlp output

    @Test
    fun percentToRatio() {
        assertEquals(0.0, Validators.percentToRatio(0f), 0.0)
        assertEquals(0.5, Validators.percentToRatio(50f), 1e-9)
        assertEquals(1.0, Validators.percentToRatio(100f), 0.0)
        assertEquals(1.0, Validators.percentToRatio(150f), 0.0)
        assertEquals(0.0, Validators.percentToRatio(-1f), 0.0)
        assertEquals(0.0, Validators.percentToRatio(Float.NaN), 0.0)
        // Lines before the first "[download] x%" arrive with percent -1: no event.
        assertNull(Validators.progressRatio(-1f))
        assertNull(Validators.progressRatio(Float.NaN))
        assertEquals(0.0, Validators.progressRatio(0f)!!, 0.0)
        assertEquals(0.425, Validators.progressRatio(42.5f)!!, 1e-6)
        assertEquals(1.0, Validators.progressRatio(100f)!!, 0.0)
        assertNull(Validators.etaOrNull(-1))
        assertEquals(30L, Validators.etaOrNull(30))
    }

    @Test
    fun titleParsing() {
        assertEquals("Hello \"World\" \u00e9", Validators.parseTitleLine("\"Hello \\\"World\\\" \\u00e9\"\n"))
        assertEquals("\ud83c\udfb5", Validators.parseTitleLine("\"\\ud83c\\udfb5\""))
        assertEquals("plain", Validators.parseTitleLine("plain\nsecond"))
        assertEquals("audio", Validators.parseTitleLine(null))
        assertEquals("audio", Validators.parseTitleLine(""))
        assertEquals("\"abc", Validators.parseTitleLine("\"abc"))
        assertNull(Validators.decodeJsonString("\"a\"b\""))
        assertNull(Validators.decodeJsonString("\"bad \\x\""))
        assertEquals("a/b\n", Validators.decodeJsonString("\"a\\/b\\n\""))
    }

    @Test
    fun filenameFromTitle() {
        val title = Validators.parseTitleLine("\"AC/DC: Back in Black (Official) \\u202e\"")
        assertEquals("AC DC Back in Black (Official).m4a", Validators.sanitizeTitle(title) + ".m4a")
    }

    @Test
    fun errorOutputClassification() {
        assertEquals(
            "[youtube] abc: Video unavailable",
            Validators.lastErrorLine("foo\nERROR: [youtube] abc: Video unavailable\n"),
        )
        assertEquals("boom", Validators.lastErrorLine("\u001b[0;31mERROR:\u001b[0m boom"))
        assertNull(Validators.lastErrorLine("all good"))
        assertTrue(Validators.looksOffline("ERROR: Unable to download webpage: <urlopen error [Errno 7] No address associated with hostname>"))
        assertTrue(Validators.looksOffline("Temporary failure in name resolution"))
        assertFalse(Validators.looksOffline("ERROR: Video unavailable"))
        assertTrue(Validators.looksTooLarge("[download] File is larger than max-filesize (500.00MiB). Aborting."))
        assertFalse(Validators.looksTooLarge("ok"))
    }

    @Test
    fun templateEscaping() {
        assertEquals("/data/100%%/x", Validators.escapeTemplate("/data/100%/x"))
    }
}
