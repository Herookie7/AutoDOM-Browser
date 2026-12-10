package `in`.ariantechinnovations.arianflow

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.URLUtil
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLDecoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class AndroidDownloadEngine(
    private val context: Context,
    private val store: AndroidBrowserDataStore,
    private val onUpdated: (JSONArray) -> Unit,
    private val onToast: (String, Boolean) -> Unit
) {
    companion object {
        const val MULTIPART_THRESHOLD_BYTES = 2L * 1024L * 1024L
        const val IO_BUFFER_SIZE = 64 * 1024
    }

    private val coordinator = Executors.newFixedThreadPool(3)
    private val controlExecutor = Executors.newCachedThreadPool()
    private val partExecutor = Executors.newFixedThreadPool(12)
    private val activeRuns = ConcurrentHashMap<String, ActiveRun>()

    init {
        store.normalizeInterruptedDownloadsOnBoot()
    }

    private data class ActiveRun(
        val id: String,
        val paused: AtomicBoolean = AtomicBoolean(false),
        val cancelled: AtomicBoolean = AtomicBoolean(false),
        var lastEmitAt: Long = 0L,
        var lastWindowAt: Long = System.currentTimeMillis(),
        var lastWindowBytes: Long = 0L,
        var speedBps: Long = 0L,
        val connections: MutableList<HttpURLConnection> = mutableListOf()
    )

    private fun generateThumbnailUri(id: String, file: File, mimeType: String): String {
        if (!file.exists()) return ""
        val ext = file.extension.lowercase()
        val cleanMime = mimeType.lowercase()
        val isImg = cleanMime.startsWith("image/") || ext in setOf("png", "jpg", "jpeg", "webp", "gif", "bmp")
        val isVid = cleanMime.startsWith("video/") || ext in setOf("mp4", "webm", "mov", "mkv")
        if (!isImg && !isVid) return ""

        var rawBmp: Bitmap? = null
        var scaledBmp: Bitmap? = null
        return try {
            val thumbsDir = File(context.cacheDir, "dl_thumbs").apply { mkdirs() }
            val outFile = File(thumbsDir, "dl_${id.replace(Regex("[^a-zA-Z0-9_-]"), "")}.jpg")
            if (isImg) {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(file.absolutePath, bounds)
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return ""
                var sample = 1
                val maxSide = maxOf(bounds.outWidth, bounds.outHeight)
                while (maxSide / sample > 256) sample *= 2
                val opts = BitmapFactory.Options().apply { inSampleSize = sample }
                rawBmp = BitmapFactory.decodeFile(file.absolutePath, opts) ?: return ""
            } else {
                val retriever = MediaMetadataRetriever()
                try {
                    retriever.setDataSource(file.absolutePath)
                    rawBmp = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                        retriever.getScaledFrameAtTime(
                            500_000L,
                            MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
                            128,
                            128
                        ) ?: retriever.getFrameAtTime(0L)
                    } else {
                        retriever.getFrameAtTime(500_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                            ?: retriever.getFrameAtTime(0L)
                    }
                } finally {
                    try { retriever.release() } catch (_: Exception) {}
                }
                if (rawBmp == null) return ""
            }
            val bmp = rawBmp ?: return ""
            val maxDim = 128f
            val scale = minOf(1f, maxDim / maxOf(bmp.width, bmp.height).coerceAtLeast(1))
            val outW = (bmp.width * scale).toInt().coerceAtLeast(16)
            val outH = (bmp.height * scale).toInt().coerceAtLeast(16)
            val targetBmp = if (scale < 1f) {
                Bitmap.createScaledBitmap(bmp, outW, outH, true).also { scaledBmp = it }
            } else bmp
            FileOutputStream(outFile).use { fos ->
                targetBmp.compress(Bitmap.CompressFormat.JPEG, 72, fos)
            }
            Uri.fromFile(outFile).toString()
        } catch (_: Exception) {
            ""
        } finally {
            try { if (scaledBmp != null && scaledBmp !== rawBmp) scaledBmp?.recycle() } catch (_: Exception) {}
            try { rawBmp?.recycle() } catch (_: Exception) {}
        }
    }

    private fun allocateUniqueFile(desiredName: String): File {
        val dir = DownloadFileProvider.getDownloadsDir(context)
        val safe = desiredName.replace(Regex("[/\\\\?%*:|\"<>]"), "_").trim().ifEmpty { "download" }
        val dot = safe.lastIndexOf('.')
        val stem = if (dot > 0) safe.substring(0, dot) else safe
        val ext = if (dot > 0) safe.substring(dot) else ""
        var candidate = File(dir, safe)
        var idx = 1
        while (candidate.exists() || File("${candidate.absolutePath}.part").exists()) {
            candidate = File(dir, "$stem ($idx)$ext")
            idx += 1
        }
        return candidate
    }

    private fun attachAuthHeaders(
        conn: HttpURLConnection,
        url: String,
        referer: String,
        userAgent: String,
        cookieOverride: String,
        isPrivate: Boolean
    ) {
        if (!isPrivate) {
            try {
                val cookie = cookieOverride.ifBlank { CookieManager.getInstance().getCookie(url) ?: "" }
                if (cookie.isNotBlank()) conn.setRequestProperty("Cookie", cookie)
            } catch (_: Exception) {
                if (cookieOverride.isNotBlank()) conn.setRequestProperty("Cookie", cookieOverride)
            }
        } else if (cookieOverride.isNotBlank()) {
            conn.setRequestProperty("Cookie", cookieOverride)
        }
        if (referer.isNotBlank()) conn.setRequestProperty("Referer", referer)
        if (userAgent.isNotBlank()) conn.setRequestProperty("User-Agent", userAgent)
    }

    private fun openWithRedirects(
        rawUrl: String,
        method: String,
        referer: String,
        userAgent: String,
        cookieOverride: String,
        isPrivate: Boolean,
        rangeHeader: String? = null,
        run: ActiveRun? = null,
        connectTimeoutMs: Int = 15000,
        readTimeoutMs: Int = 30000
    ): Pair<HttpURLConnection, String> {
        var currentUrl = rawUrl
        var curMethod = method
        for (hop in 0..5) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                requestMethod = curMethod
                connectTimeout = connectTimeoutMs
                readTimeout = readTimeoutMs
                attachAuthHeaders(this, currentUrl, referer, userAgent, cookieOverride, isPrivate)
                if (rangeHeader != null) setRequestProperty("Range", rangeHeader)
            }
            if (run != null) {
                synchronized(run.connections) { run.connections.add(conn) }
            }
            val code = conn.responseCode
            if (code in listOf(301, 302, 303, 307, 308)) {
                val loc = conn.getHeaderField("Location")
                conn.disconnect()
                if (loc.isNullOrBlank()) throw RuntimeException("Empty redirect location")
                val next = URL(URL(currentUrl), loc).toString()
                if (!AndroidBrowserDataStore.isStoreCompliantDownloadUrl(next)) {
                    throw RuntimeException("Disallowed redirect target")
                }
                currentUrl = next
                if (code == 303) curMethod = "GET"
                continue
            }
            return Pair(conn, currentUrl)
        }
        throw RuntimeException("Too many redirects")
    }

    private data class ProbeResult(
        val finalUrl: String,
        val totalBytes: Long,
        val acceptRanges: Boolean,
        val mimeType: String,
        val contentDisposition: String
    )

    private fun probeResource(
        url: String,
        referer: String,
        userAgent: String,
        cookieOverride: String,
        knownSizeBytes: Long,
        knownAcceptRanges: Boolean?,
        isPrivate: Boolean,
        run: ActiveRun
    ): ProbeResult {
        if (knownAcceptRanges == false || (knownSizeBytes in 1L..MULTIPART_THRESHOLD_BYTES)) {
            return ProbeResult(url, knownSizeBytes, knownAcceptRanges == true, "", "")
        }
        try {
            val (conn, finalUrl) = openWithRedirects(
                url,
                "HEAD",
                referer,
                userAgent,
                cookieOverride,
                isPrivate,
                null,
                run,
                connectTimeoutMs = 8000,
                readTimeoutMs = 8000
            )
            val code = conn.responseCode
            val len = conn.contentLengthLong.coerceAtLeast(0L)
            val ar = conn.getHeaderField("Accept-Ranges") ?: ""
            val ct = (conn.contentType ?: "").substringBefore(';').trim()
            val cd = conn.getHeaderField("Content-Disposition") ?: ""
            conn.disconnect()
            if (code in 200..299) {
                return ProbeResult(finalUrl, len, ar.contains("bytes", ignoreCase = true) && len > 0, ct, cd)
            }
        } catch (_: Exception) {
            if (run.paused.get() || run.cancelled.get()) throw RuntimeException("ABORTED")
        }

        // Dynamic endpoints frequently reject HEAD (405/403); stream directly with a single persistent GET
        return ProbeResult(url, 0L, false, "", "")
    }

    private fun computeSmartParts(totalBytes: Long, canMultiPart: Boolean): JSONArray {
        val arr = JSONArray()
        if (!canMultiPart || totalBytes <= MULTIPART_THRESHOLD_BYTES) {
            arr.put(
                JSONObject()
                    .put("index", 0)
                    .put("start", 0L)
                    .put("end", if (totalBytes > 0L) totalBytes - 1 else -1L)
                    .put("downloaded", 0L)
                    .put("done", false)
            )
            return arr
        }
        // Use 4 chunks for 2-8 MB and 6 chunks above 8 MB
        val count = if (totalBytes >= 8L * 1024L * 1024L) 6 else 4
        val chunkSize = (totalBytes + count - 1) / count
        for (i in 0 until count) {
            val start = i * chunkSize
            if (start >= totalBytes) break
            val end = minOf(totalBytes - 1, (i + 1) * chunkSize - 1)
            arr.put(JSONObject().put("index", arr.length()).put("start", start).put("end", end).put("downloaded", 0L).put("done", false))
        }
        return arr
    }

    private fun decodeDataUrl(dataUrl: String): ByteArray {
        val comma = dataUrl.indexOf(',')
        if (comma < 0) throw IllegalArgumentException("Invalid data URL")
        val meta = dataUrl.substring(0, comma)
        val body = dataUrl.substring(comma + 1)
        return if (meta.contains(";base64", ignoreCase = true)) {
            Base64.decode(body, Base64.DEFAULT)
        } else {
            try {
                URLDecoder.decode(body, "UTF-8").toByteArray(Charsets.UTF_8)
            } catch (_: Exception) {
                body.toByteArray(Charsets.UTF_8)
            }
        }
    }

    fun enqueue(
        url: String,
        filename: String = "",
        mimeType: String = "",
        referer: String = "",
        userAgent: String = "",
        isPrivate: Boolean = false,
        cookieOverride: String = "",
        sizeBytes: Long = 0L,
        acceptRanges: Boolean? = null,
        dataUrl: String = ""
    ): JSONObject {
        val isClient = AndroidBrowserDataStore.isClientGeneratedUrl(url) || dataUrl.isNotBlank()
        if (!isClient && !AndroidBrowserDataStore.isStoreCompliantDownloadUrl(url)) {
            throw IllegalArgumentException("URL rejected by store compliance filter")
        }
        val guess = filename.ifBlank {
            if (isClient) "portal-export" else URLUtil.guessFileName(url, null, mimeType)
        }
        val targetFile = allocateUniqueFile(guess)
        val rec = store.addDownload(
            JSONObject()
                .put("filename", targetFile.name)
                .put("url", url)
                .put("referer", referer)
                .put("mimeType", mimeType)
                .put("totalBytes", sizeBytes.coerceAtLeast(0L))
                .put("receivedBytes", 0L)
                .put("savePath", targetFile.absolutePath)
                .put("state", "queued")
                .put("acceptRanges", acceptRanges == true)
                .put("partsCount", 1)
                .put("parts", JSONArray())
                .put("speedBps", 0L)
                .put("error", "")
                .put("isPrivate", isPrivate)
        )
        onToast("Downloading ${targetFile.name}", false)
        onUpdated(store.listDownloads())

        val id = rec.getString("id")
        val effectiveDataUrl = dataUrl.ifBlank { if (url.startsWith("data:", ignoreCase = true)) url else "" }
        coordinator.submit {
            runWorker(
                id = id,
                referer = referer,
                userAgent = userAgent,
                cookieOverride = cookieOverride,
                knownSizeBytes = sizeBytes,
                knownAcceptRanges = acceptRanges,
                dataUrl = effectiveDataUrl,
                isPrivate = isPrivate,
                isResume = false
            )
        }
        return rec
    }

    fun pause(id: String): JSONObject? {
        activeRuns[id]?.let { run ->
            run.paused.set(true)
            controlExecutor.execute {
                synchronized(run.connections) {
                    run.connections.forEach { try { it.disconnect() } catch (_: Exception) {} }
                }
            }
        }
        val next = store.updateDownload(id, JSONObject().put("state", "paused").put("speedBps", 0L))
        onUpdated(store.listDownloads())
        return next
    }

    fun resume(id: String, referer: String = "", userAgent: String = ""): JSONObject? {
        val rec = store.getDownload(id) ?: return null
        if (rec.optString("state") == "completed" || activeRuns.containsKey(id)) return rec
        val effReferer = referer.ifBlank { rec.optString("referer") }
        val isPrivate = rec.optBoolean("isPrivate", false)
        val next = store.updateDownload(id, JSONObject().put("state", "queued").put("error", "").put("speedBps", 0L))
        onUpdated(store.listDownloads())
        coordinator.submit {
            runWorker(
                id = id,
                referer = effReferer,
                userAgent = userAgent,
                cookieOverride = "",
                knownSizeBytes = rec.optLong("totalBytes", 0L),
                knownAcceptRanges = if (rec.optBoolean("acceptRanges", false)) true else null,
                dataUrl = "",
                isPrivate = isPrivate,
                isResume = true
            )
        }
        return next
    }

    fun retry(id: String, referer: String = "", userAgent: String = ""): JSONObject? = resume(id, referer, userAgent)

    fun cancel(id: String): Boolean {
        activeRuns[id]?.let { run ->
            run.cancelled.set(true)
            controlExecutor.execute {
                synchronized(run.connections) {
                    run.connections.forEach { try { it.disconnect() } catch (_: Exception) {} }
                }
            }
        }
        val rec = store.getDownload(id)
        val savePath = rec?.optString("savePath").orEmpty()
        if (savePath.isNotEmpty()) {
            try { File("$savePath.part").delete() } catch (_: Exception) {}
        }
        val ok = store.deleteDownload(id)
        onUpdated(store.listDownloads())
        return ok
    }

    fun deleteDownloadFile(id: String): JSONObject {
        val run = activeRuns.remove(id)
        if (run != null) {
            run.cancelled.set(true)
            run.paused.set(false)
            controlExecutor.execute {
                synchronized(run.connections) {
                    run.connections.forEach { try { it.disconnect() } catch (_: Exception) {} }
                }
            }
        }
        val rec = store.getDownload(id) ?: return JSONObject()
            .put("ok", false)
            .put("deleted", false)
            .put("missing", true)
            .put("removedRecord", false)
            .put("message", "Download entry not found")

        val filename = rec.optString("filename").ifBlank { "file" }
        val savePath = rec.optString("savePath").trim()
        val mediaUriStr = rec.optString("mediaStoreUri").trim()
        var existedLocal = false
        var deletedLocal = false
        var deleteFailed = false
        var deletedMediaCount = 0

        if (savePath.isNotEmpty()) {
            try { File("$savePath.part").delete() } catch (_: Exception) {}
            val f = File(savePath)
            if (f.exists()) {
                existedLocal = true
                deletedLocal = try { f.delete() } catch (_: Exception) { false }
                if (!deletedLocal && f.exists()) {
                    deleteFailed = true
                }
            }
        }

        // Remove cached preview thumbnail if generated
        try {
            val thumbFile = File(File(context.cacheDir, "dl_thumbs"), "dl_${id.replace(Regex("[^a-zA-Z0-9_-]"), "")}.jpg")
            if (thumbFile.exists()) thumbFile.delete()
        } catch (_: Exception) {}

        // Delete exported copy from Android MediaStore (Scoped Storage Q+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            if (mediaUriStr.isNotEmpty()) {
                try {
                    deletedMediaCount += context.contentResolver.delete(Uri.parse(mediaUriStr), null, null)
                } catch (_: Exception) {
                    // Fallback to filename query below if URI cannot be removed directly
                }
            }
            if (deletedMediaCount == 0 && filename.isNotEmpty()) {
                try {
                    val proj = arrayOf(MediaStore.Downloads._ID)
                    val sel = "${MediaStore.Downloads.DISPLAY_NAME} = ?"
                    context.contentResolver.query(
                        MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                        proj,
                        sel,
                        arrayOf(filename),
                        null
                    )?.use { cursor ->
                        while (cursor.moveToNext()) {
                            val rowId = cursor.getLong(0)
                            val rowUri = Uri.withAppendedPath(MediaStore.Downloads.EXTERNAL_CONTENT_URI, rowId.toString())
                            try {
                                deletedMediaCount += context.contentResolver.delete(rowUri, null, null)
                            } catch (_: SecurityException) {
                                // Ignore items owned by another app under scoped storage
                            }
                        }
                    }
                } catch (_: Exception) {
                }
            }
        }

        if (deleteFailed && deletedMediaCount == 0) {
            return JSONObject()
                .put("ok", false)
                .put("deleted", false)
                .put("missing", false)
                .put("removedRecord", false)
                .put("error", "Permission denied or file in use; could not delete $filename")
        }

        val removedRecord = store.deleteDownload(id)
        onUpdated(store.listDownloads())
        val deletedAny = deletedLocal || deletedMediaCount > 0
        val wasMissing = !existedLocal && deletedMediaCount == 0
        val message = when {
            deletedAny -> "Deleted $filename from device"
            wasMissing -> "$filename was already missing from storage; removed entry"
            else -> "Removed $filename from list"
        }
        return JSONObject()
            .put("ok", true)
            .put("deleted", deletedAny)
            .put("missing", wasMissing)
            .put("removedRecord", removedRecord)
            .put("message", message)
    }

    private fun runWorker(
        id: String,
        referer: String,
        userAgent: String,
        cookieOverride: String,
        knownSizeBytes: Long,
        knownAcceptRanges: Boolean?,
        dataUrl: String,
        isPrivate: Boolean,
        isResume: Boolean
    ) {
        val rec = store.getDownload(id) ?: return
        if (rec.optString("state") == "paused") return
        val run = ActiveRun(id = id)
        activeRuns[id] = run

        try {
            val rawUrl = rec.getString("url")
            if (AndroidBrowserDataStore.isClientGeneratedUrl(rawUrl) || dataUrl.isNotBlank()) {
                val payloadUrl = dataUrl.ifBlank { rawUrl }
                if (!payloadUrl.startsWith("data:", ignoreCase = true)) {
                    throw RuntimeException("Blob download unavailable before save")
                }
                val bytes = decodeDataUrl(payloadUrl)
                val targetFile = File(rec.getString("savePath"))
                targetFile.parentFile?.mkdirs()
                targetFile.writeBytes(bytes)
                val mediaUri = exportToPublicMediaStore(targetFile, rec.optString("mimeType"))
                val thumbUri = generateThumbnailUri(id, targetFile, rec.optString("mimeType"))
                val singlePart = computeSmartParts(bytes.size.toLong(), false).apply {
                    getJSONObject(0).put("downloaded", bytes.size.toLong()).put("done", true)
                }
                store.updateDownload(
                    id,
                    JSONObject()
                        .put("receivedBytes", bytes.size.toLong())
                        .put("totalBytes", bytes.size.toLong())
                        .put("acceptRanges", false)
                        .put("partsCount", 1)
                        .put("parts", singlePart)
                        .put("speedBps", 0L)
                        .put("state", "completed")
                        .put("error", "")
                        .apply {
                            if (mediaUri.isNotEmpty()) put("mediaStoreUri", mediaUri)
                            if (thumbUri.isNotEmpty()) put("thumbnailUrl", thumbUri)
                        }
                )
                onUpdated(store.listDownloads())
                onToast("Downloaded ${targetFile.name}", false)
                return
            }

            val probe = probeResource(rawUrl, referer, userAgent, cookieOverride, knownSizeBytes, knownAcceptRanges, isPrivate, run)
            if (run.paused.get() || run.cancelled.get()) return

            val effectiveUrl = probe.finalUrl
            var targetFile = File(rec.getString("savePath"))
            if (!isResume && probe.contentDisposition.isNotBlank()) {
                val cdName = URLUtil.guessFileName(effectiveUrl, probe.contentDisposition, probe.mimeType)
                if (cdName.isNotBlank() && cdName != targetFile.name) {
                    targetFile = allocateUniqueFile(cdName)
                }
            }
            val partFile = File("${rec.getString("savePath")}.part")

            val canMultiPart = probe.acceptRanges && probe.totalBytes > MULTIPART_THRESHOLD_BYTES
            val existingParts = rec.optJSONArray("parts")
            val resumingMulti = isResume &&
                canMultiPart &&
                existingParts != null &&
                existingParts.length() > 1 &&
                partFile.exists() &&
                rec.optLong("totalBytes", 0L) == probe.totalBytes

            val parts = if (resumingMulti) existingParts!! else computeSmartParts(probe.totalBytes, canMultiPart)
            if (!resumingMulti && isResume && !canMultiPart && rec.optBoolean("acceptRanges", false) && rec.optLong("receivedBytes", 0L) > 0L && partFile.exists()) {
                parts.getJSONObject(0).put("downloaded", rec.optLong("receivedBytes", 0L))
            }

            if (!resumingMulti && parts.getJSONObject(0).optLong("downloaded", 0L) == 0L) {
                if (partFile.exists()) partFile.delete()
                partFile.parentFile?.mkdirs()
                RandomAccessFile(partFile, "rw").use { raf ->
                    if (canMultiPart && probe.totalBytes > 0L) raf.setLength(probe.totalBytes)
                }
            }

            val partDownloaded = LongArray(parts.length()) { i -> parts.getJSONObject(i).optLong("downloaded", 0L) }
            val initialTotal = partDownloaded.sum()
            run.lastWindowBytes = initialTotal

            store.updateDownload(
                id,
                JSONObject()
                    .put("filename", targetFile.name)
                    .put("mimeType", probe.mimeType.ifBlank { rec.optString("mimeType") })
                    .put("totalBytes", probe.totalBytes)
                    .put("receivedBytes", initialTotal)
                    .put("acceptRanges", canMultiPart || probe.acceptRanges)
                    .put("partsCount", parts.length())
                    .put("parts", parts)
                    .put("state", "in_progress")
            )
            onUpdated(store.listDownloads())

            val receivedTotal = AtomicLong(initialTotal)
            val progressLock = Any()

            fun flushProgress(force: Boolean = false) {
                val now = System.currentTimeMillis()
                synchronized(progressLock) {
                    if (!force && now - run.lastEmitAt < 250L) return
                    val totalGot = receivedTotal.get()
                    val dt = (now - run.lastWindowAt).coerceAtLeast(150L) / 1000.0
                    if (dt >= 0.45) {
                        val delta = (totalGot - run.lastWindowBytes).coerceAtLeast(0L)
                        run.speedBps = (delta / dt).toLong()
                        run.lastWindowAt = now
                        run.lastWindowBytes = totalGot
                    }
                    run.lastEmitAt = now
                    for (i in 0 until parts.length()) {
                        parts.getJSONObject(i).put("downloaded", partDownloaded[i])
                    }
                    store.updateDownload(
                        id,
                        JSONObject()
                            .put("receivedBytes", totalGot)
                            .put("parts", parts)
                            .put("speedBps", run.speedBps),
                        persistSync = force
                    )
                    onUpdated(store.listDownloads())
                }
            }

            var resolvedMime = probe.mimeType.ifBlank { rec.optString("mimeType") }
            var resolvedTotal = probe.totalBytes

            val futures = mutableListOf<Future<*>>()
            for (idx in 0 until parts.length()) {
                val pObj = parts.getJSONObject(idx)
                if (pObj.optBoolean("done", false)) continue
                futures.add(
                    partExecutor.submit {
                        val start = pObj.getLong("start")
                        val end = pObj.getLong("end")
                        var downloaded = partDownloaded[idx]
                        val offset = start + downloaded
                        if (end >= 0 && offset > end) {
                            pObj.put("done", true)
                            return@submit
                        }
                        val rangeHeader = if (canMultiPart || (idx == 0 && offset > 0)) {
                            "bytes=$offset-${if (end >= 0) end.toString() else ""}"
                        } else null

                        val (conn, finalGetUrl) = openWithRedirects(
                            effectiveUrl,
                            "GET",
                            referer,
                            userAgent,
                            cookieOverride,
                            isPrivate,
                            rangeHeader,
                            run
                        )
                        try {
                            val code = conn.responseCode
                            if (code >= 400) throw RuntimeException("HTTP $code")
                            if (rangeHeader != null && code == 200 && offset > 0) {
                                if (canMultiPart || idx > 0) throw RuntimeException("Range ignored ($code)")
                                val prev = downloaded
                                downloaded = 0L
                                partDownloaded[idx] = 0L
                                receivedTotal.addAndGet(-prev)
                                RandomAccessFile(partFile, "rw").use { it.setLength(0L) }
                            }
                            if (!canMultiPart && idx == 0) {
                                val respLen = conn.contentLengthLong.coerceAtLeast(0L)
                                val respCt = (conn.contentType ?: "").substringBefore(';').trim()
                                val respCd = conn.getHeaderField("Content-Disposition") ?: ""
                                val respAr = (conn.getHeaderField("Accept-Ranges") ?: "").contains("bytes", ignoreCase = true)
                                val patch = JSONObject()
                                if (respLen > 0L && resolvedTotal <= 0L) {
                                    resolvedTotal = if (code == 206) respLen + offset else respLen
                                    pObj.put("end", resolvedTotal - 1)
                                    patch.put("totalBytes", resolvedTotal)
                                }
                                if (respCt.isNotBlank()) {
                                    resolvedMime = respCt
                                    patch.put("mimeType", respCt)
                                }
                                if (respAr) patch.put("acceptRanges", true)
                                if (!isResume && respCd.isNotBlank()) {
                                    val cdName = URLUtil.guessFileName(finalGetUrl, respCd, respCt)
                                    if (cdName.isNotBlank() && cdName != targetFile.name) {
                                        targetFile = allocateUniqueFile(cdName)
                                        patch.put("filename", targetFile.name)
                                    }
                                }
                                if (patch.length() > 0) {
                                    store.updateDownload(id, patch, persistSync = false)
                                    onUpdated(store.listDownloads())
                                }
                            }

                            var writePos = start + downloaded
                            val buf = ByteArray(IO_BUFFER_SIZE)
                            RandomAccessFile(partFile, "rw").use { raf ->
                                raf.seek(writePos)
                                conn.inputStream.use { inp ->
                                    while (true) {
                                        if (run.paused.get() || run.cancelled.get()) throw RuntimeException("ABORTED")
                                        val read = inp.read(buf)
                                        if (read <= 0) break
                                        val writable = if (end >= 0) minOf(read, (end - writePos + 1).toInt()) else read
                                        if (writable > 0) {
                                            raf.write(buf, 0, writable)
                                            writePos += writable
                                            downloaded += writable
                                            partDownloaded[idx] = downloaded
                                            receivedTotal.addAndGet(writable.toLong())
                                            flushProgress(false)
                                        }
                                        if (end >= 0 && writePos > end) break
                                    }
                                }
                            }
                            pObj.put("done", true)
                            pObj.put("downloaded", downloaded)
                        } finally {
                            conn.disconnect()
                        }
                    }
                )
            }

            var firstErr: Throwable? = null
            for (f in futures) {
                try {
                    f.get()
                } catch (e: Throwable) {
                    if (firstErr == null) firstErr = e.cause ?: e
                    synchronized(run.connections) {
                        run.connections.forEach { try { it.disconnect() } catch (_: Exception) {} }
                    }
                }
            }
            if (firstErr != null) throw firstErr
            if (run.paused.get() || run.cancelled.get()) return

            if (partFile.exists()) {
                if (targetFile.exists()) targetFile.delete()
                partFile.renameTo(targetFile)
            }

            val mediaUri = exportToPublicMediaStore(targetFile, resolvedMime)
            val thumbUri = generateThumbnailUri(id, targetFile, resolvedMime)

            val finalTotal = if (resolvedTotal > 0L) resolvedTotal else receivedTotal.get()
            store.updateDownload(
                id,
                JSONObject()
                    .put("filename", targetFile.name)
                    .put("savePath", targetFile.absolutePath)
                    .put("receivedBytes", finalTotal)
                    .put("totalBytes", finalTotal)
                    .put("parts", parts)
                    .put("speedBps", 0L)
                    .put("state", "completed")
                    .put("error", "")
                    .apply {
                        if (mediaUri.isNotEmpty()) put("mediaStoreUri", mediaUri)
                        if (thumbUri.isNotEmpty()) put("thumbnailUrl", thumbUri)
                    }
            )
            onUpdated(store.listDownloads())
            onToast("Downloaded ${targetFile.name}", false)
        } catch (e: Exception) {
            if (run.cancelled.get()) return
            if (run.paused.get()) {
                store.updateDownload(id, JSONObject().put("state", "paused").put("speedBps", 0L))
                onUpdated(store.listDownloads())
                return
            }
            val msg = e.message ?: "Error"
            store.updateDownload(
                id,
                JSONObject()
                    .put("state", "error")
                    .put("speedBps", 0L)
                    .put("error", if (msg == "ABORTED") "Interrupted" else msg)
            )
            onUpdated(store.listDownloads())
            onToast("Download failed ($msg)", true)
        } finally {
            activeRuns.remove(id)
        }
    }

    private fun exportToPublicMediaStore(file: File, mimeType: String): String {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !file.exists()) return ""
        return try {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                put(MediaStore.Downloads.MIME_TYPE, mimeType.ifBlank { "application/octet-stream" })
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return ""
            context.contentResolver.openOutputStream(uri)?.use { out ->
                FileInputStream(file).use { inp -> inp.copyTo(out) }
            }
            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            context.contentResolver.update(uri, values, null, null)
            uri.toString()
        } catch (_: Exception) {
            // App-private downloads dir still keeps file accessible via DownloadFileProvider
            ""
        }
    }

    fun shutdown() {
        for (id in activeRuns.keys.toList()) {
            activeRuns[id]?.paused?.set(true)
        }
        coordinator.shutdownNow()
        controlExecutor.shutdownNow()
        partExecutor.shutdownNow()
    }
}
