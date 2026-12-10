package `in`.ariantechinnovations.arianflow

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class AndroidJobStore(context: Context) {
    private val prefs = context.getSharedPreferences("autodom_jobs_store", Context.MODE_PRIVATE)
    private val jobs = LinkedHashMap<String, JSONObject>()

    init {
        load()
    }

    @Synchronized
    private fun load() {
        val raw = prefs.getString("jobs_json", null) ?: return
        try {
            val root = JSONObject(raw)
            val arr = root.optJSONArray("jobs") ?: return
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id")
                if (id.isNotEmpty()) jobs[id] = obj
            }
        } catch (_: Exception) {
        }
    }

    @Synchronized
    private fun save() {
        val arr = JSONArray()
        for (j in jobs.values) arr.put(j)
        val root = JSONObject().put("version", 1).put("jobs", arr)
        prefs.edit().putString("jobs_json", root.toString()).commit()
    }

    fun computeScopeKey(urlString: String?, scopeMode: String = "origin"): String {
        if (urlString.isNullOrBlank()) return "unknown"
        return try {
            val u = URI(urlString)
            val port = if (u.port > 0) ":${u.port}" else ""
            val origin = "${u.scheme}://${u.host ?: ""}$port"
            if (scopeMode == "origin_path") "$origin${u.rawPath ?: ""}" else origin
        } catch (_: Exception) {
            urlString.take(120)
        }
    }

    @Synchronized
    fun createJob(
        tabId: String,
        url: String,
        scopeMode: String,
        script: String,
        rawData: String,
        submitGuard: Boolean,
        errorMode: String,
        persistent: Boolean
    ): JSONObject {
        for (existing in jobs.values) {
            if (existing.optString("tabId") == tabId && existing.optBoolean("active", false)) {
                existing.put("active", false)
                val st = existing.optString("status")
                if (st in listOf("running", "waiting_reload", "resuming", "submit_guard", "paused")) {
                    existing.put("status", "stopped")
                }
            }
        }

        val now = System.currentTimeMillis()
        val scopeKey = computeScopeKey(url, scopeMode)
        val id = UUID.randomUUID().toString()
        val job = JSONObject().apply {
            put("id", id)
            put("tabId", tabId)
            put("url", url)
            put("scopeKey", scopeKey)
            put("scopeMode", scopeMode)
            put("name", "Job @ $scopeKey")
            put("script", script)
            put("rawData", rawData)
            put("submitGuard", submitGuard)
            put("errorMode", if (errorMode == "pause") "pause" else "continue")
            put("persistent", persistent)
            put("status", "running")
            put("active", persistent)
            put("currentStep", "Starting…")
            put("totalCount", 0)
            put("completedKeys", JSONArray())
            put("failedKeys", JSONArray())
            put("custom", JSONObject())
            put("logs", JSONArray().put(JSONObject().put("ts", now).put("message", "Job started")))
            put("startedAt", now)
            put("updatedAt", now)
            put("lastRunAt", now)
            put("runCount", 1)
        }
        jobs[id] = job
        save()
        return JSONObject(job.toString())
    }

    @Synchronized
    fun getJob(jobId: String?): JSONObject? {
        if (jobId.isNullOrBlank()) return null
        val j = jobs[jobId] ?: return null
        return JSONObject(j.toString())
    }

    @Synchronized
    fun findActiveJobForTabAndUrl(tabId: String, url: String): JSONObject? {
        for (j in jobs.values) {
            if (!j.optBoolean("active", false)) continue
            if (j.optString("tabId") != tabId) continue
            val mode = j.optString("scopeMode", "origin")
            if (computeScopeKey(url, mode) == j.optString("scopeKey")) {
                return JSONObject(j.toString())
            }
        }
        return null
    }

    @Synchronized
    fun findLatestJobForScope(url: String, scopeMode: String = "origin"): JSONObject? {
        val scopeKey = computeScopeKey(url, scopeMode)
        return jobs.values
            .filter { it.optString("scopeKey") == scopeKey }
            .maxByOrNull { it.optLong("updatedAt", 0L) }
            ?.let { JSONObject(it.toString()) }
    }

    @Synchronized
    fun markCompleted(jobId: String, key: String, meta: JSONObject?): JSONObject? {
        val j = jobs[jobId] ?: return null
        val completed = j.optJSONArray("completedKeys") ?: JSONArray().also { j.put("completedKeys", it) }
        var exists = false
        for (i in 0 until completed.length()) {
            if (completed.optString(i) == key) {
                exists = true
                break
            }
        }
        if (!exists) completed.put(key)

        val failed = j.optJSONArray("failedKeys") ?: JSONArray()
        val nextFailed = JSONArray()
        for (i in 0 until failed.length()) {
            val item = failed.optJSONObject(i)
            if (item != null && item.optString("key") != key) nextFailed.put(item)
        }
        j.put("failedKeys", nextFailed)
        if (meta != null) {
            val custom = j.optJSONObject("custom") ?: JSONObject().also { j.put("custom", it) }
            custom.put("last_$key", meta)
        }
        j.put("updatedAt", System.currentTimeMillis())
        save()
        return JSONObject(j.toString())
    }

    @Synchronized
    fun markFailed(jobId: String, key: String, reason: String): JSONObject? {
        val j = jobs[jobId] ?: return null
        val failed = j.optJSONArray("failedKeys") ?: JSONArray()
        val nextFailed = JSONArray()
        for (i in 0 until failed.length()) {
            val item = failed.optJSONObject(i)
            if (item != null && item.optString("key") != key) nextFailed.put(item)
        }
        val ts = System.currentTimeMillis()
        nextFailed.put(JSONObject().put("key", key).put("reason", reason).put("ts", ts))
        j.put("failedKeys", nextFailed)
        appendLogInternal(j, "Failed [$key]: $reason", ts)
        j.put("updatedAt", ts)
        save()
        return JSONObject(j.toString())
    }

    @Synchronized
    fun setStep(jobId: String, step: String): JSONObject? {
        val j = jobs[jobId] ?: return null
        j.put("currentStep", step)
        j.put("updatedAt", System.currentTimeMillis())
        save()
        return JSONObject(j.toString())
    }

    @Synchronized
    fun setTotal(jobId: String, total: Int): JSONObject? {
        val j = jobs[jobId] ?: return null
        j.put("totalCount", maxOf(0, total))
        j.put("updatedAt", System.currentTimeMillis())
        save()
        return JSONObject(j.toString())
    }

    @Synchronized
    fun saveCheckpoint(jobId: String, patch: JSONObject?): JSONObject? {
        val j = jobs[jobId] ?: return null
        if (patch != null) {
            val custom = j.optJSONObject("custom") ?: JSONObject().also { j.put("custom", it) }
            for (k in patch.keys()) custom.put(k, patch.get(k))
        }
        j.put("updatedAt", System.currentTimeMillis())
        save()
        return JSONObject(j.toString())
    }

    @Synchronized
    fun appendLog(jobId: String, msg: String): JSONObject? {
        val j = jobs[jobId] ?: return null
        val ts = System.currentTimeMillis()
        appendLogInternal(j, msg, ts)
        j.put("updatedAt", ts)
        save()
        return JSONObject(j.toString())
    }

    private fun appendLogInternal(j: JSONObject, msg: String, ts: Long) {
        val logs = j.optJSONArray("logs") ?: JSONArray().also { j.put("logs", it) }
        logs.put(JSONObject().put("ts", ts).put("message", msg))
        if (logs.length() > 200) {
            val trimmed = JSONArray()
            for (i in logs.length() - 200 until logs.length()) trimmed.put(logs.get(i))
            j.put("logs", trimmed)
        }
    }

    @Synchronized
    fun setStatus(
        jobId: String,
        status: String,
        active: Boolean? = null,
        currentStep: String? = null,
        incrementRunCount: Boolean = false,
        logMessage: String? = null
    ): JSONObject? {
        val j = jobs[jobId] ?: return null
        j.put("status", status)
        if (status in listOf("stopped", "completed", "error")) {
            j.put("active", false)
        } else if (active != null) {
            j.put("active", active)
        }
        if (currentStep != null) j.put("currentStep", currentStep)
        if (incrementRunCount) j.put("runCount", j.optInt("runCount", 1) + 1)
        val ts = System.currentTimeMillis()
        if (logMessage != null) appendLogInternal(j, logMessage, ts)
        j.put("updatedAt", ts)
        save()
        return JSONObject(j.toString())
    }

    @Synchronized
    fun stopAllActiveForTab(tabId: String, reason: String = "Stopped by Kill Switch"): List<JSONObject> {
        val stopped = mutableListOf<JSONObject>()
        for (j in jobs.values) {
            if (j.optString("tabId") == tabId) {
                val st = j.optString("status")
                if (j.optBoolean("active", false) || st in listOf("running", "waiting_reload", "resuming", "submit_guard", "paused")) {
                    setStatus(j.getString("id"), "stopped", active = false, currentStep = reason, logMessage = reason)?.let {
                        stopped.add(it)
                    }
                }
            }
        }
        return stopped
    }

    @Synchronized
    fun clearJob(jobId: String): Boolean {
        val removed = jobs.remove(jobId) != null
        if (removed) save()
        return removed
    }

    @Synchronized
    fun getHudSnapshot(jobId: String): JSONObject? {
        val j = jobs[jobId] ?: return null
        val completedCount = j.optJSONArray("completedKeys")?.length() ?: 0
        val failedCount = j.optJSONArray("failedKeys")?.length() ?: 0
        val totalCount = j.optInt("totalCount", 0)
        val currentStep = j.optString("currentStep", "")
        return JSONObject().apply {
            put("jobId", j.optString("id"))
            put("status", j.optString("status"))
            put("completedCount", completedCount)
            put("totalCount", totalCount)
            put("failedCount", failedCount)
            put("currentStep", currentStep)
            put("message", currentStep)
            put("etaText", "")
        }
    }
}

