package io.github.mytanuki.tonecut

import android.content.Context
import android.media.RingtoneManager
import android.net.Uri
import android.provider.BaseColumns
import android.provider.Settings
import android.util.Log

/**
 * Sets a MediaStore audio item as the default ringtone / notification / alarm sound.
 * Result strings are the adapter contract: 'set' | 'needs-permission' | 'unsupported'.
 */
object SoundSetter {

    const val SET = "set"
    const val NEEDS_PERMISSION = "needs-permission"
    const val UNSUPPORTED = "unsupported"

    private const val TAG = "ToneCutSound"

    /** Blocking (queries the resolver); call off the main thread. */
    fun set(context: Context, uri: Uri, type: Validators.SoundType): String {
        if (!Settings.System.canWrite(context)) return NEEDS_PERMISSION
        if (!exists(context, uri)) return UNSUPPORTED
        val rmType = when (type) {
            Validators.SoundType.RINGTONE -> RingtoneManager.TYPE_RINGTONE
            Validators.SoundType.NOTIFICATION -> RingtoneManager.TYPE_NOTIFICATION
            Validators.SoundType.ALARM -> RingtoneManager.TYPE_ALARM
        }
        return try {
            RingtoneManager.setActualDefaultRingtoneUri(context, rmType, uri)
            SET
        } catch (e: SecurityException) {
            Log.w(TAG, "setActualDefaultRingtoneUri refused", e)
            UNSUPPORTED
        } catch (e: Exception) {
            // Some OEM skins throw (or ignore the call); the UI then offers "Open sound settings".
            Log.w(TAG, "setActualDefaultRingtoneUri failed", e)
            UNSUPPORTED
        }
    }

    private fun exists(context: Context, uri: Uri): Boolean = try {
        context.contentResolver.query(uri, arrayOf(BaseColumns._ID), null, null, null)
            ?.use { it.moveToFirst() } ?: false
    } catch (e: Exception) {
        false
    }
}
