package io.github.mytanuki.tonecut

import java.io.IOException
import java.net.URI
import java.net.URISyntaxException
import java.nio.file.Files
import java.nio.file.InvalidPathException
import java.nio.file.LinkOption
import java.nio.file.Path
import java.nio.file.Paths
import java.text.Normalizer
import java.util.Locale

/**
 * Input validation for everything that crosses the WebView bridge.
 *
 * Pure Kotlin/JVM only (no android.* types) so it runs in plain JVM unit tests.
 * Behaviour mirrors helper/tonecut-helper.mjs (validateSourceUrl, sanitizeTitle) and
 * src/lib/source.js (PLATFORM_PATTERNS), with the stricter mobile rules from
 * docs/PHASE2-PLAN.md section 2: https only, no credentials, no explicit port.
 */
object Validators {

    const val MAX_URL_LENGTH = 2048
    const val MAX_TITLE_CODE_POINTS = 80
    const val MAX_PATH_LENGTH = 4096

    /**
     * PLATFORM_PATTERNS hosts of src/lib/source.js MINUS the redirect-only short-link hosts,
     * i.e. exactly the hosts served by the extractors in YtDlpArgs.EXTRACTORS (the positive
     * --use-extractors list). The short-link hosts in REDIRECT_ONLY_HOSTS have no extractor
     * on that list (no dedicated yt-dlp extractor at all, checked in yt-dlp's facebook.py,
     * reddit.py, soundcloud.py, bilibili.py, pinterest.py; t.co is twitter:shortener, which is
     * deliberately left out), so they are rejected here instead of failing later. dai.ly
     * (dailymotion) and youtu.be (youtube) are handled by listed extractors and stay.
     * This host check is the first gate; what a listed extractor may still reach is
     * described in YtDlpArgs. The web list in source.js still has every host.
     */
    val PLATFORM_HOSTS: List<String> = listOf(
        "youtube.com", "youtu.be", "youtube-nocookie.com",
        "tiktok.com",
        "facebook.com",
        "instagram.com",
        "twitter.com", "x.com",
        "soundcloud.com",
        "vimeo.com",
        "bilibili.com",
        "reddit.com",
        "twitch.tv",
        "dailymotion.com", "dai.ly",
        "pinterest.com",
        "tumblr.com",
        "streamable.com",
    )

    /** Redirect-only hosts, rejected even when they are a subdomain of an allowed host. */
    val REDIRECT_ONLY_HOSTS: List<String> = listOf(
        "t.co", "pin.it", "b23.tv", "redd.it", "fb.watch", "fb.com", "on.soundcloud.com",
    )

    /** Cache sub-folders the bridge may name (cacheDir/dl, cacheDir/shared, cacheDir/out). */
    const val DIR_DL = "dl"
    const val DIR_SHARED = "shared"
    const val DIR_OUT = "out"
    val ALL_CACHE_DIRS: List<String> = listOf(DIR_DL, DIR_SHARED, DIR_OUT)

    private val HOST_CHARS = Regex("^[a-z0-9.-]{1,253}$")
    private val ID_REGEX = Regex("^[a-f0-9]{32}$")
    private val MEDIA_FILE_REGEX = Regex("^media\\.[a-z0-9]{1,5}$")
    private val EXT_REGEX = Regex("^[a-z0-9]{1,5}$")
    private val MIME_REGEX = Regex("^(audio|video)/[a-z0-9][a-z0-9.+-]{0,63}$")
    private val MEDIASTORE_AUDIO_URI = Regex("^content://media/[A-Za-z0-9_.-]{1,64}/audio/media/[0-9]{1,19}$")