class AndroidRecipeStore(context: Context) {
    private val prefs = context.getSharedPreferences("autodom_recipes_store", Context.MODE_PRIVATE)
    private val recipes = LinkedHashMap<String, JSONObject>()

    init {
        load()
    }

    @Synchronized
    private fun load() {
        val raw = prefs.getString("recipes_json", null) ?: return
        try {
            val root = JSONObject(raw)
            val arr = root.optJSONArray("recipes") ?: return
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id")
                if (id.isNotEmpty()) recipes[id] = obj
            }
        } catch (_: Exception) {
        }
    }

    @Synchronized
    private fun save() {
        val arr = JSONArray()
        for (r in recipes.values) arr.put(r)
        val root = JSONObject().put("version", 1).put("recipes", arr)
        prefs.edit().putString("recipes_json", root.toString()).commit()
    }

    @Synchronized
    fun listRecipes(): JSONArray {
        val sorted = recipes.values.sortedByDescending { it.optString("updatedAt") }
        val out = JSONArray()
        for (r in sorted) out.put(JSONObject(r.toString()))
        return out
    }

    @Synchronized
    fun saveRecipe(input: JSONObject): JSONObject {
        val name = input.optString("name").trim()
        val script = input.optString("script")
        require(name.isNotEmpty()) { "Recipe name is required" }
        require(script.isNotBlank()) { "Recipe script cannot be empty" }

        val existingId = input.optString("id").takeIf { it.isNotEmpty() && recipes.containsKey(it) }
        val id = existingId ?: UUID.randomUUID().toString()
        val now = System.currentTimeMillis().toString()

        val recipe = JSONObject().apply {
            put("format", "autodom-recipe")
            put("version", 1)
            put("id", id)
            put("name", name)
            put("description", input.optString("description", "").trim())
            put("urlPattern", input.optString("urlPattern", "*").trim())
            put("scopeMode", if (input.optString("scopeMode") == "origin_path") "origin_path" else "origin")
            put("submitGuard", input.optBoolean("submitGuard", true))
            put("errorMode", if (input.optString("errorMode") == "pause") "pause" else "continue")
            put("persistent", input.optBoolean("persistent", false))
            put("script", script)
            put("rawData", input.optString("rawData", ""))
            put("createdAt", existingId?.let { recipes[it]?.optString("createdAt") } ?: now)
            put("updatedAt", now)
        }
        recipes[id] = recipe
        save()
        return JSONObject(recipe.toString())
    }

    @Synchronized
    fun deleteRecipe(id: String): Boolean {
        val removed = recipes.remove(id) != null
        if (removed) save()
        return removed
    }
}

