package `in`.ariantechinnovations.arianflow

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.Environment
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException

class DownloadFileProvider : ContentProvider() {

    companion object {
        const val AUTHORITY = "in.ariantechinnovations.arianflow.fileprovider"

        fun getDownloadsDir(context: Context): File {
            val dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                ?: File(context.filesDir, "downloads")
            if (!dir.exists()) dir.mkdirs()
            return dir
        }

        fun uriForFile(context: Context, file: File): Uri {
            val base = getDownloadsDir(context).canonicalFile
            val target = file.canonicalFile
            val rel = if (target.path.startsWith(base.path)) {
                target.path.removePrefix(base.path).trimStart('/')
            } else {
                target.name
            }
            return Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendEncodedPath(Uri.encode(rel, "/"))
                .build()
        }
    }

    private fun resolveTargetFile(uri: Uri): File {
        val ctx = context ?: throw FileNotFoundException("No context")
        val base = getDownloadsDir(ctx).canonicalFile
        val rel = uri.path?.trimStart('/') ?: throw FileNotFoundException("Empty URI path")
        val target = File(base, rel).canonicalFile
        if (target.path != base.path && !target.path.startsWith(base.path + File.separator)) {
            throw SecurityException("Path escapes downloads directory")
        }
        return target
    }

    override fun onCreate(): Boolean = true

    override fun getType(uri: Uri): String {
        val name = uri.lastPathSegment ?: return "application/octet-stream"
        val ext = name.substringAfterLast('.', "").lowercase()
        if (ext.isNotEmpty()) {
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)?.let { return it }
        }
        return "application/octet-stream"
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        val file = resolveTargetFile(uri)
        if (!file.exists()) throw FileNotFoundException("File not found: ${file.name}")
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor {
        val file = try { resolveTargetFile(uri) } catch (_: Exception) { null }
        val cols = projection ?: arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
        val cursor = MatrixCursor(cols)
        if (file != null && file.exists()) {
            val row = arrayOfNulls<Any>(cols.size)
            for (i in cols.indices) {
                when (cols[i]) {
                    OpenableColumns.DISPLAY_NAME -> row[i] = file.name
                    OpenableColumns.SIZE -> row[i] = file.length()
                    else -> row[i] = null
                }
            }
            cursor.addRow(row)
        }
        return cursor
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
