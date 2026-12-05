package com.autodom.browser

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
