package io.github.mytanuki.tonecut

/**
 * The yt-dlp arguments ToneCut passes (pure, unit-tested). They are added with
 * YoutubeDLRequest.addCommands(); YoutubeDLRequest.buildCommand() emits the library's own
 * options first (--no-cache-dir, --js-runtimes quickjs:..., --ffmpeg-location ...), then
 * these commands, then the URL. So the final argv is
 *   <library options> <these args, ending with "--"> <url>
 *
 * Same as the desktop helper's buildYtDlpArgs (helper/tonecut-helper.mjs) except:
 * - no --no-progress: the progress lines drive the fetchProgress events;
 * - no --js-runtimes: the library always adds quickjs (PHASE2-PLAN 9.3);
 * - --use-extractors [EXTRACTORS]: a POSITIVE list of the platform extractors.
 *
 * What the extractor list does and does not do (checked with yt-dlp 2026.12.12):
 * yt-dlp lower-cases extractor names and full-matches each list entry as a regex. Only the
 * listed extractors are registered; a url_result that names an unregistered extractor fails
 * with "No suitable extractor found". So generic (arbitrary pages), the redirect/shortener
 * extractors (twitter:shortener for t.co, FacebookRedirectURL for facebook.com/flx/warn,
 * FacebookPluginsVideo for plugins/video.php?href=) and every other site's extractor are
 * unreachable. Verified: youtube.com, youtu.be and dai.ly extract; flx/warn, plugins/video.php,
 * t.co and example.com fail. With youtube:tab: watch?v=..&list=RD.., youtu.be/..?list=.. and a
 * /playlist?list=.. URL each give ONE youtube video (--no-playlist / --playlist-items 1).
 * Known gap: facebook.com/share/v|r/... app share links have no extractor on this list.
 * Residual risk, stated honestly: a listed extractor may hand a URL to ANOTHER listed
 * extractor (for example a reddit link post or a tumblr embed pointing at YouTube), and the
 * listed extractors themselves download from the platforms' own API/CDN hosts. A link can
 * therefore reach any of the listed platforms, but not a site outside this list.
 */
object YtDlpArgs {

    const val TITLE_FILE = "title.json"

    /** IE names as printed by `yt-dlp --list-extractors`, lower-cased; entries are regexes. */
    val EXTRACTORS: List<String> = listOf(
        "youtube",
        "youtubeytbe", // youtu.be links that also carry a playlist id
        "youtube:clip",
        // Needed for every YouTube link that carries list= (YoutubeIE.suitable() is false
        // then, and youtubeytbe forwards to it): with --no-playlist it hands off to the video
        // (watch?v=..&list=.. -> youtube <id>); a pure /playlist URL yields item 1 only
        // (--playlist-items 1). Its _VALID_URL matches YouTube hosts only.
        "youtube:tab",
        "tiktok",
        "vm\\.tiktok", // vm./vt.tiktok.com short links (TikTok's own redirect, handled by TikTok code)
        "facebook",
        "facebook:reel",
        "instagram",
        "twitter",
        "soundcloud",
        "vimeo",
        "bilibili",
        "reddit",
        "twitch:vod",
        "twitch:clips",
        "dailymotion",
        "pinterest",
        "tumblr",
        "streamable",
    )

    /** The value passed to --use-extractors. */
    val EXTRACTOR_LIST: String = EXTRACTORS.joinToString(",")

    /** [jobDir] is the absolute job folder path, without a trailing separator. */
    fun build(jobDir: String, separator: String = "/"): List<String> {
        val dir = Validators.escapeTemplate(jobDir.trimEnd('/', '\\') + separator)
        return listOf(
            "--ignore-config",
            "--use-extractors", EXTRACTOR_LIST,
            "--no-playlist",
            "--playlist-items", "1",
            "--no-mtime",
            "--no-part",
            "-f", "bestaudio[ext=m4a]/bestaudio/best",
            "--max-filesize", "500M",
            "--socket-timeout", "30",
            "-o", dir + "media.%(ext)s",
            "--print-to-file", "after_move:%(title)j", dir + TITLE_FILE,
            "--",
        )
    }

    /** The full argv tail the library will build: args, then the URL last. */
    fun withUrl(jobDir: String, url: String, separator: String = "/"): List<String> = build(jobDir, separator) + url
}
