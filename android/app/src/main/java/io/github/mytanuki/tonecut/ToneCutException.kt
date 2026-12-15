package io.github.mytanuki.tonecut

/**
 * A failure with a code for src/platform/android.js. The five contract codes are
 * ytdlp-failed | offline | permission-denied | cancelled | unsupported. I/O and storage
 * failures use [NATIVE_FAILED], deliberately NOT a contract code: normalizeNativeError()
 * maps any unknown code to its fallback ('native-failed' for every method except
 * fetchMedia, where it becomes 'ytdlp-failed'). Messages of native-failed errors must not
 * start with a contract code followed by ':'.
 */
class ToneCutException(val code: String, message: String, cause: Throwable? = null) : Exception(message, cause) {
    companion object {
        const val YTDLP_FAILED = "ytdlp-failed"
        const val OFFLINE = "offline"
        const val PERMISSION_DENIED = "permission-denied"
        const val CANCELLED = "cancelled"
        const val UNSUPPORTED = "unsupported"
        const val NATIVE_FAILED = "native-failed"
    }
}
