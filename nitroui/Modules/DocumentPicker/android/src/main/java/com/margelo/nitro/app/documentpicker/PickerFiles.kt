package com.margelo.nitro.app.documentpicker

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.util.UUID

/**
 * Describes a picked `content://` URI and (by default) copies its bytes
 * into `<cacheDir>/picker/`, so the returned `file://` URI outlives the
 * picker's temporary grant — the same copy-to-cache contract as
 * expo-document-picker and nitro-ui-image-picker. Runs off the main
 * thread; the caller owns that hop.
 */
internal object PickerFiles {

  fun describe(context: Context, uri: Uri, copyToCacheDirectory: Boolean): PickedDocument {
    val resolver = context.contentResolver
    val (displayName, queriedSize) = queryDisplayNameAndSize(context, uri)
    val name = sanitize(displayName ?: uri.lastPathSegment ?: "document")
    val mimeType = resolver.getType(uri) ?: mimeTypeFromName(name)

    if (!copyToCacheDirectory) {
      return PickedDocument(uri.toString(), name, queriedSize, mimeType)
    }

    val dir = File(context.cacheDir, "picker").apply { mkdirs() }
    val dest = File(dir, "${UUID.randomUUID()}-$name")
    val input = resolver.openInputStream(uri)
      ?: throw IllegalStateException("[ERR_FILE] Couldn't open the picked file.")
    input.use { stream -> dest.outputStream().use { out -> stream.copyTo(out) } }
    return PickedDocument("file://${dest.absolutePath}", name, dest.length().toDouble(), mimeType)
  }

  private fun queryDisplayNameAndSize(context: Context, uri: Uri): Pair<String?, Double?> {
    var name: String? = null
    var size: Double? = null
    try {
      context.contentResolver.query(
        uri,
        arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE),
        null,
        null,
        null,
      )?.use { cursor ->
        if (cursor.moveToFirst()) {
          val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (nameIndex >= 0 && !cursor.isNull(nameIndex)) name = cursor.getString(nameIndex)
          val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
          if (sizeIndex >= 0 && !cursor.isNull(sizeIndex)) size = cursor.getLong(sizeIndex).toDouble()
        }
      }
    } catch (_: Exception) {
      // Best-effort metadata: the copy below still reports name/size/mime.
    }
    return name to size
  }

  private fun mimeTypeFromName(name: String): String? {
    val ext = name.substringAfterLast('.', "").lowercase()
    if (ext.isEmpty()) return null
    return MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
  }

  private fun sanitize(raw: String): String {
    val base = raw.substringAfterLast('/').substringAfterLast('\\').trim()
    return base.ifEmpty { "document" }
  }
}