class AndroidVaultStore(context: Context) {
    private val prefs = context.getSharedPreferences("autodom_vault_store", Context.MODE_PRIVATE)
    private val entries = LinkedHashMap<String, JSONObject>()
    private var offerSave = true
    private var autoFillSingle = false

    companion object {
        private const val KEY_ALIAS = "autodom_vault_aes_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    }

    init {
        load()
    }

    private fun getOrCreateKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(KEY_ALIAS, null) as? SecretKey
        if (existing != null) return existing
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        gen.init(
            KeyGenParameterSpec.Builder(
                KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
            )
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return gen.generateKey()
    }

    private fun encryptSecret(plain: String): String {
        return try {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val iv = cipher.iv
            val enc = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
            "gcm:" + Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(enc, Base64.NO_WRAP)
        } catch (_: Exception) {
            "b64:" + Base64.encodeToString(plain.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
        }
    }

    private fun decryptSecret(raw: String): String {
        if (raw.isEmpty()) return ""
        return try {
            if (raw.startsWith("gcm:")) {
                val parts = raw.split(":")
                if (parts.size == 3) {
                    val iv = Base64.decode(parts[1], Base64.NO_WRAP)
                    val data = Base64.decode(parts[2], Base64.NO_WRAP)
                    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
                    cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
                    return String(cipher.doFinal(data), Charsets.UTF_8)
                }
            } else if (raw.startsWith("b64:")) {
                return String(Base64.decode(raw.removePrefix("b64:"), Base64.NO_WRAP), Charsets.UTF_8)
            }
            raw
        } catch (_: Exception) {
            ""
        }
    }

    fun normalizeOrigin(urlString: String?): String {
        if (urlString.isNullOrBlank()) return ""
        return try {
            val u = URI(urlString)
            val port = if (u.port > 0) ":${u.port}" else ""
            "${u.scheme}://${u.host ?: ""}$port"
        } catch (_: Exception) {
            urlString.trim()
        }
    }

    @Synchronized
    private fun load() {
        val raw = prefs.getString("vault_json", null) ?: return
        try {
            val root = JSONObject(raw)
            root.optJSONObject("settings")?.let { s ->
                offerSave = s.optBoolean("offerSave", true)
                autoFillSingle = s.optBoolean("autoFillSingle", false)
            }
            val arr = root.optJSONArray("entries") ?: return
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id")
                val origin = obj.optString("origin")
                if (id.isNotEmpty() && origin.isNotEmpty()) {
                    val dec = decryptSecret(obj.optString("passwordEnc", obj.optString("password", "")))
                    obj.put("password", dec)
                    entries[id] = obj
                }
            }
        } catch (_: Exception) {
        }
    }

    @Synchronized
    private fun save() {
        val arr = JSONArray()
        for (e in entries.values) {
            val copy = JSONObject(e.toString())
            copy.put("passwordEnc", encryptSecret(copy.optString("password", "")))
            copy.remove("password")
            arr.put(copy)
        }
        val settings = JSONObject().put("offerSave", offerSave).put("autoFillSingle", autoFillSingle)
        val root = JSONObject().put("version", 1).put("settings", settings).put("entries", arr)
        prefs.edit().putString("vault_json", root.toString()).commit()
    }

    @Synchronized
    fun getSettings(): JSONObject = JSONObject().put("offerSave", offerSave).put("autoFillSingle", autoFillSingle)

    @Synchronized
    fun updateSettings(patch: JSONObject): JSONObject {
        if (patch.has("offerSave")) offerSave = patch.optBoolean("offerSave", true)
        if (patch.has("autoFillSingle")) autoFillSingle = patch.optBoolean("autoFillSingle", false)
        save()
        return getSettings()
    }

    @Synchronized
    fun listCredentials(originFilter: String? = null): JSONArray {
        val target = originFilter?.takeIf { it.isNotBlank() }?.let { normalizeOrigin(it) }
        val sorted = entries.values
            .filter { target == null || it.optString("origin") == target }
            .sortedByDescending { it.optLong("updatedAt", 0L) }
        val out = JSONArray()
        for (e in sorted) out.put(JSONObject(e.toString()))
        return out
    }

    @Synchronized
    fun hasMatchingCredential(urlOrOrigin: String, username: String, password: String): Boolean {
        val norm = normalizeOrigin(urlOrOrigin)
        val u = username.trim()
        return entries.values.any {
            it.optString("origin") == norm && it.optString("username") == u && it.optString("password") == password
        }
    }

    @Synchronized
    fun saveCredential(input: JSONObject): JSONObject {
        val normOrigin = normalizeOrigin(input.optString("origin").ifBlank { input.optString("url") })
        require(normOrigin.isNotEmpty() && normOrigin != "null") { "Valid site origin is required" }
        val cleanUser = input.optString("username", "").trim()
        val cleanPass = input.optString("password", "")
        require(cleanPass.isNotEmpty()) { "Password cannot be empty" }

        val existing = input.optString("id").takeIf { it.isNotEmpty() }?.let { entries[it] }
            ?: entries.values.firstOrNull { it.optString("origin") == normOrigin && it.optString("username") == cleanUser }

        val now = System.currentTimeMillis()
        val id = existing?.optString("id") ?: UUID.randomUUID().toString()
        val label = input.optString("label", "").trim().ifEmpty { normOrigin.replace(Regex("^https?://"), "") }
        val record = JSONObject().apply {
            put("id", id)
            put("origin", normOrigin)
            put("label", label)
            put("username", cleanUser)
            put("password", cleanPass)
            put("usernameSelector", input.optString("usernameSelector", existing?.optString("usernameSelector") ?: ""))
            put("passwordSelector", input.optString("passwordSelector", existing?.optString("passwordSelector") ?: ""))
            put("createdAt", existing?.optLong("createdAt", now) ?: now)
            put("updatedAt", now)
        }
        entries[id] = record
        save()
        return JSONObject(record.toString())
    }

    @Synchronized
    fun deleteCredential(id: String): Boolean {
        val removed = entries.remove(id) != null
        if (removed) save()
        return removed
    }
}

class AndroidBrowserDataStore(context: Context) {
    private val prefs = context.getSharedPreferences("autodom_browser_data_store", Context.MODE_PRIVATE)
    private val bookmarks = LinkedHashMap<String, JSONObject>()
    private val history = mutableListOf<JSONObject>()
    private val pinned = LinkedHashMap<String, JSONObject>()
    private val downloads = mutableListOf<JSONObject>()
    private val originShields = LinkedHashMap<String, JSONObject>()
    private var appTheme: String = "off"
    private var defaultShields = JSONObject()
        .put("shieldsEnabled", true)
        .put("blockAdsTrackers", true)
        .put("blockPopups", true)
        .put("isolateThirdParty", true)
        .put("darkenPages", true)
        .put("darkMode", "off")

