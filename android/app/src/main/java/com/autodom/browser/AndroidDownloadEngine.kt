package com.autodom.browser

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.provider.MediaStore
import android.webkit.CookieManager
import android.webkit.URLUtil
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream
import java.io.RandomAccessFile
import java.net.HttpURLConnection
import java.net.URL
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
    private val coordinator = Executors.newCachedThreadPool()
    private val partExecutor = Executors.newFixedThreadPool(16)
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

    private fun attachAuthHeaders(conn: HttpURLConnection, url: String, referer: String, userAgent: String, isPrivate: Boolean) {
        if (!isPrivate) {
            try {
                val cookie = CookieManager.getInstance().getCookie(url)
                if (!cookie.isNullOrBlank()) conn.setRequestProperty("Cookie", cookie)
            } catch (_: Exception) {
                // ignore cookie error
            }
        }
        if (referer.isNotBlank()) conn.setRequestProperty("Referer", referer)
        if (userAgent.isNotBlank()) conn.setRequestProperty("User-Agent", userAgent)
    }

    private fun openWithRedirects(
        rawUrl: String,
        method: String,
        referer: String,
        userAgent: String,
        isPrivate: Boolean,
        rangeHeader: String? = null,
        run: ActiveRun? = null
    ): Pair<HttpURLConnection, String> {
        var currentUrl = rawUrl
        var curMethod = method
        for (hop in 0..5) {
            val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                requestMethod = curMethod
                connectTimeout = 15000
                readTimeout = 30000
                attachAuthHeaders(this, currentUrl, referer, userAgent, isPrivate)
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
        isPrivate: Boolean,
        run: ActiveRun
    ): ProbeResult {
        try {
            val (conn, finalUrl) = openWithRedirects(url, "HEAD", referer, userAgent, isPrivate, null, run)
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

        val (conn, finalUrl) = openWithRedirects(url, "GET", referer, userAgent, isPrivate, "bytes=0-0", run)
        val code = conn.responseCode
        val contentRange = conn.getHeaderField("Content-Range") ?: ""
        val ar = conn.getHeaderField("Accept-Ranges") ?: ""
        val ct = (conn.contentType ?: "").substringBefore(';').trim()
        val cd = conn.getHeaderField("Content-Disposition") ?: ""
        var total = conn.contentLengthLong.coerceAtLeast(0L)
        var accepts = false
        if (code == 206) {
            accepts = true
            Regex("/(\\d+)\\s*$").find(contentRange)?.groupValues?.getOrNull(1)?.toLongOrNull()?.let {
                total = it
            }
        } else if (ar.contains("bytes", ignoreCase = true) && total > 0L) {
            accepts = true
        }
        conn.disconnect()
        if (code >= 400) throw RuntimeException("HTTP $code")
        return ProbeResult(finalUrl, total, accepts, ct, cd)
    }

    private fun computeParts(totalBytes: Long, maxParts: Int = 8, minChunkSize: Long = 16 * 1024L): JSONArray {
        val arr = JSONArray()
        if (totalBytes <= 0L) {
            arr.put(JSONObject().put("index", 0).put("start", 0L).put("end", -1L).put("downloaded", 0L).put("done", false))
            return arr
        }
        if (totalBytes < minChunkSize * 2) {
            arr.put(JSONObject().put("index", 0).put("start", 0L).put("end", totalBytes - 1).put("downloaded", 0L).put("done", false))
            return arr
        }
        val count = (totalBytes / minChunkSize).toInt().coerceIn(1, maxParts)
        val chunkSize = (totalBytes + count - 1) / count
        for (i in 0 until count) {
            val start = i * chunkSize
            if (start >= totalBytes) break
            val end = minOf(totalBytes - 1, (i + 1) * chunkSize - 1)
            arr.put(JSONObject().put("index", arr.length()).put("start", start).put("end", end).put("downloaded", 0L).put("done", false))
        }
        return arr
    }

    fun enqueue(
        url: String,
        filename: String = "",
        mimeType: String = "",
        referer: String = "",
        userAgent: String = "",
        isPrivate: Boolean = false
    ): JSONObject {
        if (!AndroidBrowserDataStore.isStoreCompliantDownloadUrl(url)) {
            throw IllegalArgumentException("URL rejected by store compliance filter")
        }
        val guess = filename.ifBlank { URLUtil.guessFileName(url, null, mimeType) }
        val targetFile = allocateUniqueFile(guess)
        val rec = store.addDownload(
            JSONObject()
                .put("filename", targetFile.name)
                .put("url", url)
                .put("referer", referer)
                .put("mimeType", mimeType)
                .put("totalBytes", 0L)
                .put("receivedBytes", 0L)
                .put("savePath", targetFile.absolutePath)
                .put("state", "in_progress")
                .put("acceptRanges", false)
                .put("partsCount", 1)
                .put("parts", JSONArray())
                .put("speedBps", 0L)
                .put("error", "")
                .put("isPrivate", isPrivate)
        )
        onToast("Downloading ${targetFile.name}", false)
        onUpdated(store.listDownloads())

        val id = rec.getString("id")
        coordinator.submit { runWorker(id, referer, userAgent, isPrivate, isResume = false) }
        return rec
    }

    fun pause(id: String): JSONObject? {
        activeRuns[id]?.let { run ->
            run.paused.set(true)
            coordinator.execute {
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
        val next = store.updateDownload(id, JSONObject().put("state", "in_progress").put("error", "").put("speedBps", 0L))
        onUpdated(store.listDownloads())
        coordinator.submit { runWorker(id, effReferer, userAgent, isPrivate, isResume = true) }
        return next
    }

    fun retry(id: String, referer: String = "", userAgent: String = ""): JSONObject? = resume(id, referer, userAgent)

    fun cancel(id: String): Boolean {
        activeRuns[id]?.let { run ->
            run.cancelled.set(true)
            coordinator.execute {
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

    private fun runWorker(id: String, referer: String, userAgent: String, isPrivate: Boolean, isResume: Boolean) {
        val rec = store.getDownload(id) ?: return
        val run = ActiveRun(id = id)
        activeRuns[id] = run

        try {
            val probe = probeResource(rec.getString("url"), referer, userAgent, isPrivate, run)
            if (run.paused.get() || run.cancelled.get()) return

            val effectiveUrl = probe.finalUrl
            var targetFile = File(rec.getString("savePath"))
            if (!isResume && probe.contentDisposition.isNotBlank()) {
                val cdName = URLUtil.guessFileName(effectiveUrl, probe.contentDisposition, probe.mimeType)
                if (cdName.isNotBlank() && cdName != targetFile.name) {
                    targetFile = allocateUniqueFile(cdName)
                }
            }
            val partFile = File("${targetFile.absolutePath}.part")

            val minChunk = 16 * 1024L
            val canMultiPart = probe.acceptRanges && probe.totalBytes >= minChunk * 2
            val existingParts = rec.optJSONArray("parts")
            val resumingMulti = isResume &&
                canMultiPart &&
                existingParts != null &&
                existingParts.length() > 0 &&
                partFile.exists() &&
                rec.optLong("totalBytes", 0L) == probe.totalBytes

            val parts = if (resumingMulti) existingParts!! else computeParts(probe.totalBytes, 8, minChunk)

            if (!resumingMulti) {
                if (partFile.exists()) partFile.delete()
                RandomAccessFile(partFile, "rw").use { raf ->
                    if (probe.totalBytes > 0L) raf.setLength(probe.totalBytes)
                }
            }

            val partDownloaded = LongArray(parts.length()) { i -> parts.getJSONObject(i).optLong("downloaded", 0L) }
            val initialTotal = partDownloaded.sum()
            run.lastWindowBytes = initialTotal

            store.updateDownload(
                id,
                JSONObject()
                    .put("filename", targetFile.name)
                    .put("savePath", targetFile.absolutePath)
                    .put("mimeType", probe.mimeType.ifBlank { rec.optString("mimeType") })
                    .put("totalBytes", probe.totalBytes)
                    .put("receivedBytes", initialTotal)
                    .put("acceptRanges", canMultiPart)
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
                    if (!force && now - run.lastEmitAt < 180L) return
                    val totalGot = receivedTotal.get()
                    val dt = (now - run.lastWindowAt).coerceAtLeast(150L) / 1000.0
                    if (dt >= 0.4) {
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
                            .put("speedBps", run.speedBps)
                    )
                    onUpdated(store.listDownloads())
                }
            }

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
                        val rangeHeader = if (canMultiPart || (end >= 0 && offset > 0)) {
                            "bytes=$offset-${if (end >= 0) end.toString() else ""}"
                        } else null

                        val (conn, _) = openWithRedirects(effectiveUrl, "GET", referer, userAgent, isPrivate, rangeHeader, run)
                        try {
                            val code = conn.responseCode
                            if (code >= 400) throw RuntimeException("HTTP $code")
                            if (rangeHeader != null && code == 200 && offset > 0) {
                                if (canMultiPart || idx > 0) throw RuntimeException("Range ignored ($code)")
                                val prev = downloaded
                                downloaded = 0L
                                partDownloaded[idx] = 0L
                                receivedTotal.addAndGet(-prev)
                            }
                            var writePos = start + downloaded
                            val buf = ByteArray(16 * 1024)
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

            exportToPublicMediaStore(targetFile, probe.mimeType.ifBlank { rec.optString("mimeType") })

            val finalTotal = if (probe.totalBytes > 0L) probe.totalBytes else receivedTotal.get()
            store.updateDownload(
                id,
                JSONObject()
                    .put("receivedBytes", finalTotal)
                    .put("totalBytes", finalTotal)
                    .put("parts", parts)
                    .put("speedBps", 0L)
                    .put("state", "completed")
                    .put("error", "")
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

    private fun exportToPublicMediaStore(file: File, mimeType: String) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || !file.exists()) return
        try {
            val values = ContentValues().apply {
                put(MediaStore.Downloads.DISPLAY_NAME, file.name)
                put(MediaStore.Downloads.MIME_TYPE, mimeType.ifBlank { "application/octet-stream" })
                put(MediaStore.Downloads.IS_PENDING, 1)
            }
            val uri = context.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: return
            context.contentResolver.openOutputStream(uri)?.use { out ->
                FileInputStream(file).use { inp -> inp.copyTo(out) }
            }
            values.clear()
            values.put(MediaStore.Downloads.IS_PENDING, 0)
            context.contentResolver.update(uri, values, null, null)
        } catch (_: Exception) {
            // App-private downloads dir still keeps file accessible via DownloadFileProvider
        }
    }

    fun shutdown() {
        for (id in activeRuns.keys.toList()) {
            activeRuns[id]?.paused?.set(true)
        }
        coordinator.shutdownNow()
        partExecutor.shutdownNow()
    }
}