    // Same character classes as sanitizeTitle() in the desktop helper.
    private val INVISIBLE = Regex("[\\u0000-\\u001f\\u007f-\\u009f\\u200b-\\u200f\\u202a-\\u202e\\u2066-\\u2069\\ufeff]")
    private val RESERVED_CHARS = Regex("[<>:\"/\\\\|?*]")
    private val SPACES = Regex("[\\s\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000]+")
    // Stricter than the desktop helper (which strips only dots and then trims, so ".. x" could
    // still start with dots): strip leading dots AND spaces together.
    private val LEADING_DOTS = Regex("^[. ]+")
    private val TRAILING_DOTS_SPACES = Regex("[. ]+$")
    private val WINDOWS_RESERVED = Regex("^(con|prn|aux|nul|com\\d|lpt\\d)$", RegexOption.IGNORE_CASE)

    // ------------------------------------------------------------------ URLs

    /** True when [hostname] is a platform host or a subdomain of one (never a bare suffix). */
    fun isAllowedHost(hostname: String): Boolean {
        val host = hostname.lowercase(Locale.ROOT).removeSuffix(".")
        if (host.isEmpty() || !HOST_CHARS.matches(host)) return false
        if (REDIRECT_ONLY_HOSTS.any { host == it || host.endsWith(".$it") }) return false
        return PLATFORM_HOSTS.any { host == it || host.endsWith(".$it") }
    }

    /** Characters java.net.URI refuses but real links carry in path/query/fragment. */
    private const val ENCODE_OUTSIDE_AUTHORITY = "|{}^\\\"[]<>`"

    /**
     * Returns the normalised URL to hand to yt-dlp ("https://" + lower-case host + the
     * untouched path/query/fragment), or null when it is not an http(s) URL on a platform
     * host without credentials or port.
     * - http:// is upgraded to https:// only after every other check passed.
     * - Non-ASCII characters, and | { } ^ \ " [ ] < > ` outside the authority, are
     *   percent-encoded before parsing; in the scheme/authority part any of them (and a
     *   backslash in particular) rejects the URL, so a non-ASCII (IDN look-alike) host can
     *   never parse as a host.
     * - Whitespace/control characters anywhere and yt-dlp's internal "__youtubedl_smuggle"
     *   marker (which smuggles extra data into extractors) are rejected.
     */
    fun validateSourceUrl(input: String?): String? {
        if (input == null) return null
        val raw = input.trim()
        if (raw.isEmpty() || raw.length > MAX_URL_LENGTH || raw.startsWith("-")) return null
        for (c in raw) {
            if (c.code <= 0x20 || c.code == 0x7f || Character.isWhitespace(c)) return null
        }
        if (raw.lowercase(Locale.ROOT).replace("%5f", "_").contains("__youtubedl_smuggle")) return null

        // Split "<scheme>://<authority>" from the rest; only the rest may be encoded.
        val sep = raw.indexOf("://")
        if (sep <= 0) return null
        var authEnd = raw.length
        for (i in sep + 3 until raw.length) {
            if (raw[i] == '/' || raw[i] == '?' || raw[i] == '#') {
                authEnd = i
                break
            }
        }
        val head = raw.substring(0, authEnd)
        if (head.any { it in ENCODE_OUTSIDE_AUTHORITY }) return null
        val ascii = percentEncodeNonAscii(head) + encodeChars(percentEncodeNonAscii(raw.substring(authEnd)), ENCODE_OUTSIDE_AUTHORITY)
        if (ascii.length > MAX_URL_LENGTH) return null

        val uri = try {
            URI(ascii)
        } catch (e: URISyntaxException) {
            return null
        }
        if (uri.isOpaque) return null
        val scheme = uri.scheme ?: return null
        val isHttps = scheme.equals("https", ignoreCase = true)
        if (!isHttps && !scheme.equals("http", ignoreCase = true)) return null
        if (uri.rawUserInfo != null) return null
        if (uri.port != -1) return null
        val host = uri.host ?: return null
        val authority = uri.rawAuthority ?: return null
        // With no userinfo and no port the authority must be exactly the host. This also
        // rejects an empty port ("host:") and anything a looser parser might read differently.
        if (!authority.equals(host, ignoreCase = true)) return null
        if (!isAllowedHost(host)) return null
        val prefix = "$scheme://$authority"
        if (!ascii.startsWith(prefix)) return null
        return "https://" + host.lowercase(Locale.ROOT) + ascii.substring(prefix.length)
    }