    init {
        load()
    }

    private fun normalizeOrigin(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        return try {
            val u = URI(raw.trim())
            if (u.scheme.isNullOrBlank() || u.host.isNullOrBlank()) ""
            else if (u.port > 0) "${u.scheme}://${u.host}:${u.port}"
            else "${u.scheme}://${u.host}"
        } catch (_: Exception) {
            ""
        }
    }

    @Synchronized
    private fun load() {
        val raw = prefs.getString("data_json", null) ?: return
        try {
            val root = JSONObject(raw)
            root.optJSONArray("bookmarks")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val id = o.optString("id")
                    if (id.isNotEmpty()) bookmarks[id] = o
                }
            }
            root.optJSONArray("history")?.let { arr ->
                for (i in 0 until minOf(arr.length(), 500)) {
                    val o = arr.optJSONObject(i) ?: continue
                    if (!isHistoryExcludedUrl(o.optString("url"))) {
                        history.add(o)
                    }
                }
            }
            root.optJSONArray("pinned")?.let { arr ->
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val url = o.optString("url")
                    if (url.isNotEmpty()) pinned[url] = o
                }
            }
            root.optJSONArray("downloads")?.let { arr ->
                for (i in 0 until minOf(arr.length(), 100)) {
                    arr.optJSONObject(i)?.let { downloads.add(it) }
                }
            }
            root.optJSONObject("defaultShields")?.let { ds ->
                defaultShields = JSONObject(ds.toString())
                if (!defaultShields.has("darkenPages")) defaultShields.put("darkenPages", true)
            }
            val savedTheme = root.optString("appTheme", defaultShields.optString("darkMode", "off"))
            appTheme = if (savedTheme in listOf("off", "dark", "amoled")) savedTheme else "off"
            defaultShields.put("darkMode", appTheme)
            root.optJSONObject("originShields")?.let { os ->
                val it = os.keys()
                while (it.hasNext()) {
                    val k = it.next()
                    os.optJSONObject(k)?.let { v -> originShields[k] = v }
                }
            }
        } catch (_: Exception) {
        }
    }

    @Synchronized
    private fun save(immediate: Boolean = true) {
        val root = JSONObject()
        val bmArr = JSONArray().apply { bookmarks.values.forEach { put(it) } }
        val hArr = JSONArray().apply { history.take(500).forEach { put(it) } }
        val pArr = JSONArray().apply { pinned.values.forEach { put(it) } }
        val dArr = JSONArray().apply { downloads.take(100).forEach { put(it) } }
        val osObj = JSONObject().apply { originShields.forEach { (k, v) -> put(k, v) } }
        root.put("version", 1)
            .put("bookmarks", bmArr)
            .put("history", hArr)
            .put("pinned", pArr)
            .put("downloads", dArr)
            .put("appTheme", appTheme)
            .put("defaultShields", defaultShields)
            .put("originShields", osObj)
        val ed = prefs.edit().putString("data_json", root.toString())
        if (immediate) ed.commit() else ed.apply()
    }

    @Synchronized
    fun getAppTheme(): String = if (appTheme in listOf("off", "dark", "amoled")) appTheme else "off"

    @Synchronized
    fun setAppTheme(mode: String): String {
        val next = if (mode in listOf("off", "dark", "amoled")) mode else "off"
        appTheme = next
        defaultShields.put("darkMode", next)
        save()
        return next
    }

    @Synchronized
    private fun resolveCanonicalFolder(rawFolder: String?): String {
        val clean = rawFolder?.trim()?.ifEmpty { "General" } ?: "General"
        val lower = clean.lowercase()
        val existingArr = listFolders()
        for (i in 0 until existingArr.length()) {
            val ex = existingArr.optString(i)
            if (ex.lowercase() == lower) return ex
        }
        return clean
    }

    @Synchronized
    fun listFolders(): JSONArray {
        val map = linkedMapOf("general" to "General", "portals" to "Portals")
        for (b in bookmarks.values) {
            val f = b.optString("folder").trim()
            if (f.isNotEmpty() && !map.containsKey(f.lowercase())) {
                map[f.lowercase()] = f
            }
        }
        return JSONArray().apply { map.values.sortedBy { it.lowercase() }.forEach { put(it) } }
    }

    @Synchronized
    fun listBookmarks(folder: String? = null, query: String = ""): JSONArray {
        val q = query.trim().lowercase()
        val targetFolder = folder
            ?.trim()
            ?.takeIf { it.isNotEmpty() && !it.equals("All", ignoreCase = true) && !it.equals("null", ignoreCase = true) }
            ?.lowercase()
        val filtered = bookmarks.values.filter { b ->
            val bFolder = b.optString("folder").trim().ifEmpty { "General" }
            val fMatch = targetFolder == null || bFolder.lowercase() == targetFolder
            val qMatch = q.isEmpty() || "${b.optString("title")} ${b.optString("url")} $bFolder".lowercase().contains(q)
            fMatch && qMatch
        }.sortedByDescending { it.optLong("updatedAt", 0L) }
        return JSONArray().apply {
            filtered.forEach { b ->
                val copy = JSONObject(b.toString())
                copy.put("folder", copy.optString("folder").trim().ifEmpty { "General" })
                put(copy)
            }
        }
    }

    @Synchronized
    fun findBookmarkByUrl(url: String): JSONObject? {
        val u = url.trim()
        val found = bookmarks.values.firstOrNull { it.optString("url") == u }
        return found?.let { JSONObject(it.toString()) }
    }

    @Synchronized
    fun addBookmark(input: JSONObject): JSONObject {
        val url = input.optString("url").trim()
        require(url.isNotEmpty()) { "Valid bookmark URL is required" }
        val inputId = input.optString("id").trim()
        val title = input.optString("title").trim().ifEmpty { url }
        val folder = resolveCanonicalFolder(input.optString("folder"))
        val existing = (if (inputId.isNotEmpty()) bookmarks[inputId] else null)
            ?: bookmarks.values.firstOrNull { it.optString("url") == url }
        val now = System.currentTimeMillis()
        val id = existing?.optString("id")?.ifBlank { null } ?: UUID.randomUUID().toString()
        val rec = JSONObject().apply {
            put("id", id)
            put("url", url)
            put("title", title)
            put("folder", folder)
            put("createdAt", existing?.optLong("createdAt", now) ?: now)
            put("updatedAt", now)
        }
        bookmarks[id] = rec
        save()
        return JSONObject(rec.toString())
    }

    @Synchronized
    fun toggleBookmark(input: JSONObject): JSONObject {
        val url = input.optString("url").trim()
        val existing = bookmarks.values.firstOrNull { it.optString("url") == url }
        return if (existing != null) {
            bookmarks.remove(existing.optString("id"))
            save()
            JSONObject().put("bookmarked", false).put("item", JSONObject.NULL)
        } else {
            val saved = addBookmark(input)
            JSONObject().put("bookmarked", true).put("item", saved)
        }
    }

    @Synchronized
    fun deleteBookmark(id: String): Boolean {
        val removed = bookmarks.remove(id) != null
        if (removed) save()
        return removed
    }

    @Synchronized
    fun recordVisit(url: String, title: String, isPrivate: Boolean) {
        if (isPrivate) return
        val u = url.trim()
        if (isHistoryExcludedUrl(u)) return
        val cleanTitle = title.trim().ifEmpty { u }
        val now = System.currentTimeMillis()
        if (history.isNotEmpty() && history[0].optString("url") == u && (now - history[0].optLong("visitedAt", 0L)) < 120_000L) {
            history[0].put("title", cleanTitle).put("visitedAt", now)
            save()
            return
        }
        val entry = JSONObject()
            .put("id", UUID.randomUUID().toString())
            .put("url", u)
            .put("title", cleanTitle)
            .put("visitedAt", now)
        history.add(0, entry)
        while (history.size > 500) history.removeAt(history.lastIndex)
        save()
    }

    @Synchronized
    fun searchHistory(query: String = ""): JSONArray {
        val q = query.trim().lowercase()
        val rows = history.filter { q.isEmpty() || "${it.optString("title")} ${it.optString("url")}".lowercase().contains(q) }.take(120)
        return JSONArray().apply { rows.forEach { put(JSONObject(it.toString())) } }
    }

    @Synchronized
    fun deleteHistoryEntry(id: String): Boolean {
        val before = history.size
        history.removeAll { it.optString("id") == id }
        val changed = history.size != before
        if (changed) save()
        return changed
    }

    @Synchronized
    fun clearHistory(range: String = "all"): Int {
        val now = System.currentTimeMillis()
        when (range) {
            "hour" -> history.removeAll { it.optLong("visitedAt", 0L) >= now - 3_600_000L }
            "day" -> history.removeAll { it.optLong("visitedAt", 0L) >= now - 86_400_000L }
            else -> history.clear()
        }
        save()
        return history.size
    }

    @Synchronized
    fun pinPortal(input: JSONObject): JSONObject {
        val url = input.optString("url").trim()
        val title = input.optString("title").trim().ifEmpty { url }
        val item = JSONObject().put("url", url).put("title", title).put("addedAt", System.currentTimeMillis())
        pinned[url] = item
        save()
        return item
    }

    @Synchronized
    fun listPinned(): JSONArray = JSONArray().apply { pinned.values.forEach { put(JSONObject(it.toString())) } }

    @Synchronized
    fun unpinPortal(url: String): Boolean {
        val removed = pinned.remove(url.trim()) != null
        if (removed) save()
        return removed
    }

    @Synchronized
    fun normalizeInterruptedDownloadsOnBoot(): Boolean {
        var changed = false
        for (dl in downloads) {
            val state = dl.optString("state")
            if (state == "in_progress" || state == "queued") {
                dl.put("state", "paused")
                dl.put("speedBps", 0L)
                dl.put("updatedAt", System.currentTimeMillis())
                changed = true
            }
        }
        if (changed) save()
        return changed
    }

    @Synchronized
    fun addDownload(item: JSONObject): JSONObject {
        val rec = JSONObject(item.toString()).apply {
            if (optString("id").isEmpty()) put("id", UUID.randomUUID().toString())
            if (!has("partsCount")) put("partsCount", 1)
            if (!has("parts")) put("parts", JSONArray())
            if (!has("speedBps")) put("speedBps", 0L)
            if (!has("error")) put("error", "")
            put("startedAt", System.currentTimeMillis())
            put("updatedAt", System.currentTimeMillis())
        }
        downloads.add(0, rec)
        while (downloads.size > 100) downloads.removeAt(downloads.lastIndex)
        save()
        return JSONObject(rec.toString())
    }

    @Synchronized
    fun getDownload(id: String): JSONObject? {
        val target = downloads.firstOrNull { it.optString("id") == id } ?: return null
        return JSONObject(target.toString())
    }

    @Synchronized
    fun updateDownload(id: String, patch: JSONObject, persistSync: Boolean = true): JSONObject? {
        val target = downloads.firstOrNull { it.optString("id") == id } ?: return null
        val keys = patch.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            target.put(k, patch.get(k))
        }
        target.put("updatedAt", System.currentTimeMillis())
        save(persistSync)
        return JSONObject(target.toString())
    }

    @Synchronized
    fun listDownloads(): JSONArray = JSONArray().apply { downloads.forEach { put(JSONObject(it.toString())) } }

    @Synchronized
    fun deleteDownload(id: String): Boolean {
        val before = downloads.size
        downloads.removeAll { it.optString("id") == id }
        val changed = downloads.size != before
        if (changed) save()
        return changed
    }

    @Synchronized
    fun clearDownloads(): Boolean {
        downloads.clear()
        save()
        return true
    }

    @Synchronized
    fun getDefaultShields(): JSONObject = JSONObject(defaultShields.toString())

    @Synchronized
    fun getShieldsForOrigin(urlOrOrigin: String?): JSONObject {
        val origin = normalizeOrigin(urlOrOrigin)
        val ov = if (origin.isNotEmpty()) originShields[origin] else null
        val siteDm = ov?.optString("darkMode")?.takeIf { it in listOf("off", "dark", "amoled") } ?: "auto"
        val darkenPages = defaultShields.optBoolean("darkenPages", true)
        val defaultPageDark = if (darkenPages) getAppTheme() else "off"
        val dm = if (siteDm != "auto") siteDm else defaultPageDark
        return JSONObject().apply {
            put("origin", origin)
            put("shieldsEnabled", ov?.optBoolean("shieldsEnabled", defaultShields.optBoolean("shieldsEnabled", true)) ?: defaultShields.optBoolean("shieldsEnabled", true))
            put("blockAdsTrackers", ov?.optBoolean("blockAdsTrackers", defaultShields.optBoolean("blockAdsTrackers", true)) ?: defaultShields.optBoolean("blockAdsTrackers", true))
            put("blockPopups", ov?.optBoolean("blockPopups", defaultShields.optBoolean("blockPopups", true)) ?: defaultShields.optBoolean("blockPopups", true))
            put("isolateThirdParty", ov?.optBoolean("isolateThirdParty", defaultShields.optBoolean("isolateThirdParty", true)) ?: defaultShields.optBoolean("isolateThirdParty", true))
            put("darkenPages", darkenPages)
            put("darkMode", dm)
            put("siteDarkMode", siteDm)
        }
    }

    @Synchronized
    fun setShieldsForOrigin(urlOrOrigin: String?, patch: JSONObject): JSONObject {
        if (patch.has("darkenPages")) {
            defaultShields.put("darkenPages", patch.optBoolean("darkenPages", true))
        }
        val origin = normalizeOrigin(urlOrOrigin)
        if (origin.isEmpty()) {
            if (patch.has("darkenPages")) save()
            val dp = defaultShields.optBoolean("darkenPages", true)
            val dm = if (dp) getAppTheme() else "off"
            return JSONObject(defaultShields.toString())
                .put("darkenPages", dp)
                .put("darkMode", dm)
                .put("siteDarkMode", "auto")
        }
        val prev = originShields[origin] ?: JSONObject()
        val next = JSONObject(prev.toString())
        for (k in listOf("shieldsEnabled", "blockAdsTrackers", "blockPopups", "isolateThirdParty")) {
            if (patch.has(k)) next.put(k, patch.optBoolean(k))
        }
        if (patch.has("darkMode")) {
            val dm = patch.optString("darkMode", "")
            when {
                dm == "auto" || dm.isBlank() -> next.remove("darkMode")
                dm in listOf("off", "dark", "amoled") -> next.put("darkMode", dm)
            }
        }
        originShields[origin] = next
        save()
        return getShieldsForOrigin(origin)
    }

    companion object {
        private val AD_HOSTS = setOf(
            "doubleclick.net", "googlesyndication.com", "googleadservices.com",
            "google-analytics.com", "googletagmanager.com", "googletagservices.com",
            "adservice.google.com", "pagead2.googlesyndication.com", "connect.facebook.net",
            "ads.twitter.com", "analytics.twitter.com", "ads-api.twitter.com",
            "ads.linkedin.com", "px.ads.linkedin.com", "snap.licdn.com", "analytics.tiktok.com",
            "bat.bing.com", "hotjar.com", "mixpanel.com", "segment.io", "segment.com",
            "amplitude.com", "criteo.com", "taboola.com", "outbrain.com",
            "scorecardresearch.com", "quantserve.com", "adnxs.com", "pubmatic.com",
            "rubiconproject.com", "openx.net", "amazon-adsystem.com", "clarity.ms",
            "adroll.com", "adsrvr.org", "demdex.net", "omtrdc.net", "nr-data.net",
            "ads.yahoo.com", "advertising.com", "mediavine.com", "adthrive.com",
            "yieldmo.com", "sharethrough.com", "triplelift.com", "casalemedia.com",
            "indexexchange.com", "smartadserver.com", "teads.tv", "moatads.com",
            "doubleverify.com", "integralads.com", "chartbeat.com", "crazyegg.com",
            "fullstory.com", "logrocket.com"
        )
        private val DISALLOWED_DOWNLOAD_HOSTS = setOf(
            "youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "youtube-nocookie.com", "googlevideo.com"
        )
        private val DOWNLOADABLE_EXTS = setOf("pdf", "xlsx", "xls", "csv", "docx", "doc", "zip", "png", "jpg", "jpeg", "webp", "gif", "mp4", "webm", "mov")
        private val TRACKER_PATH = Regex("/(gtag/js|analytics\\.js|fbevents\\.js|pagead/|adserver|ads/|telemetry|tracking|beacon)", RegexOption.IGNORE_CASE)
        private val TRACKER_SUB = Regex("^(ads?|adservice|analytics|metrics|pixel|tracker|telemetry)\\.", RegexOption.IGNORE_CASE)
        private val EXCLUDED_HISTORY_SCHEME = Regex("^(about|chrome|chrome-extension|devtools|autodom|javascript|data|blob|view-source|file):", RegexOption.IGNORE_CASE)
        private val LOOPBACK_URL = Regex("^https?://(localhost|127\\.0\\.0\\.1|0\\.0\\.0\\.0|\\[::1])(:\\d+)?(/|$)", RegexOption.IGNORE_CASE)

        fun isHistoryExcludedUrl(raw: String?): Boolean {
            val u = (raw ?: "").trim()
            if (u.isEmpty()) return true
            return EXCLUDED_HISTORY_SCHEME.containsMatchIn(u) || LOOPBACK_URL.containsMatchIn(u)
        }

        private fun hostMatchesSet(hostname: String, set: Set<String>): Boolean {
            if (hostname.isEmpty()) return false
            if (set.contains(hostname)) return true
            val parts = hostname.split('.').filter { it.isNotEmpty() }
            for (i in 1 until parts.size) {
                if (set.contains(parts.subList(i, parts.size).joinToString("."))) return true
            }
            return false
        }

        fun isClientGeneratedUrl(rawUrl: String?): Boolean {
            val low = rawUrl?.trim()?.lowercase() ?: return false
            return low.startsWith("blob:") || low.startsWith("data:")
        }

        fun canonicalizeUrl(rawUrl: String?): String {
            val raw = rawUrl?.trim() ?: return ""
            if (raw.isEmpty()) return ""
            if (isClientGeneratedUrl(raw)) return raw.substringBefore('#')
            return try {
                val u = URI(raw)
                val base = URI(u.scheme?.lowercase(), u.authority?.lowercase(), u.path, u.query, null)
                base.toString().removeSuffix("?")
            } catch (_: Exception) {
                raw.substringBefore('#').removeSuffix("?")
            }
        }

        fun isStoreCompliantDownloadUrl(rawUrl: String?, allowClientUrls: Boolean = false): Boolean {
            val uStr = rawUrl?.trim() ?: return false
            val low = uStr.lowercase()
            if (low.startsWith("magnet:") || low.startsWith("bittorrent:")) return false
            if (allowClientUrls && (low.startsWith("blob:") || low.startsWith("data:"))) return true
            return try {
                val u = URI(uStr)
                val scheme = (u.scheme ?: "").lowercase()
                if (scheme != "http" && scheme != "https") return false
                val host = (u.host ?: "").lowercase()
                if (hostMatchesSet(host, DISALLOWED_DOWNLOAD_HOSTS)) return false
                if ((u.path ?: "").lowercase().endsWith(".torrent")) return false
                true
            } catch (_: Exception) {
                false
            }
        }

        fun detectDownloadableFromUrl(rawUrl: String?): JSONObject? {
            if (!isStoreCompliantDownloadUrl(rawUrl)) return null
            return try {
                val u = URI(rawUrl!!)
                val path = u.path ?: ""
                val seg = path.substringAfterLast('/', "")
                val ext = seg.substringAfterLast('.', "").lowercase()
                if (!DOWNLOADABLE_EXTS.contains(ext)) return null
                val kind = when (ext) {
                    "png", "jpg", "jpeg", "webp", "gif" -> "image"
                    "mp4", "webm", "mov" -> "video"
                    "xlsx", "xls", "csv" -> "spreadsheet"
                    "zip" -> "archive"
                    else -> "document"
                }
                JSONObject()
                    .put("url", rawUrl)
                    .put("filename", seg.ifBlank { "portal-file.$ext" })
                    .put("ext", ext)
                    .put("kind", kind)
                    .put("source", "network")
                    .put("label", seg.ifBlank { "portal-file.$ext" })
            } catch (_: Exception) {
                null
            }
        }

        fun normalizeBlockedRequestKey(requestUrl: String?): String {
            val raw = requestUrl?.trim() ?: return ""
            if (raw.isEmpty()) return ""
            return try {
                val u = URI(raw)
                val host = (u.host ?: "").lowercase()
                val cleanPath = (u.path ?: "/").trimEnd('/').ifEmpty { "/" }
                if (host.isNotEmpty()) "$host$cleanPath" else raw.lowercase().take(240)
            } catch (_: Exception) {
                raw.lowercase().substringBefore('?').substringBefore('#').take(240)
            }
        }

        fun shouldBlockRequest(requestUrl: String?, firstPartyUrl: String?, shields: JSONObject?): Boolean {
            if (requestUrl.isNullOrBlank() || shields == null) return false
            if (!shields.optBoolean("shieldsEnabled", true) || !shields.optBoolean("blockAdsTrackers", true)) return false
            return try {
                val u = URI(requestUrl)
                val host = (u.host ?: "").lowercase()
                if (host.isEmpty() || host == "127.0.0.1" || host == "localhost" || host == "::1") return false
                if (hostMatchesSet(host, AD_HOSTS)) return true
                val topHost = try { URI(firstPartyUrl ?: "").host?.lowercase() ?: "" } catch (_: Exception) { "" }
                val thirdParty = topHost.isNotEmpty() && host != topHost && !host.endsWith(".$topHost") && !topHost.endsWith(".$host")
                thirdParty && (TRACKER_SUB.containsMatchIn(host) || TRACKER_PATH.containsMatchIn(u.path ?: ""))
            } catch (_: Exception) {
                false
            }
        }
    }
}

