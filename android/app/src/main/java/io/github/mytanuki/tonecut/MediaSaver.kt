package io.github.mytanuki.tonecut

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import java.io.File
import java.io.FileInputStream
import java.io.IOException

/**
 * Copies a validated cache file into the shared audio collections.
 *
 * API 29+: MediaStore insert with RELATIVE_PATH + IS_PENDING (no permission needed; MediaStore
 * renames on a duplicate display name, e.g. "Song (1).mp3").
 * API 26-28: copy into the public folder (WRITE_EXTERNAL_STORAGE, requested by the plugin
 * before calling [save]) with our own " (n)" de-duplication, then register it in MediaStore.
 */
class MediaSaver(context: Context) {

    private val appContext: Context = context.applicationContext

    /** Blocking; call off the main thread. Returns the MediaStore content URI. */
    fun save(src: File, displayName: String, mime: String, collection: Validators.MediaCollection): Uri {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveScoped(src, displayName, mime, collection)
        } else {
            saveLegacy(src, displayName, mime, collection)
        }
    }

    private fun flags(values: ContentValues, collection: Validators.MediaCollection) {
        values.put(MediaStore.Audio.AudioColumns.IS_MUSIC, if (collection.isMusic) 1 else 0)
        values.put(MediaStore.Audio.AudioColumns.IS_RINGTONE, if (collection.isRingtone) 1 else 0)
        values.put(MediaStore.Audio.AudioColumns.IS_NOTIFICATION, if (collection.isNotification) 1 else 0)
        values.put(MediaStore.Audio.AudioColumns.IS_ALARM, if (collection.isAlarm) 1 else 0)
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun saveScoped(src: File, displayName: String, mime: String, collection: Validators.MediaCollection): Uri {
        val resolver = appContext.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, displayName)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.RELATIVE_PATH, collection.relativePath)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        flags(values, collection)
        val target = MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        val inserted: Uri? = try {
            resolver.insert(target, values)
        } catch (e: Exception) {
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "The media library refused the file", e)
        }
        val uri = inserted ?: throw ToneCutException(ToneCutException.NATIVE_FAILED, "The media library refused the file")
        try {
            val out = resolver.openOutputStream(uri, "w") ?: throw IOException("no output stream")
            out.use { o -> FileInputStream(src).use { i -> i.copyTo(o, BUFFER) } }
            val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
            resolver.update(uri, done, null, null)
        } catch (e: Exception) {
            try {
                resolver.delete(uri, null, null)
            } catch (ignored: Exception) {
                // best effort
            }
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not write to the media library (storage full?)", e)
        }
        return uri
    }

    @Suppress("DEPRECATION")
    private fun saveLegacy(src: File, displayName: String, mime: String, collection: Validators.MediaCollection): Uri {
        val top = Environment.getExternalStoragePublicDirectory(collection.legacyTopDir)
        val dir = if (collection.legacySubDir != null) File(top, collection.legacySubDir) else top
        if (!dir.isDirectory && !dir.mkdirs()) {
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not create ${collection.relativePath}")
        }
        val (stem, ext) = Validators.splitExtension(displayName)
        val name = Validators.uniqueName(stem, ext ?: (Validators.defaultExtension(mime) ?: "bin")) { File(dir, it).exists() }
            ?: throw ToneCutException(ToneCutException.NATIVE_FAILED, "Too many files with this name")
        val dest = File(dir, name)
        try {
            FileInputStream(src).use { i -> dest.outputStream().use { o -> i.copyTo(o, BUFFER) } }
        } catch (e: IOException) {
            dest.delete()
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "Could not write the file (storage full?)", e)
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DATA, dest.absolutePath)
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.TITLE, Validators.splitExtension(name).first)
            put(MediaStore.MediaColumns.MIME_TYPE, mime)
            put(MediaStore.MediaColumns.SIZE, dest.length())
        }
        flags(values, collection)
        val uri = try {
            appContext.contentResolver.insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, values)
        } catch (e: Exception) {
            null
        }
        if (uri == null) {
            dest.delete()
            throw ToneCutException(ToneCutException.NATIVE_FAILED, "The media library refused the file")
        }
        return uri
    }

    private companion object {
        const val BUFFER = 64 * 1024
    }
}