    /** Percent-encodes each character of [chars] found in [s] (ASCII characters only). */
    fun encodeChars(s: String, chars: String): String {
        if (s.none { it in chars }) return s
        val sb = StringBuilder(s.length + 16)
        for (c in s) {
            if (c in chars) {
                sb.append('%').append(String.format(Locale.ROOT, "%02X", c.code))
            } else {
                sb.append(c)
            }
        }
        return sb.toString()
    }

    fun percentEncodeNonAscii(s: String): String {
        if (s.all { it.code < 0x80 }) return s
        val sb = StringBuilder(s.length + 16)
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            if (cp < 0x80) {
                sb.append(cp.toChar())
            } else {
                val bytes = String(Character.toChars(cp)).toByteArray(Charsets.UTF_8)
                for (b in bytes) {
                    sb.append('%')
                    sb.append(String.format(Locale.ROOT, "%02X", b.toInt() and 0xff))
                }
            }
            i += Character.charCount(cp)
        }
        return sb.toString()
    }

    // ------------------------------------------------------------------ names

    /** Port of sanitizeTitle() in helper/tonecut-helper.mjs. Never returns an empty string. */
    fun sanitizeTitle(title: String?): String {
        var s = Normalizer.normalize(title ?: "", Normalizer.Form.NFC)
        s = INVISIBLE.replace(s, "")
        s = RESERVED_CHARS.replace(s, " ")
        s = SPACES.replace(s, " ").trim()
        if (s.codePointCount(0, s.length) > MAX_TITLE_CODE_POINTS) {
            s = s.substring(0, s.offsetByCodePoints(0, MAX_TITLE_CODE_POINTS))
        }
        s = LEADING_DOTS.replace(s, "")
        s = TRAILING_DOTS_SPACES.replace(s, "").trim()
        if (WINDOWS_RESERVED.matches(s)) s = "_$s"
        return s.ifEmpty { "audio" }
    }

    /** Splits "name.ext" into (base, lower-case ext) when the tail looks like an extension. */
    fun splitExtension(name: String): Pair<String, String?> {
        val dot = name.lastIndexOf('.')
        if (dot <= 0 || dot == name.length - 1) return Pair(name, null)
        val ext = name.substring(dot + 1).lowercase(Locale.ROOT)
        return if (EXT_REGEX.matches(ext)) Pair(name.substring(0, dot), ext) else Pair(name, null)
    }

    /** A safe file name for a cache file: sanitised base plus a plain [a-z0-9]{1,5} extension. */
    fun sanitizeFileName(name: String?, fallbackExt: String = "bin"): String {
        val (base, ext) = splitExtension((name ?: "").trim())
        return sanitizeTitle(base) + "." + (ext ?: fallbackExt)
    }

    /**
     * The display name for MediaStore / the share sheet. The extension comes from [mime]:
     * the caller's extension is kept only if it is valid for that MIME type (so ".m4r" stays
     * for audio/mp4), otherwise the MIME type's default extension is used.
     */
    fun displayNameFor(name: String?, mime: String): String {
        val base = normalizeMimeBase(mime) ?: mime
        val (stem, ext) = splitExtension((name ?: "").trim())
        val allowed = MIME_EXTENSIONS[base]
        val finalExt = when {
            allowed != null && ext != null && ext in allowed -> ext
            allowed != null -> allowed.first()
            ext != null -> ext
            else -> "bin"
        }
        return sanitizeTitle(stem) + "." + finalExt
    }

    // ------------------------------------------------------------------ MIME

    /** MIME type (no parameters) → allowed extensions; the first one is the default. */
    val MIME_EXTENSIONS: Map<String, List<String>> = mapOf(
        "audio/mpeg" to listOf("mp3"),
        "audio/mp3" to listOf("mp3"),
        "audio/mp4" to listOf("m4a", "m4r", "mp4", "aac"),
        "audio/x-m4a" to listOf("m4a", "m4r"),
        "audio/aac" to listOf("aac", "m4a"),
        "audio/wav" to listOf("wav"),
        "audio/x-wav" to listOf("wav"),
        "audio/wave" to listOf("wav"),
        "audio/vnd.wave" to listOf("wav"),
        "audio/flac" to listOf("flac"),
        "audio/x-flac" to listOf("flac"),
        "audio/ogg" to listOf("ogg", "opus", "oga"),
        "audio/opus" to listOf("opus"),
        "audio/webm" to listOf("webm"),
        "audio/amr" to listOf("amr"),
        "audio/3gpp" to listOf("3gp"),
        "audio/x-matroska" to listOf("mka"),
        "video/mp4" to listOf("mp4", "m4v"),
        "video/webm" to listOf("webm"),
        "video/quicktime" to listOf("mov"),
        "video/3gpp" to listOf("3gp"),
        "video/x-matroska" to listOf("mkv"),
    )

    private fun normalizeMimeBase(mime: String?): String? {
        if (mime == null) return null
        val base = mime.substringBefore(';').trim().lowercase(Locale.ROOT)
        return if (MIME_REGEX.matches(base)) base else null
    }

    /**
     * Returns the lower-case MIME type without parameters, or null when it is not any audio type
     * (or any video type when [allowVideo]). With [requireKnown] only types in [MIME_EXTENSIONS] pass.
     */
    fun normalizeMime(mime: String?, allowVideo: Boolean, requireKnown: Boolean): String? {
        val base = normalizeMimeBase(mime) ?: return null
        if (!base.startsWith("audio/") && !(allowVideo && base.startsWith("video/"))) return null
        if (requireKnown && base !in MIME_EXTENSIONS) return null
        return base
    }

    fun defaultExtension(mime: String): String? = MIME_EXTENSIONS[mime]?.first()

    /** Extension → (audio MIME, video MIME); either may be null. */
    private val EXTENSION_MIMES: Map<String, Pair<String?, String?>> = mapOf(
        "mp3" to Pair("audio/mpeg", null),
        "m4a" to Pair("audio/mp4", null),
        "m4r" to Pair("audio/mp4", null),
        "aac" to Pair("audio/aac", null),
        "wav" to Pair("audio/wav", null),
        "flac" to Pair("audio/flac", null),
        "ogg" to Pair("audio/ogg", null),
        "oga" to Pair("audio/ogg", null),
        "opus" to Pair("audio/opus", null),
        "amr" to Pair("audio/amr", null),
        "mka" to Pair("audio/x-matroska", null),
        "mp4" to Pair("audio/mp4", "video/mp4"),
        "webm" to Pair("audio/webm", "video/webm"),
        "3gp" to Pair("audio/3gpp", "video/3gpp"),
        "m4v" to Pair(null, "video/mp4"),
        "mov" to Pair(null, "video/quicktime"),
        "mkv" to Pair(null, "video/x-matroska"),
    )

    /**
     * MIME type for a file shared into the app. Order: the provider's type (getType), then
     * a concrete intent type, then the file extension (for a wildcard audio or video intent
     * the family decides ambiguous extensions such as mp4), then a generic value of the
     * intent's family (audio/mp4 or video/mp4; ffmpeg probes the content anyway).
     * Returns null when nothing says the file is audio or video.
     */
    fun mimeForSharedFile(resolverType: String?, intentType: String?, fileName: String?): String? {
        normalizeMime(resolverType, allowVideo = true, requireKnown = false)?.let { return it }
        normalizeMime(intentType, allowVideo = true, requireKnown = false)?.let { return it }
        val family = intentType?.substringBefore('/')?.trim()?.lowercase(Locale.ROOT)
        val ext = splitExtension(fileName?.trim() ?: "").second
        val byExt = if (ext != null) EXTENSION_MIMES[ext] else null
        if (byExt != null) {
            val preferred = if (family == "video") byExt.second ?: byExt.first else byExt.first ?: byExt.second
            if (preferred != null) return preferred
        }
        return when (family) {
            "audio" -> "audio/mp4"
            "video" -> "video/mp4"
            else -> null
        }
    }

    // ------------------------------------------------------------------ paths

    /**
     * Resolves a path that came from JS. Returns the real (symlink-free) path when it names
     * an existing regular file strictly inside cacheRoot/<one of [subdirs]>, otherwise null.
     * Rejects relative paths, "." / ".." segments, NUL and over-long input.
     */
    fun resolveCachePath(cacheRoot: Path, input: String?, subdirs: Collection<String>): Path? {
        if (input.isNullOrEmpty() || input.length > MAX_PATH_LENGTH || input.indexOf('\u0000') >= 0) return null
        if (input.split('/', '\\').any { it == ".." || it == "." }) return null
        val path = try {
            Paths.get(input)
        } catch (e: InvalidPathException) {
            return null
        }
        if (!path.isAbsolute) return null
        val real: Path
        val rootReal: Path
        try {
            real = path.toRealPath()
            rootReal = cacheRoot.toRealPath()
        } catch (e: IOException) {
            return null
        } catch (e: SecurityException) {
            return null
        }
        val inside = subdirs.any { sub ->
            val base = rootReal.resolve(sub)
            real.startsWith(base) && real != base
        }
        if (!inside) return null
        if (!Files.isRegularFile(real, LinkOption.NOFOLLOW_LINKS)) return null
        return real
    }

    fun isJobId(s: String?): Boolean = s != null && ID_REGEX.matches(s)

    fun isMediaFileName(name: String): Boolean = MEDIA_FILE_REGEX.matches(name)

    /** content://media/<volume>/audio/media/<id>, the only URIs setAsSound accepts. */
    fun isMediaStoreAudioUri(s: String?): Boolean = s != null && s.length <= 256 && MEDIASTORE_AUDIO_URI.matches(s)

    /**
     * "<base>.<ext>", then "<base> (1).<ext>" … for the legacy (API 26-28) save path.
     * Returns null when every candidate up to [maxTries] exists.
     */
    fun uniqueName(base: String, ext: String, maxTries: Int = 999, exists: (String) -> Boolean): String? {
        val first = "$base.$ext"
        if (!exists(first)) return first
        for (n in 1..maxTries) {
            val candidate = "$base ($n).$ext"
            if (!exists(candidate)) return candidate
        }
        return null
    }

    // ------------------------------------------------------------------ enums

    enum class MediaCollection(
        val id: String,
        /** MediaStore RELATIVE_PATH (API 29+). */
        val relativePath: String,
        /** Environment.DIRECTORY_* value for the legacy path (same strings). */
        val legacyTopDir: String,
        val legacySubDir: String?,
        val isMusic: Boolean,
        val isRingtone: Boolean,
        val isNotification: Boolean,
        val isAlarm: Boolean,
    ) {
        MUSIC("music", "Music/ToneCut", "Music", "ToneCut", true, false, false, false),
        RINGTONES("ringtones", "Ringtones", "Ringtones", null, false, true, false, false),
        NOTIFICATIONS("notifications", "Notifications", "Notifications", null, false, false, true, false),
        ALARMS("alarms", "Alarms", "Alarms", null, false, false, false, true),
    }

    fun parseCollection(s: String?): MediaCollection? =
        MediaCollection.values().firstOrNull { it.id == s }

    enum class SoundType(val id: String) { RINGTONE("ringtone"), NOTIFICATION("notification"), ALARM("alarm") }

    fun parseSoundType(s: String?): SoundType? = SoundType.values().firstOrNull { it.id == s }

    // ------------------------------------------------------------------ yt-dlp output

    /** yt-dlp progress percent (0..100) → ratio 0..1, clamped; NaN/negative → 0. */
    fun percentToRatio(percent: Float): Double {
        if (percent.isNaN() || percent <= 0f) return 0.0
        if (percent >= 100f) return 1.0
        return percent.toDouble() / 100.0
    }

    /**
     * youtubedl-android calls back for EVERY output line and repeats the last parsed
     * percent, starting at -1 before the first "[download] x%" line. Returns null for
     * those not-yet-progress lines (no event is sent), else the clamped ratio.
     */
    fun progressRatio(percent: Float): Double? {
        if (percent.isNaN() || percent < 0f) return null
        return percentToRatio(percent)
    }

    /** The library reports -1 (or other negatives) when the ETA is unknown. */
    fun etaOrNull(eta: Long): Long? = if (eta < 0) null else eta

    /** Output templates treat % specially. */
    fun escapeTemplate(path: String): String = path.replace("%", "%%")

    /** First line of title.json written by --print-to-file "%(title)j"; "audio" when unusable. */
    fun parseTitleLine(text: String?): String {
        val first = text?.lineSequence()?.firstOrNull()?.trim() ?: return "audio"
        if (first.isEmpty()) return "audio"
        if (first.startsWith("\"")) return decodeJsonString(first) ?: first
        return first
    }

    /** Decodes one JSON string literal ("..."). Returns null when it is not exactly one. */
    fun decodeJsonString(s: String): String? {
        if (s.length < 2 || s[0] != '"' || s[s.length - 1] != '"') return null
        val sb = StringBuilder(s.length)
        var i = 1
        val end = s.length - 1
        while (i < end) {
            val c = s[i]
            if (c == '"') return null
            if (c != '\\') {
                sb.append(c)
                i++
                continue
            }
            if (i + 1 >= end) return null
            when (s[i + 1]) {
                '"' -> sb.append('"')
                '\\' -> sb.append('\\')
                '/' -> sb.append('/')
                'b' -> sb.append('\b')
                'f' -> sb.append('\u000c')
                'n' -> sb.append('\n')
                'r' -> sb.append('\r')
                't' -> sb.append('\t')
                'u' -> {
                    if (i + 6 > end) return null
                    val hex = s.substring(i + 2, i + 6)
                    val code = hex.toIntOrNull(16) ?: return null
                    sb.append(code.toChar())
                    i += 4
                }
                else -> return null
            }
            i += 2
        }
        return sb.toString()
    }

    private val ERROR_LINE = Regex("^ERROR:\\s*(.*)$")
    private val ANSI = Regex("\\u001b\\[[0-9;]*m")

    /** Last "ERROR: ..." line of yt-dlp output, capped at 200 chars. */
    fun lastErrorLine(output: String?): String? {
        if (output.isNullOrEmpty()) return null
        val lines = ANSI.replace(output, "").split('\n', '\r').map { it.trim() }.filter { it.isNotEmpty() }
        for (i in lines.indices.reversed()) {
            val m = ERROR_LINE.find(lines[i])
            if (m != null) return m.groupValues[1].take(200)
        }
        return null
    }

    private val OFFLINE_MARKERS = listOf(
        "unable to resolve host",
        "getaddrinfo failed",
        "name or service not known",
        "temporary failure in name resolution",
        "no address associated with hostname",
        "network is unreachable",
        "no route to host",
        "nodename nor servname",
        "failed to resolve",
        "unknownhostexception",
    )

    fun looksOffline(output: String?): Boolean {
        if (output.isNullOrEmpty()) return false
        val lower = output.lowercase(Locale.ROOT)
        return OFFLINE_MARKERS.any { lower.contains(it) }
    }

    fun looksTooLarge(output: String?): Boolean =
        output != null && output.lowercase(Locale.ROOT).contains("max-filesize")
}