class AndroidSessionStore(context: Context) {
    private val prefs = context.getSharedPreferences("autodom_session_store", Context.MODE_PRIVATE)

    @Synchronized
    fun load(): JSONObject {
        val raw = prefs.getString("session_json", null)
            ?: return JSONObject().put("tabs", JSONArray()).put("closedTabs", JSONArray())
        return try {
            val root = JSONObject(raw)
            val inTabs = root.optJSONArray("tabs") ?: JSONArray()
            val outTabs = JSONArray()
            for (i in 0 until minOf(inTabs.length(), 32)) {
                val t = inTabs.optJSONObject(i) ?: continue
                if (t.optBoolean("isPrivate", false)) continue
                val url = t.optString("url", "").trim()
                if (url.isEmpty() || url.equals("about:blank", ignoreCase = true)) continue
                outTabs.put(
                    JSONObject()
                        .put("id", t.optString("id").ifBlank { UUID.randomUUID().toString() })
                        .put("url", url)
                        .put("title", t.optString("title", "New Tab").take(180))
                        .put("desktopMode", t.optBoolean("desktopMode", false))
                        .put("scrollX", maxOf(0, t.optInt("scrollX", 0)))
                        .put("scrollY", maxOf(0, t.optInt("scrollY", 0)))
                        .put("activeJobId", t.optString("activeJobId", ""))
                )
            }
            val inClosed = root.optJSONArray("closedTabs") ?: JSONArray()
            val outClosed = JSONArray()
            for (i in 0 until minOf(inClosed.length(), 15)) {
                val c = inClosed.optJSONObject(i) ?: continue
                if (c.optBoolean("isPrivate", false) || c.optString("url").isBlank()) continue
                outClosed.put(c)
            }
            JSONObject()
                .put("tabs", outTabs)
                .put("activeTabId", root.optString("activeTabId", ""))
                .put("closedTabs", outClosed)
                .put("updatedAt", root.optLong("updatedAt", 0L))
        } catch (_: Exception) {
            JSONObject().put("tabs", JSONArray()).put("closedTabs", JSONArray())
        }
    }

    @Synchronized
    fun save(tabsArr: JSONArray, activeTabId: String?, closedTabsArr: JSONArray) {
        val root = JSONObject()
            .put("version", 1)
            .put("tabs", tabsArr)
            .put("activeTabId", activeTabId ?: "")
            .put("closedTabs", closedTabsArr)
            .put("updatedAt", System.currentTimeMillis())
        prefs.edit().putString("session_json", root.toString()).commit()
    }
}
