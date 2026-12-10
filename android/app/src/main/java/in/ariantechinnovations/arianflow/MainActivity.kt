package `in`.ariantechinnovations.arianflow

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.animation.DecelerateInterpolator
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.URLEncoder
import java.util.Collections
import java.util.HashSet
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : AppCompatActivity() {

    private data class TabState(
        val id: String,
        var webView: WebView?,
        var url: String,
        var title: String = "Loading…",
        var isLoading: Boolean = true,
        var isSleeping: Boolean = false,
        var lastActiveAt: Long = System.currentTimeMillis(),
        var desktopMode: Boolean = false,
        var forceFitMobile: Boolean = false,
        var isPrivate: Boolean = false,
        var privateDarkMode: String? = null,
        val hiddenSelectors: MutableList<String> = mutableListOf(),
        var blockedCount: Int = 0,
        var blockedPopupsCount: Int = 0,
        val blockedTrackerKeys: MutableSet<String> = Collections.synchronizedSet(HashSet()),
        var hasInjectedBottomUi: Boolean = false,
        var lastScrollX: Int = 0,
        var lastScrollY: Int = 0,
        var pendingRestoreScrollX: Int = 0,
        var pendingRestoreScrollY: Int = 0,
        var xrayVisible: Boolean = false,
        var lastInspection: JSONObject? = null,
        var activeJobId: String? = null,
        var activeToken: String? = null,
        var hudToken: String? = null,
        var loginToken: String? = null,
        var pageFileToken: String? = null,
        var executingJob: Boolean = false,
        var navigatedDuringRun: Boolean = false,
        var reloadedDuringRun: Boolean = false,
        var aborted: Boolean = false,
        var submitGuardRpcId: Int? = null,
        var pendingResumeJobId: String? = null,
        var resumeRunnable: Runnable? = null
    )

    private val uiHandler = Handler(Looper.getMainLooper())
    private lateinit var rootContainer: FrameLayout
    private lateinit var shellWebView: WebView
    private lateinit var pageContainer: FrameLayout
    private var customFullscreenView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var preFullscreenOrientation: Int = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED

    private lateinit var jobStore: AndroidJobStore
    private lateinit var recipeStore: AndroidRecipeStore
    private lateinit var vaultStore: AndroidVaultStore
    private lateinit var browserDataStore: AndroidBrowserDataStore
    private lateinit var sessionStore: AndroidSessionStore
    private lateinit var downloadEngine: AndroidDownloadEngine

    private lateinit var distillerSource: String
    private lateinit var runtimeSource: String
    private lateinit var overlaySource: String
    private lateinit var autofillSource: String
    private lateinit var viewportFitSource: String
    private lateinit var downloadUtilsSource: String
    private lateinit var contentBlockerSource: String

    private lateinit var mobileUa: String
    private val desktopUa =
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

    private val tabs = LinkedHashMap<String, TabState>()
    private val pageFilesByTab = ConcurrentHashMap<String, LinkedHashMap<String, JSONObject>>()
    private val tabOrder = mutableListOf<String>()
    private val closedTabs = mutableListOf<JSONObject>()
    private var activeTabId: String? = null
    private var drawerOpen = false
    private var drawerSnap = "half"
    private var chromeHeightDp = 50
    private var bottomInsetDp = 50
    private var immersiveMode = false
    private var chromeAutoHidden = false
    private var overlayOpen = false
    private var chromeAnimator: ValueAnimator? = null
    private var pendingSaveCredential: JSONObject? = null

    private val evalCallbacks = ConcurrentHashMap<Int, (Boolean, String, String) -> Unit>()
    private val evalSeq = AtomicInteger(1)

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingExportJson: String? = null

    companion object {
        private const val REQ_FILE_PICKER = 1001
        private const val REQ_EXPORT_RECIPE = 1002
        private const val START_PAGE_URL = "file:///android_asset/autodom/renderer/start.html"
        private const val IDLE_TAB_SLEEP_MS = 600_000L
    }

    private val tabSleepRunnable = object : Runnable {
        override fun run() {
            sleepIdleTabs(IDLE_TAB_SLEEP_MS)
            uiHandler.postDelayed(this, 60_000L)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        distillerSource = readAsset("autodom/core/distiller.js")
        runtimeSource = readAsset("autodom/core/runtime-bridge.js")
        overlaySource = readAsset("autodom/core/overlay.js")
        autofillSource = readAsset("autodom/core/autofill.js")
        viewportFitSource = readAsset("autodom/core/viewport-fit.js")
        downloadUtilsSource = readAsset("autodom/core/download-utils.js")
        contentBlockerSource = readAsset("autodom/core/content-blocker.js")
        mobileUa = buildCleanMobileUa(WebSettings.getDefaultUserAgent(this))

        jobStore = AndroidJobStore(this)
        recipeStore = AndroidRecipeStore(this)
        vaultStore = AndroidVaultStore(this)
        browserDataStore = AndroidBrowserDataStore(this)
        sessionStore = AndroidSessionStore(this)
        applyAppWindowTheme()
        downloadEngine = AndroidDownloadEngine(
            this,
            browserDataStore,
            onUpdated = { arr -> sendToShell("browser:downloads-updated", arr) },
            onToast = { msg, isWarn ->
                sendToShell("autodom:toast", JSONObject().put("message", msg).apply { if (isWarn) put("type", "warn") })
            }
        )

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
        }

        shellWebView = WebView(this).apply {
            configureShellWebSettings(settings)
            addJavascriptInterface(ShellHostBridge(), "__autodomAndroidHost")
            webViewClient = object : WebViewClient() {}
            webChromeClient = object : WebChromeClient() {
                override fun onShowFileChooser(
                    webView: WebView?,
                    filePathCallback: ValueCallback<Array<Uri>>?,
                    fileChooserParams: FileChooserParams?
                ): Boolean {
                    this@MainActivity.filePathCallback?.onReceiveValue(null)
                    this@MainActivity.filePathCallback = filePathCallback
                    val intent = fileChooserParams?.createIntent()
                        ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                        }
                    @Suppress("DEPRECATION")
                    startActivityForResult(intent, REQ_FILE_PICKER)
                    return true
                }
            }
        }

        pageContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.WHITE)
        }

        rootContainer.addView(
            shellWebView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        rootContainer.addView(
            pageContainer,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )

        window.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED)
        setContentView(rootContainer)
        applyAppWindowTheme()
        rootContainer.addOnLayoutChangeListener { _, l, t, r, b, ol, ot, or, ob ->
            if ((r - l) != (or - ol) || (b - t) != (ob - ot)) {
                uiHandler.post {
                    updateLayoutBounds()
                    if (customFullscreenView == null) {
                        activeTabId?.let { tabs[it] }?.let {
                            applyViewportMode(it)
                            syncChromePillForTab(it)
                        }
                    }
                }
            }
        }
        updateLayoutBounds()

        shellWebView.loadUrl("file:///android_asset/autodom/renderer/index.html")
        val savedSession = sessionStore.load()
        val savedClosed = savedSession.optJSONArray("closedTabs")
        if (savedClosed != null) {
            for (i in 0 until savedClosed.length()) {
                savedClosed.optJSONObject(i)?.let { closedTabs.add(it) }
            }
        }
        val savedTabs = savedSession.optJSONArray("tabs")
        if (savedTabs != null && savedTabs.length() > 0) {
            val targetActive = savedSession.optString("activeTabId", "").ifBlank {
                savedTabs.optJSONObject(savedTabs.length() - 1)?.optString("id") ?: ""
            }
            for (i in 0 until savedTabs.length()) {
                val st = savedTabs.optJSONObject(i) ?: continue
                val tid = st.optString("id").ifBlank { UUID.randomUUID().toString() }
                createTab(
                    initialUrl = st.optString("url", START_PAGE_URL),
                    makeActive = (tid == targetActive),
                    isPrivate = false,
                    desktopModeOverride = st.optBoolean("desktopMode", false),
                    tabIdOverride = tid,
                    titleOverride = st.optString("title", "New Tab"),
                    scrollX = st.optInt("scrollX", 0),
                    scrollY = st.optInt("scrollY", 0),
                    activeJobId = st.optString("activeJobId", "").ifBlank { null },
                    skipSessionSave = true
                )
            }
            if (tabs.containsKey(targetActive)) {
                switchTab(targetActive, skipSessionSave = true)
            }
        } else {
            createTab(START_PAGE_URL, makeActive = true)
        }
        uiHandler.postDelayed(tabSleepRunnable, 60_000L)
    }

    override fun onPause() {
        persistSessionState()
        super.onPause()
    }

    override fun onStop() {
        persistSessionState()
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        persistSessionState()
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        uiHandler.removeCallbacks(tabSleepRunnable)
        customFullscreenView?.let { (it.parent as? ViewGroup)?.removeView(it) }
        customFullscreenView = null
        customViewCallback = null
        persistSessionState()
        super.onDestroy()
        downloadEngine.shutdown()
        for (tab in tabs.values) {
            tab.webView?.destroy()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_FILE_PICKER) {
            val uris = WebChromeClient.FileChooserParams.parseResult(resultCode, data)
            filePathCallback?.onReceiveValue(uris)
            filePathCallback = null
        } else if (requestCode == REQ_EXPORT_RECIPE && resultCode == RESULT_OK) {
            val uri = data?.data
            val json = pendingExportJson
            pendingExportJson = null
            if (uri != null && json != null) {
                try {
                    contentResolver.openOutputStream(uri)?.use { it.write(json.toByteArray(Charsets.UTF_8)) }
                    sendToShell("autodom:toast", JSONObject().put("message", "Exported recipe file"))
                } catch (e: Exception) {
                    sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", e.message ?: "Export failed"))
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (customFullscreenView != null) {
            exitVideoFullscreen()
            return
        }
        if (immersiveMode || chromeAutoHidden) {
            immersiveMode = false
            chromeAutoHidden = false
            activeTabId?.let { tabs[it] }?.let { syncChromePillForTab(it) }
            updateLayoutBounds(animateChrome = true)
            emitStateUpdate()
            return
        }
        if (overlayOpen) {
            shellWebView.evaluateJavascript(
                "document.getElementById('browser-hub')?.classList.add('hidden'); window.__autodomForcePushInsets && window.__autodomForcePushInsets();",
                null
            )
            return
        }
        if (drawerOpen) {
            drawerOpen = false
            updateLayoutBounds()
            emitStateUpdate()
            return
        }
        val active = activeTabId?.let { tabs[it] }
        if (active?.webView?.canGoBack() == true) {
            active.webView?.goBack()
            return
        }
        @Suppress("DEPRECATION")
        super.onBackPressed()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureShellWebSettings(s: WebSettings) {
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.databaseEnabled = true
        s.allowFileAccess = true
        @Suppress("DEPRECATION")
        s.allowFileAccessFromFileURLs = true
        @Suppress("DEPRECATION")
        s.allowUniversalAccessFromFileURLs = true
        s.useWideViewPort = false
        s.loadWithOverviewMode = false
        s.setSupportZoom(false)
        s.builtInZoomControls = false
        s.displayZoomControls = false
        s.textZoom = 100
    }

    private fun buildCleanMobileUa(rawDefaultUa: String?): String {
        val cleaned = (rawDefaultUa ?: "").trim()
            .replace(Regex(";\\s*wv\\b", RegexOption.IGNORE_CASE), "")
            .replace(Regex("\\(\\s*;\\s*"), "(")
            .replace(Regex(";\\s*\\)"), ")")
            .replace(Regex("\\bVersion/\\d+\\.\\d+\\s+"), "")
            .replace(Regex("\\s{2,}"), " ")
            .trim()
        if (cleaned.isBlank() || !cleaned.contains("Chrome/", ignoreCase = true)) {
            return "Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"
        }
        return cleaned
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun applyPageWebSettings(tab: TabState, resetScale: Boolean = false) {
        val wv = tab.webView ?: return
        val s = wv.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.databaseEnabled = true
        s.allowFileAccess = true
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        s.setSupportZoom(true)
        s.builtInZoomControls = true
        s.displayZoomControls = false
        s.textZoom = 100
        s.mediaPlaybackRequiresUserGesture = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
        val targetUa = if (tab.desktopMode) desktopUa else mobileUa
        s.userAgentString = targetUa.replace(Regex(";\\s*wv\\b", RegexOption.IGNORE_CASE), "")
        val shields = browserDataStore.getShieldsForOrigin(tab.url)
        val allowThirdParty = !tab.isPrivate &&
            !(shields.optBoolean("shieldsEnabled", true) && shields.optBoolean("isolateThirdParty", true))
        CookieManager.getInstance().setAcceptThirdPartyCookies(wv, allowThirdParty)
        val pageDark = getTabDarkMode(tab)
        val isDarkMode = pageDark != "off" && !isStartPageUrl(tab.url)
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) {
            WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, isDarkMode)
        } else if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK)) {
            @Suppress("DEPRECATION")
            WebSettingsCompat.setForceDark(
                s,
                if (isDarkMode) WebSettingsCompat.FORCE_DARK_ON else WebSettingsCompat.FORCE_DARK_OFF
            )
            if (WebViewFeature.isFeatureSupported(WebViewFeature.FORCE_DARK_STRATEGY)) {
                @Suppress("DEPRECATION")
                WebSettingsCompat.setForceDarkStrategy(
                    s,
                    WebSettingsCompat.DARK_STRATEGY_PREFER_WEB_THEME_OVER_USER_AGENT_DARKENING
                )
            }
        }
        wv.setLayerType(View.LAYER_TYPE_NONE, null)
        wv.setBackgroundColor(getThemeBgColor(pageDark))
        wv.scrollBarStyle = View.SCROLLBARS_INSIDE_OVERLAY
        wv.overScrollMode = View.OVER_SCROLL_IF_CONTENT_SCROLLS
        if (resetScale) wv.setInitialScale(0)
    }

    private fun getAppTheme(): String = browserDataStore.getAppTheme()

    private fun getThemeBgColor(mode: String?): Int = when (mode) {
        "amoled" -> Color.BLACK
        "dark" -> Color.parseColor("#12141A")
        else -> Color.WHITE
    }

    private fun applyAppWindowTheme() {
        val theme = getAppTheme()
        val activePageDark = activeTabId?.let { tabs[it] }?.let { getTabDarkMode(it) } ?: theme
        val wantNight = theme != "off" || activePageDark != "off"
        val statusBg = when (theme) {
            "amoled" -> Color.BLACK
            "dark" -> Color.parseColor("#181A21")
            else -> Color.parseColor("#EBEDF0")
        }
        val navBg = when (theme) {
            "amoled" -> Color.BLACK
            "dark" -> Color.parseColor("#181A21")
            else -> Color.parseColor("#F5F6F8")
        }
        val canvasBg = getThemeBgColor(theme)
        val lightIcons = theme == "off"

        val targetNightMode = if (wantNight) AppCompatDelegate.MODE_NIGHT_YES else AppCompatDelegate.MODE_NIGHT_NO
        try {
            if (AppCompatDelegate.getDefaultNightMode() != targetNightMode) {
                AppCompatDelegate.setDefaultNightMode(targetNightMode)
            }
            if (delegate.localNightMode != targetNightMode) {
                delegate.localNightMode = targetNightMode
            }
        } catch (_: Exception) {
        }

        uiHandler.post {
            @Suppress("DEPRECATION")
            window.statusBarColor = statusBg
            @Suppress("DEPRECATION")
            window.navigationBarColor = navBg

            if (Build.VERSION.SDK_INT >= 30) {
                window.insetsController?.let { ctrl ->
                    val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
                    val flags = if (lightIcons) mask else 0
                    ctrl.setSystemBarsAppearance(flags, mask)
                }
            } else {
                @Suppress("DEPRECATION")
                var vis = window.decorView.systemUiVisibility
                @Suppress("DEPRECATION")
                vis = if (lightIcons) {
                    vis or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                } else {
                    vis and (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR).inv()
                }
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = vis
            }

            if (::rootContainer.isInitialized) rootContainer.setBackgroundColor(canvasBg)
            if (::pageContainer.isInitialized) pageContainer.setBackgroundColor(canvasBg)
            if (::shellWebView.isInitialized) shellWebView.setBackgroundColor(navBg)

            for (t in tabs.values) {
                t.webView?.setBackgroundColor(getThemeBgColor(getTabDarkMode(t)))
            }
        }
    }

    private fun getTabSiteDarkOverride(tab: TabState?): String {
        if (tab == null) return "auto"
        if (tab.isPrivate) return tab.privateDarkMode?.takeIf { it in listOf("off", "dark", "amoled") } ?: "auto"
        return browserDataStore.getShieldsForOrigin(tab.url).optString("siteDarkMode", "auto")
    }

    private fun getTabDarkMode(tab: TabState?): String {
        val darkenEnabled = browserDataStore.getDefaultShields().optBoolean("darkenPages", true)
        val defaultPageDark = if (darkenEnabled) getAppTheme() else "off"
        if (tab == null) return defaultPageDark
        if (tab.isPrivate) return tab.privateDarkMode?.takeIf { it in listOf("off", "dark", "amoled") } ?: defaultPageDark
        return browserDataStore.getShieldsForOrigin(tab.url).optString("darkMode", defaultPageDark)
    }

    private fun appendThemeQueryIfStartUrl(rawUrl: String): String {
        if (!isStartPageUrl(rawUrl)) return rawUrl
        val t = getAppTheme()
        return if (t == "dark" || t == "amoled") "$START_PAGE_URL?theme=$t" else START_PAGE_URL
    }

    private fun syncHiddenElements(tab: TabState) {
        val wv = tab.webView ?: return
        val arr = JSONArray().apply { tab.hiddenSelectors.forEach { put(it) } }
        val js = """
          (() => {
            if (!globalThis.__AutoDomOverlay) { $overlaySource }
            return globalThis.__AutoDomOverlay.applyHiddenSelectors($arr, document, false);
          })();
        """.trimIndent()
        uiHandler.post { wv.evaluateJavascript(js, null) }
    }

    private fun syncChromePillForTab(tab: TabState) {
        val wv = tab.webView ?: return
        val hudToken = tab.hudToken ?: UUID.randomUUID().toString().also { tab.hudToken = it }
        val showAutoHidden = !immersiveMode && chromeAutoHidden && !drawerOpen && !overlayOpen
        val js = """
          (() => {
            ${buildPageShimJs()}
            if (!globalThis.__AutoDomOverlay) { $overlaySource }
            globalThis.__autodomHudCallback = (action, payload) => {
              return window.__autodomNativeBridge.hudAction(${JSONObject.quote(hudToken)}, action, payload);
            };
            if (globalThis.__AutoDomOverlay.attachScrollChromeWatcher) {
              globalThis.__AutoDomOverlay.attachScrollChromeWatcher(document);
            }
            if (globalThis.__AutoDomOverlay.renderChromeControlPill) {
              globalThis.__AutoDomOverlay.renderChromeControlPill(
                { immersive: $immersiveMode, autoHidden: $showAutoHidden },
                document
              );
            }
          })();
        """.trimIndent()
        uiHandler.post { wv.evaluateJavascript(js, null) }
    }

    private fun applyViewportMode(tab: TabState) {
        val wv = tab.webView ?: return
        val darkMode = getTabDarkMode(tab)
        uiHandler.post { wv.setBackgroundColor(getThemeBgColor(darkMode)) }
        if (isStartPageUrl(tab.url)) {
            val startJs = "if (typeof window.__autodomSetStartTheme === 'function') window.__autodomSetStartTheme(${JSONObject.quote(darkMode)});"
            uiHandler.post { wv.evaluateJavascript(startJs, null) }
            return
        }
        val forceFit = tab.forceFitMobile
        val js = if (tab.desktopMode) {
            """
            (() => {
              if (!globalThis.__AutoDomViewportFit) { $viewportFitSource }
              return globalThis.__AutoDomViewportFit.applyDesktopViewport(document, 1280);
            })();
            """.trimIndent()
        } else {
            """
            (() => {
              if (!globalThis.__AutoDomViewportFit) { $viewportFitSource }
              return globalThis.__AutoDomViewportFit.applyFitMobile(document, { force: $forceFit });
            })();
            """.trimIndent()
        }
        uiHandler.post { wv.evaluateJavascript(js, null) }
    }

    private fun readAsset(path: String): String =
        assets.open(path).bufferedReader(Charsets.UTF_8).use { it.readText() }

    private fun isStartPageUrl(raw: String?): Boolean {
        val u = (raw ?: "").trim()
        return u.isEmpty() || u == "autodom://home" || u == "autodom://start" || u.startsWith(START_PAGE_URL)
    }

    private fun persistSessionState() {
        if (!::sessionStore.isInitialized) return
        val arr = JSONArray()
        for (id in tabOrder) {
            val t = tabs[id] ?: continue
            if (t.isPrivate) continue
            val sx = maxOf(t.lastScrollX, t.webView?.scrollX ?: 0)
            val sy = maxOf(t.lastScrollY, t.webView?.scrollY ?: 0)
            arr.put(
                JSONObject()
                    .put("id", t.id)
                    .put("url", t.url)
                    .put("title", t.title)
                    .put("desktopMode", t.desktopMode)
                    .put("scrollX", maxOf(0, sx))
                    .put("scrollY", maxOf(0, sy))
                    .put("activeJobId", t.activeJobId ?: "")
            )
        }
        val activePublicId = activeTabId?.let { tabs[it] }?.takeIf { !it.isPrivate }?.id
            ?: (0 until arr.length()).lastOrNull()?.let { arr.optJSONObject(it)?.optString("id") }
        val closedArr = JSONArray().apply { closedTabs.forEach { put(it) } }
        sessionStore.save(arr, activePublicId, closedArr)
    }

    private fun syncStartPageLinks(tab: TabState) {
        if (!isStartPageUrl(tab.url)) return
        val wv = tab.webView ?: return
        val pinned = browserDataStore.listPinned()
        val bookmarks = browserDataStore.listBookmarks("", "")
        uiHandler.post {
            wv.evaluateJavascript(
                "if (typeof window.__autodomRenderStartLinks === 'function') window.__autodomRenderStartLinks($pinned, $bookmarks);",
                null
            )
        }
    }

    private fun normalizeUrl(rawInput: String?): String {
        val input = (rawInput ?: "").trim()
        return when {
            input.isEmpty() || input == "autodom://home" || input == "autodom://start" -> appendThemeQueryIfStartUrl(START_PAGE_URL)
            isStartPageUrl(input) -> appendThemeQueryIfStartUrl(input)
            Regex("^(https?|file)://", RegexOption.IGNORE_CASE).containsMatchIn(input) -> input
            Regex("^(localhost|127\\.0\\.0\\.1)(:\\d+)?(/.*)?$", RegexOption.IGNORE_CASE).matches(input) -> "http://$input"
            Regex("^[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}(/.*)?$").matches(input) -> "https://$input"
            else -> "https://duckduckgo.com/?q=${URLEncoder.encode(input, "UTF-8")}"
        }
    }

    private fun setFullscreenSystemUi(fullscreen: Boolean) {
        if (Build.VERSION.SDK_INT >= 30) {
            window.insetsController?.let { ctrl ->
                if (fullscreen) {
                    ctrl.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                    ctrl.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                } else {
                    ctrl.show(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
                }
            }
        } else {
            @Suppress("DEPRECATION")
            if (fullscreen) {
                window.decorView.systemUiVisibility = (
                    View.SYSTEM_UI_FLAG_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    )
            } else {
                window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_VISIBLE
            }
        }
        if (!fullscreen) applyAppWindowTheme()
    }

    private fun enterVideoFullscreen(view: View?, callback: WebChromeClient.CustomViewCallback?) {
        if (view == null) {
            try { callback?.onCustomViewHidden() } catch (_: Exception) {}
            return
        }
        if (customFullscreenView != null && customFullscreenView !== view) {
            customFullscreenView?.let { old -> (old.parent as? ViewGroup)?.removeView(old) }
            try { customViewCallback?.onCustomViewHidden() } catch (_: Exception) {}
        }
        preFullscreenOrientation = requestedOrientation
        customFullscreenView = view
        customViewCallback = callback
        (view.parent as? ViewGroup)?.removeView(view)
        view.setLayerType(View.LAYER_TYPE_NONE, null)
        view.setBackgroundColor(Color.BLACK)
        view.visibility = View.VISIBLE
        view.isClickable = true
        view.isFocusable = true

        val decor = window.decorView as? FrameLayout
        if (decor != null) {
            decor.addView(
                view,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            )
        } else {
            rootContainer.addView(
                view,
                FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            )
        }
        shellWebView.visibility = View.INVISIBLE
        pageContainer.visibility = View.VISIBLE
        activeTabId?.let { tabs[it]?.webView }?.visibility = View.VISIBLE
        window.addFlags(WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        view.bringToFront()
        view.requestLayout()
        view.requestFocus()
        updateLayoutBounds()
        setFullscreenSystemUi(true)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR
    }

    private fun exitVideoFullscreen() {
        val view = customFullscreenView
        val cb = customViewCallback
        customFullscreenView = null
        customViewCallback = null
        if (view != null) {
            (view.parent as? ViewGroup)?.removeView(view)
        }
        shellWebView.visibility = View.VISIBLE
        pageContainer.visibility = View.VISIBLE
        activeTabId?.let { tabs[it]?.webView }?.visibility = View.VISIBLE
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        requestedOrientation = preFullscreenOrientation
        setFullscreenSystemUi(false)
        try { cb?.onCustomViewHidden() } catch (_: Exception) {}
        updateLayoutBounds()
        activeTabId?.let { tabs[it] }?.let { active ->
            applyViewportMode(active)
            syncChromePillForTab(active)
        }
    }

    private fun recordBlockedTracker(tab: TabState, requestUrl: String): Boolean {
        val key = AndroidBrowserDataStore.normalizeBlockedRequestKey(requestUrl)
        if (key.isBlank()) return false
        synchronized(tab.blockedTrackerKeys) {
            if (tab.blockedTrackerKeys.contains(key)) return false
            if (tab.blockedTrackerKeys.size >= 500) {
                tab.blockedTrackerKeys.clear()
            }
            tab.blockedTrackerKeys.add(key)
            tab.blockedCount = tab.blockedTrackerKeys.size
        }
        return true
    }

    private fun buildPlayStoreUrl(rawId: String?): String? {
        val clean = (rawId ?: "").trim()
        if (!Regex("^[a-zA-Z0-9_]+(\\.[a-zA-Z0-9_]+)+$").matches(clean)) return null
        return "https://play.google.com/store/apps/details?id=${Uri.encode(clean)}"
    }

    private fun buildIntentFallbackUrl(rawUrl: String, parsedIntent: Intent?): String? {
        val fromExtra = parsedIntent?.getStringExtra("browser_fallback_url")?.trim()
        if (!fromExtra.isNullOrBlank() && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(fromExtra)) {
            return fromExtra
        }
        val markerIdx = rawUrl.indexOf("#Intent;", ignoreCase = true)
        val body = if (markerIdx >= 0) rawUrl.substring(0, markerIdx) else rawUrl
        val meta = if (markerIdx >= 0) rawUrl.substring(markerIdx + 8) else ""
        val bodyAfterScheme = body.replaceFirst(Regex("^intent://", RegexOption.IGNORE_CASE), "")

        var declaredScheme = ""
        var pkgParam = ""
        for (part in meta.split(';')) {
            when {
                part == "end" -> break
                part.startsWith("S.browser_fallback_url=") -> {
                    val decoded = Uri.decode(part.substringAfter("S.browser_fallback_url=")).trim()
                    if (Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(decoded)) {
                        return decoded
                    }
                }
                part.startsWith("scheme=") -> declaredScheme = part.substringAfter("scheme=").trim().lowercase()
                part.startsWith("package=") -> pkgParam = part.substringAfter("package=").trim()
            }
        }
        if ((declaredScheme == "http" || declaredScheme == "https") && bodyAfterScheme.isNotBlank()) {
            return "$declaredScheme://$bodyAfterScheme"
        }
        val idMatch = Regex("(?:^|[?&#])id=([^&#;]+)").find(rawUrl)?.groupValues?.getOrNull(1)?.let { Uri.decode(it) }
        val playId = idMatch ?: pkgParam.ifBlank { parsedIntent?.`package` ?: "" }
        buildPlayStoreUrl(playId)?.let { return it }
        return null
    }

    private fun handleCustomUrlNavigation(tab: TabState, rawUrl: String?, view: WebView?): Boolean {
        val raw = (rawUrl ?: "").trim()
        if (raw.isBlank()) return false
        // Do not misclassify host:port inputs (e.g. localhost:3000 or example.com:8443/path) as custom schemes.
        if (Regex("^(localhost|\\d+\\.\\d+\\.\\d+\\.\\d+|[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}):\\d+(/.*)?$", RegexOption.IGNORE_CASE).matches(raw)) {
            return false
        }
        val schemeMatch = Regex("^([a-zA-Z][a-zA-Z0-9+.-]*):").find(raw) ?: return false
        val scheme = schemeMatch.groupValues[1].lowercase()
        if (scheme in setOf("http", "https", "about", "file", "data", "blob", "javascript", "autodom")) {
            return false
        }

        val targetWebView = view ?: tab.webView
        if (scheme == "intent") {
            val parsedIntent = try {
                Intent.parseUri(raw, Intent.URI_INTENT_SCHEME).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                    component = null
                    selector = null
                }
            } catch (_: Exception) {
                null
            }
            val fallbackUrl = buildIntentFallbackUrl(raw, parsedIntent)
            val intentScheme = parsedIntent?.scheme?.lowercase() ?: ""
            val hasExternalTarget = parsedIntent != null && (
                (intentScheme.isNotBlank() && intentScheme !in setOf("http", "https", "intent")) ||
                    !parsedIntent.`package`.isNullOrBlank()
                )
            if (hasExternalTarget && parsedIntent != null) {
                try {
                    startActivity(parsedIntent)
                    return true
                } catch (_: Exception) {
                    // Fall through to extracted web/Play Store fallback URL.
                }
            }
            if (!fallbackUrl.isNullOrBlank() && targetWebView != null) {
                uiHandler.post { targetWebView.loadUrl(fallbackUrl) }
                return true
            }
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "No app available for this link"))
            return true
        }

        if (scheme == "market") {
            try {
                val marketIntent = Intent(Intent.ACTION_VIEW, Uri.parse(raw)).apply {
                    addCategory(Intent.CATEGORY_BROWSABLE)
                }
                startActivity(marketIntent)
                return true
            } catch (_: Exception) {
                val idMatch = Regex("(?:^|[?&])id=([^&#]+)").find(raw)?.groupValues?.getOrNull(1)?.let { Uri.decode(it) }
                val qMatch = Regex("(?:^|[?&])q=([^&#]+)").find(raw)?.groupValues?.getOrNull(1)
                val fallback = buildPlayStoreUrl(idMatch)
                    ?: qMatch?.let { "https://play.google.com/store/search?q=$it" }
                if (!fallback.isNullOrBlank() && targetWebView != null) {
                    uiHandler.post { targetWebView.loadUrl(fallback) }
                    return true
                }
                sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "No Play Store app installed"))
                return true
            }
        }

        try {
            val extIntent = Intent(Intent.ACTION_VIEW, Uri.parse(raw)).apply {
                addCategory(Intent.CATEGORY_BROWSABLE)
            }
            startActivity(extIntent)
        } catch (_: ActivityNotFoundException) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "No app available to open $scheme: link"))
        } catch (_: Exception) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "Unable to open $scheme: link"))
        }
        return true
    }

    private fun updateLayoutBounds(animateChrome: Boolean = false) {
        if (customFullscreenView != null) {
            chromeAnimator?.cancel()
            chromeAnimator = null
            pageContainer.visibility = View.VISIBLE
            pageContainer.layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ).apply {
                topMargin = 0
                bottomMargin = 0
            }
            for (tab in tabs.values) {
                tab.webView?.visibility = if (tab.id == activeTabId) View.VISIBLE else View.GONE
            }
            customFullscreenView?.bringToFront()
            return
        }
        val density = resources.displayMetrics.density
        val hideChrome = (immersiveMode || chromeAutoHidden) && !drawerOpen && !overlayOpen
        val topPx = if (hideChrome) 0 else Math.round(chromeHeightDp * density)
        val bottomPx = if (hideChrome) 0 else Math.round(bottomInsetDp * density)
        val rootH = rootContainer.height
        val hidePage = overlayOpen ||
            (drawerOpen && drawerSnap == "full") ||
            (rootH > 0 && (rootH - topPx - bottomPx) < Math.round(48 * density))

        chromeAnimator?.cancel()
        chromeAnimator = null

        val currentLp = pageContainer.layoutParams as? FrameLayout.LayoutParams
        val startTop = currentLp?.topMargin ?: topPx
        val startBottom = currentLp?.bottomMargin ?: bottomPx

        pageContainer.visibility = if (hidePage) View.GONE else View.VISIBLE
        for (tab in tabs.values) {
            tab.webView?.visibility = if (tab.id == activeTabId) View.VISIBLE else View.GONE
        }

        if (animateChrome && !hidePage && rootH > 0 && (startTop != topPx || startBottom != bottomPx)) {
            chromeAnimator = ValueAnimator.ofFloat(0f, 1f).apply {
                duration = 160L
                interpolator = DecelerateInterpolator()
                addUpdateListener { anim ->
                    val frac = anim.animatedValue as Float
                    val lp = FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    ).apply {
                        topMargin = Math.round(startTop + (topPx - startTop) * frac)
                        bottomMargin = Math.round(startBottom + (bottomPx - startBottom) * frac)
                    }
                    pageContainer.layoutParams = lp
                }
                start()
            }
        } else {
            val lp = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            ).apply {
                topMargin = topPx
                bottomMargin = bottomPx
            }
            pageContainer.layoutParams = lp
        }
    }

    private fun createAndAttachTabWebView(tab: TabState): WebView {
        val id = tab.id
        val isPrivate = tab.isPrivate
        val wv = WebView(this).apply {
            CookieManager.getInstance().setAcceptCookie(!isPrivate)
            addJavascriptInterface(PageHostBridge(id), "__autodomPageBridge")
            setFindListener { activeMatchOrdinal, numberOfMatches, _ ->
                val ordinal = if (numberOfMatches > 0) activeMatchOrdinal + 1 else 0
                sendToShell(
                    "browser:find-result",
                    JSONObject().put("activeMatchOrdinal", ordinal).put("matches", numberOfMatches)
                )
            }
            setDownloadListener { url, userAgent, contentDisposition, mimetype, contentLength ->
                try {
                    val curTab = tabs[id]
                    val filename = URLUtil.guessFileName(url, contentDisposition, mimetype)
                    val cookieStr = if (curTab?.isPrivate != true && !AndroidBrowserDataStore.isClientGeneratedUrl(url)) {
                        try { CookieManager.getInstance().getCookie(url) ?: "" } catch (_: Exception) { "" }
                    } else ""
                    if (curTab != null) {
                        val existing = getTabPageFiles(curTab).let { arr ->
                            val targetKey = AndroidBrowserDataStore.canonicalizeUrl(url)
                            (0 until arr.length()).mapNotNull { arr.optJSONObject(it) }
                                .firstOrNull { AndroidBrowserDataStore.canonicalizeUrl(it.optString("url")) == targetKey }
                        }
                        val ext = filename.substringAfterLast('.', "").lowercase().ifBlank { "bin" }
                        val detected = JSONObject()
                            .put("url", url)
                            .put("filename", filename)
                            .put("ext", ext)
                            .put("kind", when (ext) {
                                "png", "jpg", "jpeg" -> "image"
                                "mp4" -> "video"
                                "xlsx", "xls", "csv" -> "spreadsheet"
                                "zip" -> "archive"
                                else -> "document"
                            })
                            .put("mimeType", mimetype ?: "")
                            .put("sizeBytes", maxOf(contentLength, existing?.optLong("sizeBytes", 0L) ?: 0L))
                            .put("cookies", cookieStr)
                            .put("referer", curTab.url)
                            .put("userAgent", userAgent ?: if (curTab.desktopMode) desktopUa else mobileUa)
                            .put("dataUrl", existing?.optString("dataUrl") ?: if (url.startsWith("data:", ignoreCase = true)) url else "")
                            .put("source", existing?.optString("source")?.ifBlank { "network" } ?: "network")
                        upsertTabPageFile(curTab, detected, emitIfNew = true)
                        downloadEngine.enqueue(
                            url = url,
                            filename = filename,
                            mimeType = mimetype ?: "",
                            referer = curTab.url,
                            userAgent = userAgent ?: if (curTab.desktopMode) desktopUa else mobileUa,
                            isPrivate = curTab.isPrivate,
                            cookieOverride = cookieStr,
                            sizeBytes = maxOf(0L, contentLength),
                            dataUrl = detected.optString("dataUrl")
                        )
                    } else {
                        downloadEngine.enqueue(
                            url = url,
                            filename = filename,
                            mimeType = mimetype ?: "",
                            referer = "",
                            userAgent = userAgent ?: "",
                            isPrivate = false,
                            cookieOverride = cookieStr,
                            sizeBytes = maxOf(0L, contentLength)
                        )
                    }
                } catch (e: Exception) {
                    sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", e.message ?: "Download could not start"))
                }
            }
        }

        tab.webView = wv
        tab.isSleeping = false
        tab.isLoading = true
        applyPageWebSettings(tab, resetScale = true)

        wv.webChromeClient = object : WebChromeClient() {
            override fun onReceivedTitle(view: WebView?, title: String?) {
                if (!title.isNullOrBlank()) {
                    tab.title = title
                    if (!tab.isPrivate) persistSessionState()
                    emitStateUpdate()
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: android.os.Message?
            ): Boolean {
                val shields = browserDataStore.getShieldsForOrigin(tab.url)
                if (shields.optBoolean("shieldsEnabled", true) && shields.optBoolean("blockPopups", true) && !isUserGesture) {
                    tab.blockedPopupsCount += 1
                    emitStateUpdate()
                    sendToShell("autodom:toast", JSONObject().put("message", "Shields blocked a pop-up"))
                    return false
                }
                return super.onCreateWindow(view, isDialog, isUserGesture, resultMsg)
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                enterVideoFullscreen(view, callback)
            }

            override fun onHideCustomView() {
                exitVideoFullscreen()
            }
        }

        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val targetUrl = request?.url?.toString() ?: return false
                return handleCustomUrlNavigation(tab, targetUrl, view)
            }

            override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
                val reqUrl = request?.url?.toString() ?: return null
                val shields = browserDataStore.getShieldsForOrigin(tab.url)
                if (AndroidBrowserDataStore.shouldBlockRequest(reqUrl, tab.url, shields)) {
                    if (recordBlockedTracker(tab, reqUrl)) {
                        uiHandler.post { if (tab.id == activeTabId) emitStateUpdate() }
                    }
                    return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
                }
                AndroidBrowserDataStore.detectDownloadableFromUrl(reqUrl)?.let { detected ->
                    val inserted = upsertTabPageFile(tab, detected, emitIfNew = false)
                    if (inserted && tab.id == activeTabId) {
                        uiHandler.post { emitStateUpdate() }
                    }
                }
                return null
            }

            override fun onPageStarted(view: WebView?, url: String?, favicon: android.graphics.Bitmap?) {
                if (tab.id == activeTabId && customFullscreenView != null) {
                    uiHandler.post { exitVideoFullscreen() }
                }
                tab.isLoading = true
                if (url != null) {
                    val prevHost = try { Uri.parse(tab.url).host?.lowercase() ?: "" } catch (_: Exception) { "" }
                    val nextHost = try { Uri.parse(url).host?.lowercase() ?: "" } catch (_: Exception) { "" }
                    if (prevHost.isNotEmpty() && nextHost.isNotEmpty() && prevHost != nextHost) {
                        tab.forceFitMobile = false
                    }
                    tab.url = url
                }
                tab.navigatedDuringRun = true
                tab.xrayVisible = false
                tab.lastInspection = null
                tab.blockedTrackerKeys.clear()
                tab.blockedCount = 0
                tab.blockedPopupsCount = 0
                tab.hasInjectedBottomUi = false
                tab.lastScrollX = 0
                tab.lastScrollY = 0
                clearTabPageFiles(tab.id)
                tab.resumeRunnable?.let { uiHandler.removeCallbacks(it) }
                tab.resumeRunnable = null
                emitStateUpdate()
            }

            override fun onPageCommitVisible(view: WebView?, url: String?) {
                super.onPageCommitVisible(view, url)
                applyViewportMode(tab)
                syncHiddenElements(tab)
                installPageFileHooksForTab(tab)
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                tab.isLoading = false
                if (url != null) tab.url = url
                tab.title = view?.title?.takeIf { it.isNotBlank() }
                    ?: if (isStartPageUrl(tab.url)) "Start Page" else tab.url
                if (tab.executingJob) tab.reloadedDuringRun = true
                browserDataStore.recordVisit(tab.url, tab.title, tab.isPrivate)
                syncStartPageLinks(tab)
                if (tab.id == activeTabId) applyAppWindowTheme()
                applyPageWebSettings(tab)
                applyViewportMode(tab)
                syncHiddenElements(tab)
                installPageFileHooksForTab(tab)
                syncShieldsCosmetic(tab)
                scanTabPageFiles(tab.id) { emitStateUpdate() }
                syncChromePillForTab(tab)

                val rx = tab.pendingRestoreScrollX
                val ry = tab.pendingRestoreScrollY
                if (rx > 0 || ry > 0) {
                    tab.pendingRestoreScrollX = 0
                    tab.pendingRestoreScrollY = 0
                    uiHandler.postDelayed({
                        view?.scrollTo(rx, ry)
                        view?.evaluateJavascript("window.scrollTo($rx, $ry);", null)
                    }, 80L)
                }

                if (!tab.isPrivate) persistSessionState()
                emitStateUpdate()

                setupAutofillForTab(tab)

                val matchingJob = jobStore.findActiveJobForTabAndUrl(tab.id, tab.url)
                if (matchingJob != null && matchingJob.optBoolean("active") && matchingJob.optBoolean("persistent")) {
                    val jobId = matchingJob.getString("id")
                    val doneCount = matchingJob.optJSONArray("completedKeys")?.length() ?: 0
                    val status = matchingJob.optString("status")
                    tab.activeJobId = jobId
                    if (status == "paused" || status == "submit_guard") {
                        if (status == "submit_guard") {
                            jobStore.setStatus(jobId, "paused", active = true, currentStep = "Paused at checkpoint ($doneCount done)")
                        }
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        emitStateUpdate()
                        jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }
                    } else {
                        jobStore.setStatus(
                            jobId,
                            "resuming",
                            active = true,
                            currentStep = "Reload detected — resuming ($doneCount done)…",
                            incrementRunCount = true,
                            logMessage = "Reload detected on ${tab.url}; resuming…"
                        )
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        emitStateUpdate()
                        jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }

                        if (tab.executingJob) {
                            tab.pendingResumeJobId = jobId
                        } else {
                            scheduleJobResume(tab, jobId, 320L)
                        }
                    }
                }
            }
        }

        pageContainer.addView(
            wv,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        )
        return wv
    }

    private fun createTab(
        initialUrl: String,
        makeActive: Boolean = true,
        isPrivate: Boolean = false,
        desktopModeOverride: Boolean? = null,
        tabIdOverride: String? = null,
        titleOverride: String? = null,
        scrollX: Int = 0,
        scrollY: Int = 0,
        activeJobId: String? = null,
        skipSessionSave: Boolean = false
    ): TabState {
        val id = tabIdOverride?.takeIf { it.isNotBlank() } ?: UUID.randomUUID().toString()
        val targetUrl = normalizeUrl(initialUrl)

        val tab = TabState(
            id = id,
            webView = null,
            url = targetUrl,
            title = titleOverride?.takeIf { it.isNotBlank() } ?: if (isStartPageUrl(targetUrl)) "Start Page" else "Loading…",
            desktopMode = desktopModeOverride ?: false,
            isPrivate = isPrivate,
            lastScrollX = maxOf(0, scrollX),
            lastScrollY = maxOf(0, scrollY),
            pendingRestoreScrollX = maxOf(0, scrollX),
            pendingRestoreScrollY = maxOf(0, scrollY),
            activeJobId = activeJobId
        )
        tabs[id] = tab
        tabOrder.add(id)

        val wv = createAndAttachTabWebView(tab)

        if (makeActive) {
            activeTabId = id
        }
        updateLayoutBounds()
        wv.loadUrl(targetUrl)
        if (!skipSessionSave && !tab.isPrivate) persistSessionState()
        emitStateUpdate()
        return tab
    }

    private fun canSleepTab(tab: TabState?): Boolean {
        if (tab == null || tab.id == activeTabId || tab.isSleeping || tab.isLoading) return false
        if (tab.executingJob || tab.resumeRunnable != null) return false
        tab.activeJobId?.let { jobId ->
            val job = jobStore.getJob(jobId)
            val st = job?.optString("status") ?: ""
            if (st in listOf("running", "waiting_reload", "resuming", "submit_guard")) return false
        }
        return true
    }

    private fun sleepTab(tabId: String): Boolean {
        val tab = tabs[tabId] ?: return false
        if (!canSleepTab(tab)) return false
        tab.pendingRestoreScrollX = maxOf(tab.lastScrollX, tab.webView?.scrollX ?: 0)
        tab.pendingRestoreScrollY = maxOf(tab.lastScrollY, tab.webView?.scrollY ?: 0)
        tab.isSleeping = true
        tab.isLoading = false
        tab.xrayVisible = false
        tab.webView?.let { wv ->
            pageContainer.removeView(wv)
            wv.stopLoading()
            wv.destroy()
        }
        tab.webView = null
        if (!tab.isPrivate) persistSessionState()
        emitStateUpdate()
        return true
    }

    private fun wakeTab(tab: TabState): WebView {
        val existing = tab.webView
        if (!tab.isSleeping && existing != null) return existing
        tab.pendingRestoreScrollX = maxOf(0, tab.lastScrollX)
        tab.pendingRestoreScrollY = maxOf(0, tab.lastScrollY)
        val wv = createAndAttachTabWebView(tab)
        updateLayoutBounds()
        wv.loadUrl(appendThemeQueryIfStartUrl(tab.url.ifBlank { START_PAGE_URL }))
        emitStateUpdate()
        return wv
    }

    private fun sleepIdleTabs(minIdleMs: Long = 0L): Int {
        val now = System.currentTimeMillis()
        var sleptCount = 0
        for (id in tabOrder.toList()) {
            val tab = tabs[id] ?: continue
            if (!canSleepTab(tab)) continue
            if (minIdleMs > 0 && (now - tab.lastActiveAt) < minIdleMs) continue
            if (sleepTab(id)) sleptCount += 1
        }
        return sleptCount
    }

    private fun closeTab(tabId: String) {
        val tab = tabs[tabId] ?: return
        if (tabId == activeTabId && customFullscreenView != null) {
            exitVideoFullscreen()
        }
        if (!tab.isPrivate && !isStartPageUrl(tab.url) && Regex("^https?://", RegexOption.IGNORE_CASE).containsMatchIn(tab.url.trim())) {
            closedTabs.add(
                0,
                JSONObject()
                    .put("url", tab.url)
                    .put("title", tab.title)
                    .put("desktopMode", tab.desktopMode)
            )
            while (closedTabs.size > 15) closedTabs.removeAt(closedTabs.lastIndex)
        }
        emergencyStop(tabId, notifyIfIdle = false)
        tab.webView?.let { wv ->
            pageContainer.removeView(wv)
            wv.destroy()
        }
        tab.webView = null
        tabs.remove(tabId)
        clearTabPageFiles(tabId)
        tabOrder.remove(tabId)

        if (tabOrder.isEmpty()) {
            createTab(START_PAGE_URL, true)
        } else if (activeTabId == tabId) {
            activeTabId = tabOrder.last()
            val nextActive = tabs[activeTabId]
            if (nextActive != null) {
                nextActive.lastActiveAt = System.currentTimeMillis()
                if (nextActive.isSleeping || nextActive.webView == null) {
                    wakeTab(nextActive)
                } else {
                    updateLayoutBounds()
                    syncChromePillForTab(nextActive)
                }
            }
        }
        persistSessionState()
        emitStateUpdate()
    }

    private fun switchTab(tabId: String, skipSessionSave: Boolean = false) {
        val tab = tabs[tabId] ?: return
        if (customFullscreenView != null) {
            exitVideoFullscreen()
        }
        activeTabId = tabId
        tab.lastActiveAt = System.currentTimeMillis()
        chromeAutoHidden = false
        applyAppWindowTheme()
        if (tab.isSleeping || tab.webView == null) {
            wakeTab(tab)
        } else {
            applyPageWebSettings(tab)
            updateLayoutBounds()
            syncChromePillForTab(tab)
        }
        if (!skipSessionSave) persistSessionState()
        emitStateUpdate()
    }

    private fun buildPageShimJs(): String = """
      if (!window.__autodomNativeBridge) {
        let _rpcSeq = 1;
        window.__autodomRpcPending = {};
        window.__autodomOnPageRpc = (id, err, res) => {
          const entry = window.__autodomRpcPending[id];
          if (!entry) return;
          delete window.__autodomRpcPending[id];
          if (err) entry.reject(new Error(err));
          else entry.resolve(res);
        };
        window.__autodomNativeBridge = {
          rpc: (token, action, payload) => new Promise((resolve, reject) => {
            const id = _rpcSeq++;
            window.__autodomRpcPending[id] = { resolve, reject };
            window.__autodomPageBridge.rpc(id, token, action, JSON.stringify(payload || {}));
          }),
          hudAction: (token, action, payload) => {
            window.__autodomPageBridge.hudAction(token, action, JSON.stringify(payload || {}));
            return Promise.resolve(true);
          },
          loginCapture: (token, payload) => {
            window.__autodomPageBridge.loginCapture(token, JSON.stringify(payload || {}));
            return Promise.resolve(true);
          },
          pageFileDetected: (token, payload) => {
            window.__autodomPageBridge.reportPageFile(token, JSON.stringify(payload || {}));
            return Promise.resolve(true);
          }
        };
      }
    """.trimIndent()

    private fun evalAsyncInWebView(webView: WebView, asyncBodyJs: String, onResult: (Boolean, String, String) -> Unit) {
        val id = evalSeq.getAndIncrement()
        evalCallbacks[id] = onResult
        val wrapper = """
          (async () => {
            ${buildPageShimJs()}
            try {
              const __res = await (async () => { $asyncBodyJs })();
              window.__autodomPageBridge.evalComplete($id, true, JSON.stringify(__res === undefined ? null : __res), "");
            } catch (err) {
              window.__autodomPageBridge.evalComplete($id, false, "null", err && err.message ? err.message : String(err));
            }
          })();
        """.trimIndent()
        uiHandler.post {
            webView.evaluateJavascript(wrapper, null)
        }
    }

    private fun setupAutofillForTab(tab: TabState) {
        val wv = tab.webView ?: return
        val loginToken = UUID.randomUUID().toString()
        tab.loginToken = loginToken
        val hudToken = tab.hudToken ?: UUID.randomUUID().toString().also { tab.hudToken = it }

        val siteCreds = vaultStore.listCredentials(tab.url)
        val settings = vaultStore.getSettings()
        val safeCreds = JSONArray()
        for (i in 0 until siteCreds.length()) {
            val c = siteCreds.getJSONObject(i)
            safeCreds.put(
                JSONObject()
                    .put("id", c.optString("id"))
                    .put("origin", c.optString("origin"))
                    .put("label", c.optString("label"))
                    .put("username", c.optString("username"))
            )
        }

        val detectJs = """
          if (!globalThis.__AutoDomAutofill) { $autofillSource }
          if (!globalThis.__AutoDomOverlay) { $overlaySource }
          globalThis.__autodomHudCallback = (action, payload) => {
            return window.__autodomNativeBridge.hudAction(${JSONObject.quote(hudToken)}, action, payload);
          };
          if (${!tab.isPrivate}) {
            globalThis.__AutoDomAutofill.attachLoginCapture(document, (captured) => {
              window.__autodomNativeBridge.loginCapture(${JSONObject.quote(loginToken)}, captured);
            });
          }
          return globalThis.__AutoDomAutofill.detectLoginForms(document).length > 0;
        """.trimIndent()

        evalAsyncInWebView(wv, detectJs) { ok, valJson, _ ->
            if (!ok || valJson != "true" || siteCreds.length() == 0) return@evalAsyncInWebView
            if (settings.optBoolean("autoFillSingle", false) && siteCreds.length() == 1) {
                fillTabCredential(tab, siteCreds.getJSONObject(0))
            } else {
                uiHandler.post {
                    tab.webView?.evaluateJavascript(
                        "if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.renderAutofillPrompt($safeCreds, document);",
                        null
                    )
                }
            }
        }
    }

    private fun fillTabCredential(tab: TabState, cred: JSONObject) {
        val wv = tab.webView ?: return
        val js = """
          if (!globalThis.__AutoDomAutofill) { $autofillSource }
          if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearLayer('autofill-layer', document);
          return globalThis.__AutoDomAutofill.autofillCredentials($cred, document);
        """.trimIndent()
        evalAsyncInWebView(wv, js) { _, _, _ -> }
    }

    private fun renderPageHud(tab: TabState, hudState: JSONObject?) {
        if (hudState == null) return
        val wv = tab.webView ?: return
        val token = tab.hudToken ?: UUID.randomUUID().toString().also { tab.hudToken = it }
        val js = """
          ${buildPageShimJs()}
          if (!globalThis.__AutoDomOverlay) { $overlaySource }
          globalThis.__autodomHudCallback = (action, payload) => {
            return window.__autodomNativeBridge.hudAction(${JSONObject.quote(token)}, action, payload);
          };
          globalThis.__AutoDomOverlay.renderHud($hudState, document);
          return true;
        """.trimIndent()
        evalAsyncInWebView(wv, js) { _, _, _ -> }
    }

    private fun clearTabPageFiles(tabId: String?) {
        if (tabId.isNullOrBlank()) return
        pageFilesByTab.remove(tabId)
    }

    private fun upsertTabPageFile(tab: TabState, rawItem: JSONObject, emitIfNew: Boolean = false): Boolean {
        val rawUrl = rawItem.optString("url").trim()
        if (rawUrl.isEmpty()) return false
        val map = pageFilesByTab.getOrPut(tab.id) { LinkedHashMap() }
        val key = rawItem.optString("canonicalKey").ifBlank { AndroidBrowserDataStore.canonicalizeUrl(rawUrl) }
        if (key.isEmpty()) return false

        val ua = rawItem.optString("userAgent").ifBlank { if (tab.desktopMode) desktopUa else mobileUa }
        val referer = rawItem.optString("referer").ifBlank { tab.url }
        val cookieStr = rawItem.optString("cookies").ifBlank {
            if (!tab.isPrivate && !AndroidBrowserDataStore.isClientGeneratedUrl(rawUrl)) {
                try { CookieManager.getInstance().getCookie(rawUrl) ?: "" } catch (_: Exception) { "" }
            } else ""
        }

        val genericRegex = Regex("^portal[-_]file(?:\\.[^.]+)?$", RegexOption.IGNORE_CASE)
        val wasNew: Boolean
        synchronized(map) {
            val prev = map[key]
            wasNew = (prev == null)
            val prevName = prev?.optString("filename").orEmpty()
            val incName = rawItem.optString("filename").trim()
            val resolvedName = if (prevName.isNotBlank() && !genericRegex.matches(prevName) && (incName.isBlank() || genericRegex.matches(incName))) {
                prevName
            } else {
                incName.ifBlank { prevName.ifBlank { "portal-file" } }
            }
            val sizeBytes = maxOf(
                rawItem.optLong("sizeBytes", 0L),
                rawItem.optLong("size", 0L),
                prev?.optLong("sizeBytes", 0L) ?: 0L
            )
            val merged = JSONObject().apply {
                put("tabId", tab.id)
                put("canonicalKey", key)
                put("url", rawUrl)
                put("filename", resolvedName)
                put("ext", rawItem.optString("ext").ifBlank { prev?.optString("ext") ?: "bin" })
                put("kind", rawItem.optString("kind").ifBlank { prev?.optString("kind") ?: "document" })
                put("mimeType", rawItem.optString("mimeType").ifBlank { prev?.optString("mimeType") ?: "" })
                put("sizeBytes", sizeBytes)
                put("size", sizeBytes)
                val resolvedAr: Any = when {
                    rawItem.has("acceptRanges") && !rawItem.isNull("acceptRanges") -> rawItem.optBoolean("acceptRanges")
                    prev != null && prev.has("acceptRanges") && !prev.isNull("acceptRanges") -> prev.optBoolean("acceptRanges")
                    else -> JSONObject.NULL
                }
                put("acceptRanges", resolvedAr)
                put("source", rawItem.optString("source").ifBlank { prev?.optString("source") ?: "page" })
                put("label", if (resolvedName == prevName) (prev?.optString("label")?.ifBlank { resolvedName } ?: resolvedName) else rawItem.optString("label").ifBlank { resolvedName })
                put("cookies", cookieStr.ifBlank { prev?.optString("cookies") ?: "" })
                put("referer", referer)
                put("userAgent", ua)
                put("dataUrl", rawItem.optString("dataUrl").ifBlank { prev?.optString("dataUrl") ?: "" })
                put("thumbnailUrl", rawItem.optString("thumbnailUrl").ifBlank { prev?.optString("thumbnailUrl") ?: "" })
            }
            map[key] = merged
        }
        if (wasNew && emitIfNew && tab.id == activeTabId) {
            uiHandler.post { emitStateUpdate() }
        }
        return wasNew
    }

    private fun getTabPageFiles(tab: TabState?): JSONArray {
        if (tab == null) return JSONArray()
        val map = pageFilesByTab[tab.id] ?: return JSONArray()
        val out = JSONArray()
        synchronized(map) {
            for (item in map.values) {
                out.put(JSONObject(item.toString()))
            }
        }
        return out
    }

    private fun installPageFileHooksForTab(tab: TabState) {
        val wv = tab.webView ?: return
        val token = tab.pageFileToken ?: UUID.randomUUID().toString().also { tab.pageFileToken = it }
        val js = """
          (() => {
            ${buildPageShimJs()}
            if (!globalThis.__AutoDomDownloadUtils) { $downloadUtilsSource }
            if (typeof globalThis.__AutoDomDownloadUtils.installPageFileCaptureHooks === 'function') {
              globalThis.__AutoDomDownloadUtils.installPageFileCaptureHooks(window, (item) => {
                if (window.__autodomNativeBridge && typeof window.__autodomNativeBridge.pageFileDetected === 'function') {
                  window.__autodomNativeBridge.pageFileDetected(${JSONObject.quote(token)}, item);
                }
              });
            }
            return true;
          })();
        """.trimIndent()
        uiHandler.post { wv.evaluateJavascript(js, null) }
    }

    private fun scanTabPageFiles(tabId: String, callback: (JSONArray) -> Unit) {
        val tab = tabs[tabId] ?: return callback(JSONArray())
        val wv = tab.webView ?: return callback(getTabPageFiles(tab))
        installPageFileHooksForTab(tab)
        val js = """
          if (!globalThis.__AutoDomDownloadUtils) { $downloadUtilsSource }
          return globalThis.__AutoDomDownloadUtils.extractPageFilesFromDocument(document, location.href);
        """.trimIndent()
        evalAsyncInWebView(wv, js) { ok, valJson, _ ->
            if (ok) {
                try {
                    val arr = JSONArray(valJson)
                    for (i in 0 until arr.length()) {
                        val item = arr.optJSONObject(i) ?: continue
                        upsertTabPageFile(tab, item, emitIfNew = false)
                    }
                } catch (_: Exception) {
                }
            }
            callback(getTabPageFiles(tab))
        }
    }

    private fun syncShieldsCosmetic(tab: TabState) {
        val wv = tab.webView ?: return
        val shields = browserDataStore.getShieldsForOrigin(tab.url)
        val enableBlock = shields.optBoolean("shieldsEnabled", true) && shields.optBoolean("blockAdsTrackers", true)
        val js = """
          (() => {
            let s = document.getElementById('__autodom-shields-cosmetic');
            if (${if (enableBlock) "true" else "false"}) {
              if (!s) {
                s = document.createElement('style');
                s.id = '__autodom-shields-cosmetic';
                s.textContent = 'ins.adsbygoogle, [id^="google_ads_"], [id^="div-gpt-ad"], [data-ad-slot], [data-ad-client], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"] { display: none !important; }';
                (document.head || document.documentElement).appendChild(s);
              }
            } else if (s) {
              s.remove();
            }
          })();
        """.trimIndent()
        uiHandler.post { wv.evaluateJavascript(js, null) }
    }

    private fun openDownloadFile(id: String) {
        val dl = browserDataStore.getDownload(id) ?: return
        val path = dl.optString("savePath")
        val file = File(path)
        if (!file.exists()) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "File not found on disk"))
            return
        }
        try {
            val uri = DownloadFileProvider.uriForFile(this, file)
            val mime = dl.optString("mimeType").ifBlank {
                MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "*/*"
            }
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, mime)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(intent, "Open ${file.name}"))
        } catch (_: Exception) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "No app available to open ${file.name}"))
        }
    }

    private fun shareDownloadFile(id: String) {
        val dl = browserDataStore.getDownload(id) ?: return
        val path = dl.optString("savePath")
        val file = File(path)
        if (!file.exists()) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "File not found on disk"))
            return
        }
        try {
            val uri = DownloadFileProvider.uriForFile(this, file)
            val mime = dl.optString("mimeType").ifBlank {
                MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase()) ?: "*/*"
            }
            val intent = Intent(Intent.ACTION_SEND).apply {
                type = mime
                putExtra(Intent.EXTRA_STREAM, uri)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            startActivity(Intent.createChooser(intent, "Share ${file.name}"))
        } catch (_: Exception) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "Unable to share ${file.name}"))
        }
    }

    private fun inspectTab(tabId: String, showXRay: Boolean, callback: (JSONObject?, String?) -> Unit) {
        val tab = tabs[tabId] ?: return callback(null, "Tab not found")
        val wv = if (tab.isSleeping || tab.webView == null) {
            wakeTab(tab)
            return callback(null, "Tab is waking up — try Inspect again once loaded")
        } else {
            tab.webView!!
        }
        val token = tab.hudToken ?: UUID.randomUUID().toString().also { tab.hudToken = it }
        val shields = browserDataStore.getShieldsForOrigin(tab.url)
        val stripAds = shields.optBoolean("shieldsEnabled", true) && shields.optBoolean("blockAdsTrackers", true)
        val js = """
          if (!globalThis.__AutoDomContentBlocker) { $contentBlockerSource }
          if (!globalThis.__AutoDomDistiller) { $distillerSource }
          if (!globalThis.__AutoDomOverlay) { $overlaySource }
          const frames = [];
          const mainRes = globalThis.__AutoDomDistiller.distillDocument(document, { url: location.href, stripAdsTrackers: $stripAds });
          mainRes.frameIndex = 0;
          mainRes.isMainFrame = true;
          mainRes.frameName = '';
          mainRes.frameUrl = location.href;
          frames.push(mainRes);

          const iframes = Array.from(document.querySelectorAll('iframe'));
          iframes.forEach((ifr, idx) => {
            try {
              const idoc = ifr.contentDocument;
              if (idoc) {
                const sub = globalThis.__AutoDomDistiller.distillDocument(idoc, { url: ifr.src || location.href, stripAdsTrackers: $stripAds });
                sub.frameIndex = idx + 1;
                sub.isMainFrame = false;
                sub.frameName = ifr.name || '';
                sub.frameUrl = ifr.src || '';
                frames.push(sub);
              }
            } catch (_) {}
          });

          if (${if (showXRay) "true" else "false"}) {
            globalThis.__autodomHudCallback = (action, payload) => {
              return window.__autodomNativeBridge.hudAction(${JSONObject.quote(token)}, action, payload);
            };
            globalThis.__AutoDomOverlay.renderXRay(mainRes.fields, mainRes.tables, document);
          }
          return { url: location.href, title: document.title, frames };
        """.trimIndent()

        evalAsyncInWebView(wv, js) { ok, valJson, err ->
            if (!ok) {
                callback(null, err)
                return@evalAsyncInWebView
            }
            try {
                val parsed = JSONObject(valJson)
                val frames = parsed.optJSONArray("frames") ?: JSONArray()
                val blueprint = buildCompactBlueprint(frames)
                val inspection = JSONObject().apply {
                    put("url", parsed.optString("url"))
                    put("title", parsed.optString("title"))
                    put("inspectedAt", System.currentTimeMillis().toString())
                    put("frames", frames)
                    put("compactBlueprint", blueprint)
                }
                tab.lastInspection = inspection
                tab.xrayVisible = showXRay
                emitStateUpdate()
                callback(inspection, null)
            } catch (e: Exception) {
                callback(null, e.message)
            }
        }
    }

    private fun buildCompactBlueprint(frames: JSONArray): JSONObject {
        val main = if (frames.length() > 0) frames.optJSONObject(0) else JSONObject()
        val standaloneFields = JSONArray()
        val actions = JSONArray()
        val tables = JSONArray()
        val iframes = JSONArray()
        for (i in 0 until frames.length()) {
            val f = frames.optJSONObject(i) ?: continue
            val isMain = f.optBoolean("isMainFrame", i == 0)
            if (!isMain) {
                iframes.put(
                    JSONObject()
                        .put("frameIndex", f.optInt("frameIndex"))
                        .put("frameName", f.optString("frameName"))
                        .put("frameUrl", f.optString("frameUrl"))
                )
            }
            val fields = f.optJSONArray("fields") ?: JSONArray()
            for (j in 0 until fields.length()) {
                val fld = JSONObject(fields.getJSONObject(j).toString())
                fld.remove("rect")
                if (fld.has("tableContext")) continue
                if (fld.optString("kind") == "action") actions.put(fld) else standaloneFields.put(fld)
            }
            val tbls = f.optJSONArray("tables") ?: JSONArray()
            for (j in 0 until tbls.length()) tables.put(tbls.getJSONObject(j))
        }
        return JSONObject().apply {
            put("url", main?.optString("url") ?: "")
            put("title", main?.optString("title") ?: "")
            if (iframes.length() > 0) put("iframes", iframes)
            put("standaloneFields", standaloneFields)
            put("tables", tables)
            put("actions", actions)
        }
    }

    private fun runDryRun(tabId: String, payload: JSONObject, callback: (JSONObject?, String?) -> Unit) {
        val tab = tabs[tabId] ?: return callback(null, "Tab not found")
        val wv = if (tab.isSleeping || tab.webView == null) {
            wakeTab(tab)
            return callback(null, "Tab is waking up — try Dry-Run again once loaded")
        } else {
            tab.webView!!
        }
        val token = UUID.randomUUID().toString()
        tab.hudToken = token
        val script = payload.optString("script", "")
        val rawData = payload.optString("rawData", "")
        val submitGuard = payload.optBoolean("submitGuard", true)

        val js = """
          if (!globalThis.__AutoDomRuntime) { $runtimeSource }
          if (!globalThis.__AutoDomOverlay) { $overlaySource }
          globalThis.__autodomAbortSignal = false;
          globalThis.__autodomHudCallback = (action, payload) => {
            return window.__autodomNativeBridge.hudAction(${JSONObject.quote(token)}, action, payload);
          };
          const res = await globalThis.__AutoDomRuntime.executeScript(${JSONObject.quote(script)}, {
            doc: document,
            isDryRun: true,
            submitGuard: $submitGuard,
            rawData: ${JSONObject.quote(rawData)}
          });
          globalThis.__AutoDomOverlay.renderDryRun(res.actions || [], document);
          const setCount = (res.actions || []).filter((a) => a.kind === 'setValue' && a.valid).length;
          const warnCount = (res.actions || []).filter((a) => !a.valid).length;
          globalThis.__AutoDomOverlay.renderHud({
            status: 'dry_run',
            completedCount: setCount,
            totalCount: (res.actions || []).length,
            failedCount: warnCount,
            message: warnCount > 0 ? warnCount + ' warning(s) detected' : 'Dry-Run ready'
          }, document);
          return res;
        """.trimIndent()

        evalAsyncInWebView(wv, js) { ok, valJson, err ->
            if (!ok) callback(null, err)
            else callback(JSONObject(valJson), null)
        }
    }

    private fun scheduleJobResume(tab: TabState, jobId: String, delayMs: Long) {
        tab.resumeRunnable?.let { uiHandler.removeCallbacks(it) }
        tab.pendingResumeJobId = null
        val r = Runnable {
            tab.resumeRunnable = null
            val latest = jobStore.getJob(jobId)
            if (latest != null && latest.optBoolean("active") && !tab.executingJob && !tab.aborted) {
                executeTabJob(tab.id, jobId)
            }
        }
        tab.resumeRunnable = r
        uiHandler.postDelayed(r, delayMs)
    }

    private fun executeTabJob(tabId: String, jobId: String) {
        val tab = tabs[tabId] ?: return
        val job = jobStore.getJob(jobId) ?: return
        if (tab.executingJob) return
        val wv = if (tab.isSleeping || tab.webView == null) {
            tab.pendingResumeJobId = jobId
            wakeTab(tab)
            return
        } else {
            tab.webView!!
        }

        tab.executingJob = true
        tab.navigatedDuringRun = false
        tab.reloadedDuringRun = false
        tab.aborted = false
        tab.pendingResumeJobId = null
        tab.submitGuardRpcId = null

        val token = UUID.randomUUID().toString()
        tab.activeToken = token
        tab.hudToken = token

        val runCount = job.optInt("runCount", 1)
        jobStore.setStatus(
            jobId,
            "running",
            active = job.optBoolean("persistent"),
            currentStep = if (runCount > 1) "Resumed after reload (pass #$runCount)" else "Running script…"
        )
        emitStateUpdate()
        jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }
        renderPageHud(tab, jobStore.getHudSnapshot(jobId))

        val initialState = JSONObject().apply {
            put("currentStep", job.optString("currentStep"))
            put("totalCount", job.optInt("totalCount", 0))
            put("completedKeys", job.optJSONArray("completedKeys") ?: JSONArray())
            put("failedKeys", job.optJSONArray("failedKeys") ?: JSONArray())
            put("custom", job.optJSONObject("custom") ?: JSONObject())
        }

        val js = """
          if (!globalThis.__AutoDomRuntime) { $runtimeSource }
          if (!globalThis.__AutoDomOverlay) { $overlaySource }
          globalThis.__autodomAbortSignal = false;
          globalThis.__autodomPauseSignal = false;
          globalThis.__autodomHudCallback = (action, payload) => {
            return window.__autodomNativeBridge.hudAction(${JSONObject.quote(token)}, action, payload);
          };
          const hostRpc = (action, payload) => {
            if (action === 'frameSetValue') {
              const ifr = document.querySelectorAll('iframe')[payload.frameIndex - 1];
              if (!ifr || !ifr.contentDocument) throw new Error('Iframe #' + payload.frameIndex + ' unavailable');
              const el = ifr.contentDocument.querySelector(payload.selector);
              if (!el) throw new Error('Element not found in iframe: ' + payload.selector);
              return Promise.resolve(globalThis.__AutoDomRuntime.applyFrameworkSafeValue(el, payload.value, ifr.contentDocument));
            }
            if (action === 'frameClick') {
              const ifr = document.querySelectorAll('iframe')[payload.frameIndex - 1];
              if (!ifr || !ifr.contentDocument) throw new Error('Iframe #' + payload.frameIndex + ' unavailable');
              const el = ifr.contentDocument.querySelector(payload.selector);
              if (!el) throw new Error('Element not found in iframe: ' + payload.selector);
              el.click();
              return Promise.resolve(true);
            }
            return window.__autodomNativeBridge.rpc(${JSONObject.quote(token)}, action, payload);
          };
          globalThis.__AutoDomOverlay.clearLayer('dryrun-layer', document);
          globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);
          return await globalThis.__AutoDomRuntime.executeScript(${JSONObject.quote(job.optString("script"))}, {
            doc: document,
            isDryRun: false,
            submitGuard: ${job.optBoolean("submitGuard", true)},
            rawData: ${JSONObject.quote(job.optString("rawData"))},
            initialState: $initialState,
            hostRpc
          });
        """.trimIndent()

        uiHandler.post {
            if (!drawerOpen) wv.requestFocus()
        }

        evalAsyncInWebView(wv, js) { ok, valJson, errMsg ->
            uiHandler.postDelayed({
                tab.executingJob = false
                val latest = jobStore.getJob(jobId)
                if (latest != null && !tab.aborted) {
                    if (tab.navigatedDuringRun || tab.reloadedDuringRun) {
                        if (latest.optBoolean("persistent") && !tab.reloadedDuringRun) {
                            jobStore.setStatus(jobId, "waiting_reload", active = true, currentStep = "Waiting for reload…")
                            emitStateUpdate()
                            jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }
                        }
                    } else if (!ok) {
                        jobStore.setStatus(jobId, "error", active = false, currentStep = "Error: $errMsg", logMessage = "Error: $errMsg")
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        emitStateUpdate()
                        jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }
                    } else {
                        val res = try { JSONObject(valJson) } catch (_: Exception) { JSONObject() }
                        if (res.optBoolean("aborted", false)) {
                            jobStore.setStatus(jobId, "stopped", active = false, currentStep = "Stopped", logMessage = "Stopped")
                        } else if (!res.optBoolean("ok", true)) {
                            val err = res.optString("error", "Script error")
                            jobStore.setStatus(jobId, "error", active = false, currentStep = "Error: $err", logMessage = "Error: $err")
                        } else {
                            val done = latest.optJSONArray("completedKeys")?.length() ?: 0
                            val total = latest.optInt("totalCount", 0)
                            val label = if (total > 0) "$done / $total" else "$done"
                            jobStore.setStatus(
                                jobId,
                                "completed",
                                active = false,
                                currentStep = "Completed ($label records)",
                                logMessage = "Finished ($label)"
                            )
                        }
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        emitStateUpdate()
                        jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }
                    }
                }
                tab.pendingResumeJobId?.let { nextId ->
                    scheduleJobResume(tab, nextId, 260L)
                }
            }, 160L)
        }
    }

    private fun emergencyStop(targetTabId: String? = null, notifyIfIdle: Boolean = true) {
        val list = if (targetTabId != null) listOfNotNull(tabs[targetTabId]) else tabs.values.toList()
        var hadActiveAutomation = false
        for (tab in list) {
            val hadTabWork = tab.executingJob || tab.resumeRunnable != null || tab.submitGuardRpcId != null || tab.pendingResumeJobId != null
            tab.aborted = true
            tab.executingJob = false
            tab.pendingResumeJobId = null
            tab.resumeRunnable?.let { uiHandler.removeCallbacks(it) }
            tab.resumeRunnable = null
            tab.submitGuardRpcId?.let { rpcId ->
                tab.submitGuardRpcId = null
                tab.webView?.let { wv -> resolvePageRpc(wv, rpcId, null, JSONObject.quote("abort")) }
            }
            val stopped = jobStore.stopAllActiveForTab(tab.id, "Stopped by Kill Switch")
            if (hadTabWork || stopped.isNotEmpty()) {
                hadActiveAutomation = true
            }
            tab.webView?.let { wv ->
                uiHandler.post {
                    wv.evaluateJavascript(
                        """
                        globalThis.__autodomAbortSignal = true;
                        if (globalThis.__autodomActiveTimers) {
                          for (const t of globalThis.__autodomActiveTimers) clearTimeout(t);
                          globalThis.__autodomActiveTimers.clear();
                        }
                        """.trimIndent(),
                        null
                    )
                }
            }
            if (stopped.isNotEmpty()) {
                renderPageHud(tab, jobStore.getHudSnapshot(stopped[0].getString("id")))
            }
        }
        persistSessionState()
        emitStateUpdate()
        if (hadActiveAutomation || notifyIfIdle) {
            sendToShell("autodom:toast", JSONObject().put("type", "warn").put("message", "All automation stopped"))
        }
    }

    private fun resolvePageRpc(webView: WebView, rpcId: Int, err: String?, resultJson: String) {
        val errArg = if (err != null) JSONObject.quote(err) else "null"
        uiHandler.post {
            webView.evaluateJavascript("window.__autodomOnPageRpc && window.__autodomOnPageRpc($rpcId, $errArg, $resultJson);", null)
        }
    }

    private fun getShellState(): JSONObject {
        val activeTab = activeTabId?.let { tabs[it] }
        val tabsArr = JSONArray()
        for (id in tabOrder) {
            val t = tabs[id] ?: continue
            val activeJob = t.activeJobId?.let { jobStore.getJob(it) }
            tabsArr.put(JSONObject().apply {
                put("id", t.id)
                put("title", t.title)
                put("url", t.url)
                put("isLoading", t.isLoading)
                put("isSleeping", t.isSleeping)
                put("desktopMode", t.desktopMode)
                put("isPrivate", t.isPrivate)
                put("canGoBack", t.webView?.canGoBack() == true)
                put("canGoForward", t.webView?.canGoForward() == true)
                put("hasActiveJob", activeJob?.optBoolean("active", false) == true)
            })
        }

        val currentJob = activeTab?.activeJobId?.let { jobStore.getJob(it) }
            ?: activeTab?.let { jobStore.findLatestJobForScope(it.url) }
        val siteCredsCount = activeTab?.let { vaultStore.listCredentials(it.url).length() } ?: 0
        val activeShields = activeTab?.let { browserDataStore.getShieldsForOrigin(it.url) }
        val isBookmarked = activeTab?.let { browserDataStore.findBookmarkByUrl(it.url) != null } ?: false

        return JSONObject().apply {
            put("e2eMode", false)
            put("homeUrl", START_PAGE_URL)
            put("appTheme", getAppTheme())
            put("drawerOpen", drawerOpen)
            put("drawerWidth", 450)
            put("drawerSnap", drawerSnap)
            put("immersiveMode", immersiveMode)
            put("chromeAutoHidden", chromeAutoHidden)
            put("closedTabsCount", closedTabs.size)
            put("activeTabId", activeTabId)
            put("tabs", tabsArr)
            if (activeTab != null) {
                put("activeTab", JSONObject().apply {
                    put("id", activeTab.id)
                    put("url", activeTab.url)
                    put("title", activeTab.title)
                    put("isLoading", activeTab.isLoading)
                    put("isSleeping", activeTab.isSleeping)
                    put("desktopMode", activeTab.desktopMode)
                    put("isPrivate", activeTab.isPrivate)
                    put("xrayVisible", activeTab.xrayVisible)
                    put("lastInspection", activeTab.lastInspection ?: JSONObject.NULL)
                    put("siteCredentialsCount", siteCredsCount)
                    put("blockedCount", activeTab.blockedCount)
                    put("blockedPopupsCount", activeTab.blockedPopupsCount)
                    put("shieldsEnabled", activeShields?.optBoolean("shieldsEnabled", true) ?: true)
                    put("darkMode", getTabDarkMode(activeTab))
                    put("siteDarkMode", getTabSiteDarkOverride(activeTab))
                    put("hiddenCount", activeTab.hiddenSelectors.size)
                    put("isBookmarked", isBookmarked)
                    put("hasInjectedBottomUi", activeTab.hasInjectedBottomUi)
                    val activePageFiles = getTabPageFiles(activeTab)
                    put("pageFiles", activePageFiles)
                    put("pageFilesCount", activePageFiles.length())
                })
            }
            put("activeJob", currentJob ?: JSONObject.NULL)
            val pending = pendingSaveCredential
            if (pending != null) {
                put(
                    "pendingSaveCredential",
                    JSONObject()
                        .put("origin", pending.optString("origin"))
                        .put("username", pending.optString("username"))
                        .put("label", pending.optString("label"))
                )
            } else {
                put("pendingSaveCredential", JSONObject.NULL)
            }
        }
    }

    private fun emitStateUpdate() {
        sendToShell("shell:state-updated", getShellState())
    }

    private fun sendToShell(channel: String, payload: Any?) {
        val dataJson = when (payload) {
            null -> "null"
            is JSONObject, is JSONArray -> payload.toString()
            else -> JSONObject.quote(payload.toString())
        }
        uiHandler.post {
            shellWebView.evaluateJavascript(
                "window.__autodomOnHostEvent && window.__autodomOnHostEvent(${JSONObject.quote(channel)}, $dataJson);",
                null
            )
        }
    }

    private fun resolveShellRequest(reqId: Int, err: String?, resultJson: String) {
        val errArg = if (err != null) JSONObject.quote(err) else "null"
        uiHandler.post {
            shellWebView.evaluateJavascript(
                "window.__autodomOnHostResponse && window.__autodomOnHostResponse($reqId, $errArg, $resultJson);",
                null
            )
        }
    }

    inner class ShellHostBridge {
        @JavascriptInterface
        fun updateChromeHeight(heightCss: Int) {
            if (heightCss in 40..360 && heightCss != chromeHeightDp) {
                chromeHeightDp = heightCss
                uiHandler.post { updateLayoutBounds() }
            }
        }

        @JavascriptInterface
        fun updateViewportInsets(topCss: Int, bottomCss: Int) {
            updateViewportInsetsFull(topCss, bottomCss, false)
        }

        @JavascriptInterface
        fun updateViewportInsetsFull(topCss: Int, bottomCss: Int, isOverlay: Boolean) {
            var changed = false
            if (topCss in 0..360 && topCss != chromeHeightDp) {
                chromeHeightDp = topCss
                changed = true
            }
            if (bottomCss in 0..1600 && bottomCss != bottomInsetDp) {
                bottomInsetDp = bottomCss
                changed = true
            }
            if (isOverlay != overlayOpen) {
                overlayOpen = isOverlay
                changed = true
            }
            if (changed) uiHandler.post { updateLayoutBounds() }
        }

        @JavascriptInterface
        fun invoke(reqId: Int, method: String, payloadJson: String) {
            uiHandler.post {
                try {
                    val payload = if (payloadJson == "null" || payloadJson.isBlank()) null else payloadJson
                    when (method) {
                        "shell:get-state" -> resolveShellRequest(reqId, null, getShellState().toString())
                        "shell:new-tab" -> {
                            var url = START_PAGE_URL
                            var isPrivate = false
                            if (!payload.isNullOrBlank()) {
                                val parsed = try { JSONObject(payload) } catch (_: Exception) { null }
                                if (parsed != null) {
                                    url = parsed.optString("url").ifBlank { START_PAGE_URL }
                                    isPrivate = parsed.optBoolean("isPrivate", false)
                                } else {
                                    url = JSONObject("{\"v\":$payload}").optString("v").ifBlank { START_PAGE_URL }
                                }
                            }
                            val tab = createTab(url, makeActive = true, isPrivate = isPrivate)
                            resolveShellRequest(reqId, null, JSONObject.quote(tab.id))
                        }
                        "shell:reopen-closed-tab" -> {
                            if (closedTabs.isEmpty()) {
                                resolveShellRequest(reqId, null, "null")
                            } else {
                                val prev = closedTabs.removeAt(0)
                                val tab = createTab(
                                    prev.optString("url", START_PAGE_URL),
                                    makeActive = true,
                                    isPrivate = false,
                                    desktopModeOverride = prev.optBoolean("desktopMode", false)
                                )
                                persistSessionState()
                                resolveShellRequest(reqId, null, JSONObject.quote(tab.id))
                            }
                        }
                        "shell:close-tab" -> {
                            val tabId = JSONObject("{\"v\":$payload}").optString("v")
                            closeTab(tabId)
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:switch-tab" -> {
                            val tabId = JSONObject("{\"v\":$payload}").optString("v")
                            switchTab(tabId)
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:sleep-idle-tabs" -> {
                            val count = sleepIdleTabs(0L)
                            resolveShellRequest(reqId, null, count.toString())
                        }
                        "shell:navigate" -> {
                            val raw = JSONObject("{\"v\":$payload}").optString("v")
                            chromeAutoHidden = false
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab != null) {
                                if (!handleCustomUrlNavigation(tab, raw, tab.webView)) {
                                    wakeTab(tab).loadUrl(normalizeUrl(raw))
                                }
                            }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:go-back" -> {
                            activeTabId?.let { tabs[it]?.webView }?.let { if (it.canGoBack()) it.goBack() }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:go-forward" -> {
                            activeTabId?.let { tabs[it]?.webView }?.let { if (it.canGoForward()) it.goForward() }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:reload" -> {
                            activeTabId?.let { tabs[it] }?.let { t ->
                                if (t.isSleeping || t.webView == null) wakeTab(t) else t.webView?.reload()
                            }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:stop-loading" -> {
                            activeTabId?.let { tabs[it]?.webView?.stopLoading() }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:set-immersive" -> {
                            immersiveMode = JSONObject("{\"v\":${payload ?: "false"}}").optBoolean("v", false)
                            if (immersiveMode) drawerOpen = false
                            chromeAutoHidden = false
                            activeTabId?.let { tabs[it] }?.let { syncChromePillForTab(it) }
                            updateLayoutBounds(animateChrome = true)
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, immersiveMode.toString())
                        }
                        "shell:reveal-chrome" -> {
                            chromeAutoHidden = false
                            immersiveMode = false
                            activeTabId?.let { tabs[it] }?.let { syncChromePillForTab(it) }
                            updateLayoutBounds(animateChrome = true)
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, "true")
                        }
                        "shell:toggle-desktop-mode" -> {
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab == null) {
                                resolveShellRequest(reqId, null, "false")
                            } else {
                                tab.desktopMode = !tab.desktopMode
                                tab.forceFitMobile = false
                                if (tab.isSleeping || tab.webView == null) {
                                    wakeTab(tab)
                                } else {
                                    applyPageWebSettings(tab, resetScale = true)
                                    tab.webView?.reload()
                                }
                                persistSessionState()
                                emitStateUpdate()
                                resolveShellRequest(reqId, null, tab.desktopMode.toString())
                            }
                        }
                        "shell:set-desktop-mode" -> {
                            val trimmed = (payload ?: "false").trim()
                            val (wantDesktop, wantForceFit) = if (trimmed.startsWith("{")) {
                                val o = JSONObject(trimmed)
                                Pair(o.optBoolean("desktopMode", false), o.optBoolean("forceFit", false))
                            } else {
                                val d = JSONObject("{\"v\":$trimmed}").optBoolean("v", false)
                                Pair(d, !d)
                            }
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab == null) {
                                resolveShellRequest(reqId, null, "false")
                            } else {
                                tab.forceFitMobile = !wantDesktop && wantForceFit
                                if (tab.desktopMode != wantDesktop) {
                                    tab.desktopMode = wantDesktop
                                    if (tab.isSleeping || tab.webView == null) {
                                        wakeTab(tab)
                                    } else {
                                        applyPageWebSettings(tab, resetScale = true)
                                        tab.webView?.reload()
                                    }
                                    persistSessionState()
                                    emitStateUpdate()
                                } else {
                                    applyViewportMode(tab)
                                }
                                resolveShellRequest(reqId, null, tab.desktopMode.toString())
                            }
                        }
                        "shell:set-drawer" -> {
                            val obj = JSONObject(payload ?: "{}")
                            if (obj.has("open")) drawerOpen = obj.optBoolean("open")
                            if (drawerOpen) {
                                chromeAutoHidden = false
                                immersiveMode = false
                            }
                            if (obj.has("snap")) {
                                val nextSnap = obj.optString("snap", drawerSnap)
                                if (nextSnap in listOf("peek", "half", "full")) drawerSnap = nextSnap
                            }
                            activeTabId?.let { tabs[it] }?.let { syncChromePillForTab(it) }
                            updateLayoutBounds()
                            emitStateUpdate()
                            resolveShellRequest(
                                reqId,
                                null,
                                JSONObject()
                                    .put("drawerOpen", drawerOpen)
                                    .put("drawerSnap", drawerSnap)
                                    .toString()
                            )
                        }
                        "autodom:inspect" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val showXRay = obj.optBoolean("showXRay", true)
                            val tabId = activeTabId ?: throw IllegalStateException("No active tab")
                            inspectTab(tabId, showXRay) { res, err ->
                                if (err != null) resolveShellRequest(reqId, err, "null")
                                else resolveShellRequest(reqId, null, res.toString())
                            }
                        }
                        "autodom:toggle-xray" -> {
                            val show = JSONObject("{\"v\":$payload}").optBoolean("v", false)
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab == null) {
                                resolveShellRequest(reqId, null, "false")
                            } else if (!show) {
                                tab.xrayVisible = false
                                tab.webView?.evaluateJavascript(
                                    "if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);",
                                    null
                                )
                                emitStateUpdate()
                                resolveShellRequest(reqId, null, "true")
                            } else {
                                inspectTab(tab.id, true) { _, err ->
                                    if (err != null) resolveShellRequest(reqId, err, "false")
                                    else resolveShellRequest(reqId, null, "true")
                                }
                            }
                        }
                        "autodom:toggle-distraction-picker" -> {
                            val enable = JSONObject("{\"v\":${payload ?: "false"}}").optBoolean("v", false)
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab == null) {
                                resolveShellRequest(reqId, null, "false")
                            } else if (enable && (tab.isSleeping || tab.webView == null)) {
                                wakeTab(tab)
                                resolveShellRequest(reqId, null, "false")
                            } else {
                                val wv = tab.webView
                                if (wv == null) {
                                    resolveShellRequest(reqId, null, "false")
                                } else {
                                    val hudToken = tab.hudToken ?: UUID.randomUUID().toString().also { tab.hudToken = it }
                                    val js = """
                                      (() => {
                                        ${buildPageShimJs()}
                                        if (!globalThis.__AutoDomOverlay) { $overlaySource }
                                        globalThis.__autodomHudCallback = (action, payload) => {
                                          return window.__autodomNativeBridge.hudAction(${JSONObject.quote(hudToken)}, action, payload);
                                        };
                                        if (${if (enable) "true" else "false"}) {
                                          globalThis.__AutoDomOverlay.enableDistractionPicker(document);
                                        } else {
                                          globalThis.__AutoDomOverlay.disableDistractionPicker(document);
                                        }
                                        return true;
                                      })();
                                    """.trimIndent()
                                    wv.evaluateJavascript(js, null)
                                    resolveShellRequest(reqId, null, enable.toString())
                                }
                            }
                        }
                        "autodom:clear-hidden-elements" -> {
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab != null) {
                                tab.hiddenSelectors.clear()
                                tab.webView?.evaluateJavascript(
                                    "if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearHiddenElements(document);",
                                    null
                                )
                                emitStateUpdate()
                            }
                            resolveShellRequest(reqId, null, "[]")
                        }
                        "autodom:flash-field" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val sel = obj.optString("selector")
                            val frameIdx = obj.optInt("frameIndex", 0)
                            val tab = activeTabId?.let { tabs[it] }
                            tab?.webView?.evaluateJavascript(
                                """
                                (() => {
                                  if (!globalThis.__AutoDomOverlay) { $overlaySource }
                                  const doc = $frameIdx > 0 ? document.querySelectorAll('iframe')[${frameIdx - 1}]?.contentDocument : document;
                                  if (doc) globalThis.__AutoDomOverlay.flashElement(${JSONObject.quote(sel)}, doc);
                                })();
                                """.trimIndent(),
                                null
                            )
                            resolveShellRequest(reqId, null, "true")
                        }
                        "autodom:copy-text" -> {
                            val txt = JSONObject("{\"v\":$payload}").optString("v")
                            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cm.setPrimaryClip(ClipData.newPlainText("ArianFlow", txt))
                            resolveShellRequest(reqId, null, "true")
                        }
                        "autodom:dry-run" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val tabId = activeTabId ?: throw IllegalStateException("No active tab")
                            runDryRun(tabId, obj) { res, err ->
                                if (err != null) resolveShellRequest(reqId, err, "null")
                                else resolveShellRequest(reqId, null, res.toString())
                            }
                        }
                        "autodom:clear-overlays" -> {
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab != null) {
                                tab.xrayVisible = false
                                tab.webView?.evaluateJavascript(
                                    """
                                    if (globalThis.__AutoDomOverlay) {
                                      globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);
                                      globalThis.__AutoDomOverlay.clearLayer('dryrun-layer', document);
                                      globalThis.__AutoDomOverlay.clearLayer('hud-layer', document);
                                    }
                                    """.trimIndent(),
                                    null
                                )
                                emitStateUpdate()
                            }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "autodom:start-job" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val tab = activeTabId?.let { tabs[it] } ?: throw IllegalStateException("No active tab")
                            val job = jobStore.createJob(
                                tabId = tab.id,
                                url = tab.url,
                                scopeMode = obj.optString("scopeMode", "origin"),
                                script = obj.optString("script", ""),
                                rawData = obj.optString("rawData", ""),
                                submitGuard = obj.optBoolean("submitGuard", true),
                                errorMode = obj.optString("errorMode", "continue"),
                                persistent = obj.optBoolean("persistent", false)
                            )
                            tab.activeJobId = job.getString("id")
                            persistSessionState()
                            emitStateUpdate()
                            sendToShell("autodom:job-updated", job)
                            executeTabJob(tab.id, job.getString("id"))
                            resolveShellRequest(reqId, null, job.toString())
                        }
                        "autodom:pause-job" -> {
                            val tab = activeTabId?.let { tabs[it] }
                            val jobId = tab?.activeJobId
                            if (tab != null && jobId != null) {
                                tab.webView?.evaluateJavascript("globalThis.__autodomPauseSignal = true;", null)
                                val j = jobStore.setStatus(jobId, "paused", active = true, currentStep = "Paused", logMessage = "Paused")
                                renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                                persistSessionState()
                                emitStateUpdate()
                                j?.let { sendToShell("autodom:job-updated", it) }
                                resolveShellRequest(reqId, null, j?.toString() ?: "null")
                            } else {
                                resolveShellRequest(reqId, null, "null")
                            }
                        }
                        "autodom:resume-job" -> {
                            val tab = activeTabId?.let { tabs[it] }
                            val jobId = tab?.activeJobId
                            if (tab != null && jobId != null) {
                                tab.webView?.evaluateJavascript("globalThis.__autodomPauseSignal = false;", null)
                                if (tab.executingJob) {
                                    val j = jobStore.setStatus(jobId, "running", active = true, currentStep = "Resumed…", logMessage = "Resumed")
                                    renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                                    emitStateUpdate()
                                    j?.let { sendToShell("autodom:job-updated", it) }
                                    resolveShellRequest(reqId, null, j?.toString() ?: "null")
                                } else {
                                    executeTabJob(tab.id, jobId)
                                    resolveShellRequest(reqId, null, jobStore.getJob(jobId)?.toString() ?: "null")
                                }
                            } else {
                                resolveShellRequest(reqId, null, "null")
                            }
                        }
                        "autodom:confirm-submit" -> {
                            val tab = activeTabId?.let { tabs[it] }
                            val rpcId = tab?.submitGuardRpcId
                            if (tab != null && rpcId != null) {
                                tab.submitGuardRpcId = null
                                tab.activeJobId?.let { jobId ->
                                    jobStore.setStatus(jobId, "running", active = true, currentStep = "Submit approved…", logMessage = "Submit Guard approved")
                                    renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                                    emitStateUpdate()
                                    jobStore.getJob(jobId)?.let { sendToShell("autodom:job-updated", it) }
                                }
                                tab.webView?.let { wv -> resolvePageRpc(wv, rpcId, null, JSONObject.quote("proceed")) }
                                resolveShellRequest(reqId, null, "true")
                            } else {
                                resolveShellRequest(reqId, null, "false")
                            }
                        }
                        "autodom:stop-all" -> {
                            emergencyStop(activeTabId)
                            resolveShellRequest(reqId, null, "true")
                        }
                        "autodom:clear-job" -> {
                            val jobId = JSONObject("{\"v\":$payload}").optString("v")
                            val ok = jobStore.clearJob(jobId)
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, ok.toString())
                        }
                        "recipes:list" -> resolveShellRequest(reqId, null, recipeStore.listRecipes().toString())
                        "recipes:save" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val saved = recipeStore.saveRecipe(obj)
                            resolveShellRequest(reqId, null, saved.toString())
                        }
                        "recipes:delete" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            resolveShellRequest(reqId, null, recipeStore.deleteRecipe(id).toString())
                        }
                        "recipes:export-file" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val clean = JSONObject(obj.toString()).apply {
                                put("format", "autodom-recipe")
                                put("version", 1)
                            }
                            pendingExportJson = clean.toString(2)
                            val slug = obj.optString("name", "workflow").lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-')
                            val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                                addCategory(Intent.CATEGORY_OPENABLE)
                                type = "application/json"
                                putExtra(Intent.EXTRA_TITLE, "${slug.ifEmpty { "workflow" }}.autodom.json")
                            }
                            @Suppress("DEPRECATION")
                            startActivityForResult(intent, REQ_EXPORT_RECIPE)
                            resolveShellRequest(reqId, null, JSONObject().put("canceled", false).toString())
                        }
                        "vault:list" -> {
                            val originFilter = payload?.let { JSONObject("{\"v\":$it}").optString("v") }
                            resolveShellRequest(reqId, null, vaultStore.listCredentials(originFilter).toString())
                        }
                        "vault:save" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val saved = vaultStore.saveCredential(obj)
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, saved.toString())
                        }
                        "vault:delete" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            val ok = vaultStore.deleteCredential(id)
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, ok.toString())
                        }
                        "vault:get-settings" -> resolveShellRequest(reqId, null, vaultStore.getSettings().toString())
                        "vault:update-settings" -> {
                            val obj = JSONObject(payload ?: "{}")
                            resolveShellRequest(reqId, null, vaultStore.updateSettings(obj).toString())
                        }
                        "vault:autofill" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            val tab = activeTabId?.let { tabs[it] }
                            val all = vaultStore.listCredentials()
                            var match: JSONObject? = null
                            for (i in 0 until all.length()) {
                                val c = all.getJSONObject(i)
                                if (c.optString("id") == id) {
                                    match = c
                                    break
                                }
                            }
                            val wv = tab?.webView
                            if (tab == null || wv == null || match == null) {
                                resolveShellRequest(reqId, null, JSONObject().put("filled", false).toString())
                            } else {
                                val cred = match
                                val js = """
                                  if (!globalThis.__AutoDomAutofill) { $autofillSource }
                                  if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearLayer('autofill-layer', document);
                                  return globalThis.__AutoDomAutofill.autofillCredentials($cred, document);
                                """.trimIndent()
                                evalAsyncInWebView(wv, js) { ok, valJson, _ ->
                                    resolveShellRequest(reqId, null, if (ok) valJson else "{\"filled\":false}")
                                }
                            }
                        }
                        "vault:save-pending" -> {
                            val pending = pendingSaveCredential
                            if (pending == null) {
                                resolveShellRequest(reqId, null, "null")
                            } else {
                                val saved = vaultStore.saveCredential(pending)
                                pendingSaveCredential = null
                                emitStateUpdate()
                                resolveShellRequest(reqId, null, saved.toString())
                            }
                        }
                        "vault:dismiss-pending" -> {
                            pendingSaveCredential = null
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:find-in-page" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val query = obj.optString("query", "")
                            val findNext = obj.optBoolean("findNext", false)
                            val forward = obj.optBoolean("forward", true)
                            val tab = activeTabId?.let { tabs[it] }
                            val wv = tab?.webView
                            if (wv == null || query.isEmpty()) {
                                wv?.clearMatches()
                            } else if (findNext) {
                                wv.findNext(forward)
                            } else {
                                wv.findAllAsync(query)
                            }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:stop-find" -> {
                            activeTabId?.let { tabs[it]?.webView?.clearMatches() }
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:bookmarks-list" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val folderArg = if (obj.isNull("folder")) null else obj.optString("folder", "")
                            val queryArg = if (obj.isNull("query")) "" else obj.optString("query", "")
                            resolveShellRequest(
                                reqId,
                                null,
                                browserDataStore.listBookmarks(folderArg, queryArg).toString()
                            )
                        }
                        "browser:bookmarks-folders" -> resolveShellRequest(reqId, null, browserDataStore.listFolders().toString())
                        "browser:bookmarks-add" -> {
                            val saved = browserDataStore.addBookmark(JSONObject(payload ?: "{}"))
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, saved.toString())
                        }
                        "browser:bookmarks-toggle" -> {
                            val res = browserDataStore.toggleBookmark(JSONObject(payload ?: "{}"))
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, res.toString())
                        }
                        "browser:bookmarks-delete" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            val ok = browserDataStore.deleteBookmark(id)
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, ok.toString())
                        }
                        "browser:pin-portal" -> resolveShellRequest(reqId, null, browserDataStore.pinPortal(JSONObject(payload ?: "{}")).toString())
                        "browser:unpin-portal" -> {
                            val url = JSONObject("{\"v\":$payload}").optString("v")
                            resolveShellRequest(reqId, null, browserDataStore.unpinPortal(url).toString())
                        }
                        "browser:pinned-list" -> resolveShellRequest(reqId, null, browserDataStore.listPinned().toString())
                        "browser:history-search" -> {
                            val q = payload?.let { JSONObject("{\"v\":$it}").optString("v") } ?: ""
                            resolveShellRequest(reqId, null, browserDataStore.searchHistory(q).toString())
                        }
                        "browser:history-delete" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            resolveShellRequest(reqId, null, browserDataStore.deleteHistoryEntry(id).toString())
                        }
                        "browser:history-clear" -> {
                            val range = payload?.let { JSONObject("{\"v\":$it}").optString("v") } ?: "all"
                            browserDataStore.clearHistory(range)
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:downloads-list" -> resolveShellRequest(reqId, null, browserDataStore.listDownloads().toString())
                        "browser:downloads-start" -> {
                            val item = JSONObject(payload ?: "{}")
                            val curTab = activeTabId?.let { tabs[it] }
                            val rawUrl = item.optString("url").trim()
                            val key = item.optString("canonicalKey").ifBlank { AndroidBrowserDataStore.canonicalizeUrl(rawUrl) }
                            val stored = curTab?.let { pageFilesByTab[it.id]?.get(key) }
                            val effUrl = rawUrl.ifBlank { stored?.optString("url") ?: "" }
                            val ua = item.optString("userAgent").ifBlank {
                                stored?.optString("userAgent")?.ifBlank { null }
                                    ?: if (curTab?.desktopMode == true) desktopUa else mobileUa
                            }
                            val rec = downloadEngine.enqueue(
                                url = effUrl,
                                filename = item.optString("filename").ifBlank { stored?.optString("filename") ?: "" },
                                mimeType = item.optString("mimeType").ifBlank { stored?.optString("mimeType") ?: "" },
                                referer = item.optString("referer").ifBlank { stored?.optString("referer") ?: curTab?.url ?: "" },
                                userAgent = ua,
                                isPrivate = curTab?.isPrivate == true,
                                cookieOverride = item.optString("cookies").ifBlank { stored?.optString("cookies") ?: "" },
                                sizeBytes = maxOf(item.optLong("sizeBytes", 0L), stored?.optLong("sizeBytes", 0L) ?: 0L),
                                acceptRanges = if (item.has("acceptRanges") && !item.isNull("acceptRanges")) {
                                    item.optBoolean("acceptRanges")
                                } else if (stored != null && stored.has("acceptRanges") && !stored.isNull("acceptRanges")) {
                                    stored.optBoolean("acceptRanges")
                                } else {
                                    null
                                },
                                dataUrl = item.optString("dataUrl").ifBlank { stored?.optString("dataUrl") ?: "" }
                            )
                            resolveShellRequest(reqId, null, rec.toString())
                        }
                        "browser:downloads-batch" -> {
                            val arr = JSONArray(payload ?: "[]")
                            val curTab = activeTabId?.let { tabs[it] }
                            val started = JSONArray()
                            for (i in 0 until arr.length()) {
                                val item = arr.optJSONObject(i) ?: continue
                                val rawUrl = item.optString("url").trim()
                                if (rawUrl.isBlank()) continue
                                val key = item.optString("canonicalKey").ifBlank { AndroidBrowserDataStore.canonicalizeUrl(rawUrl) }
                                val stored = curTab?.let { pageFilesByTab[it.id]?.get(key) }
                                val ua = item.optString("userAgent").ifBlank {
                                    stored?.optString("userAgent")?.ifBlank { null }
                                        ?: if (curTab?.desktopMode == true) desktopUa else mobileUa
                                }
                                try {
                                    started.put(
                                        downloadEngine.enqueue(
                                            url = rawUrl,
                                            filename = item.optString("filename").ifBlank { stored?.optString("filename") ?: "" },
                                            mimeType = item.optString("mimeType").ifBlank { stored?.optString("mimeType") ?: "" },
                                            referer = item.optString("referer").ifBlank { stored?.optString("referer") ?: curTab?.url ?: "" },
                                            userAgent = ua,
                                            isPrivate = curTab?.isPrivate == true,
                                            cookieOverride = item.optString("cookies").ifBlank { stored?.optString("cookies") ?: "" },
                                            sizeBytes = maxOf(item.optLong("sizeBytes", 0L), stored?.optLong("sizeBytes", 0L) ?: 0L),
                                            acceptRanges = if (item.has("acceptRanges") && !item.isNull("acceptRanges")) {
                                                item.optBoolean("acceptRanges")
                                            } else if (stored != null && stored.has("acceptRanges") && !stored.isNull("acceptRanges")) {
                                                stored.optBoolean("acceptRanges")
                                            } else {
                                                null
                                            },
                                            dataUrl = item.optString("dataUrl").ifBlank { stored?.optString("dataUrl") ?: "" }
                                        )
                                    )
                                } catch (_: Exception) {
                                }
                            }
                            resolveShellRequest(reqId, null, started.toString())
                        }
                        "browser:downloads-pause" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            val res = downloadEngine.pause(id)
                            resolveShellRequest(reqId, null, res?.toString() ?: "null")
                        }
                        "browser:downloads-resume" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            val curTab = activeTabId?.let { tabs[it] }
                            val ua = if (curTab?.desktopMode == true) desktopUa else mobileUa
                            val res = downloadEngine.resume(id, curTab?.url ?: "", ua)
                            resolveShellRequest(reqId, null, res?.toString() ?: "null")
                        }
                        "browser:downloads-retry" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            val curTab = activeTabId?.let { tabs[it] }
                            val ua = if (curTab?.desktopMode == true) desktopUa else mobileUa
                            val res = downloadEngine.retry(id, curTab?.url ?: "", ua)
                            resolveShellRequest(reqId, null, res?.toString() ?: "null")
                        }
                        "browser:downloads-open" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            openDownloadFile(id)
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:downloads-share" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            shareDownloadFile(id)
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:downloads-delete" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            resolveShellRequest(reqId, null, downloadEngine.cancel(id).toString())
                        }
                        "browser:downloads-delete-file" -> {
                            val id = JSONObject("{\"v\":$payload}").optString("v")
                            resolveShellRequest(reqId, null, downloadEngine.deleteDownloadFile(id).toString())
                        }
                        "browser:downloads-clear" -> {
                            browserDataStore.clearDownloads()
                            resolveShellRequest(reqId, null, "true")
                        }
                        "browser:page-files-list" -> {
                            val arr = getTabPageFiles(activeTabId?.let { tabs[it] })
                            resolveShellRequest(reqId, null, arr.toString())
                        }
                        "browser:page-files-scan" -> {
                            val tid = activeTabId
                            if (tid == null) {
                                resolveShellRequest(reqId, null, "[]")
                            } else {
                                scanTabPageFiles(tid) { arr ->
                                    emitStateUpdate()
                                    resolveShellRequest(reqId, null, arr.toString())
                                }
                            }
                        }
                        "browser:shields-get" -> {
                            val url = payload?.let { JSONObject("{\"v\":$it}").optString("v") } ?: activeTabId?.let { tabs[it]?.url }
                            val sh = browserDataStore.getShieldsForOrigin(url)
                            val activeTab = activeTabId?.let { tabs[it] }
                            if (activeTab != null && activeTab.isPrivate && (url.isNullOrBlank() || url == activeTab.url)) {
                                sh.put("darkMode", getTabDarkMode(activeTab))
                                sh.put("siteDarkMode", getTabSiteDarkOverride(activeTab))
                            }
                            resolveShellRequest(reqId, null, sh.toString())
                        }
                        "browser:shields-set" -> {
                            val obj = JSONObject(payload ?: "{}")
                            val patch = obj.optJSONObject("patch") ?: JSONObject()
                            val next = browserDataStore.setShieldsForOrigin(obj.optString("url"), patch)
                            val activeTab = activeTabId?.let { tabs[it] }
                            if (activeTab != null && activeTab.isPrivate && patch.has("darkMode")) {
                                val dm = patch.optString("darkMode", "auto")
                                activeTab.privateDarkMode = if (dm in listOf("off", "dark", "amoled")) dm else null
                                next.put("darkMode", getTabDarkMode(activeTab))
                                next.put("siteDarkMode", getTabSiteDarkOverride(activeTab))
                            }
                            applyAppWindowTheme()
                            if (patch.has("darkenPages")) {
                                for (t in tabs.values) {
                                    if (t.webView != null && !t.isSleeping) {
                                        applyPageWebSettings(t)
                                        applyViewportMode(t)
                                    }
                                }
                            } else {
                                activeTab?.let {
                                    applyPageWebSettings(it)
                                    syncShieldsCosmetic(it)
                                    if (patch.has("darkMode")) applyViewportMode(it)
                                }
                            }
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, next.toString())
                        }
                        "browser:set-dark-mode" -> {
                            val rawMode = payload?.let { JSONObject("{\"v\":$it}").optString("v", "off") } ?: "off"
                            val nextMode = if (rawMode == "amoled" || rawMode == "dark") rawMode else "off"
                            browserDataStore.setAppTheme(nextMode)
                            val tab = activeTabId?.let { tabs[it] }
                            if (tab != null) {
                                if (tab.isPrivate) {
                                    tab.privateDarkMode = null
                                } else if (tab.url.isNotBlank() && !isStartPageUrl(tab.url)) {
                                    browserDataStore.setShieldsForOrigin(tab.url, JSONObject().put("darkMode", "auto"))
                                }
                            }
                            applyAppWindowTheme()
                            for (t in tabs.values) {
                                if (t.webView != null && !t.isSleeping) {
                                    applyPageWebSettings(t)
                                    applyViewportMode(t)
                                }
                            }
                            emitStateUpdate()
                            resolveShellRequest(reqId, null, JSONObject.quote(nextMode))
                        }
                        else -> resolveShellRequest(reqId, null, "null")
                    }
                } catch (e: Exception) {
                    resolveShellRequest(reqId, e.message ?: "Error", "null")
                }
            }
        }
    }

    inner class PageHostBridge(private val tabId: String) {
        @JavascriptInterface
        fun evalComplete(evalId: Int, ok: Boolean, valJson: String, errMsg: String) {
            val cb = evalCallbacks.remove(evalId) ?: return
            cb(ok, valJson, errMsg)
        }

        @JavascriptInterface
        fun loginCapture(token: String, payloadJson: String) {
            uiHandler.post {
                val tab = tabs[tabId] ?: return@post
                if (tab.isPrivate || tab.loginToken != token) return@post
                if (!vaultStore.getSettings().optBoolean("offerSave", true)) return@post
                val payload = try { JSONObject(payloadJson) } catch (_: Exception) { return@post }
                val password = payload.optString("password", "")
                val username = payload.optString("username", "")
                val origin = payload.optString("origin", "")
                if (password.isEmpty() || origin.isEmpty()) return@post
                if (vaultStore.hasMatchingCredential(origin, username, password)) return@post
                pendingSaveCredential = payload
                emitStateUpdate()
            }
        }

        @JavascriptInterface
        fun reportPageFile(token: String, payloadJson: String) {
            uiHandler.post {
                val tab = tabs[tabId] ?: return@post
                if (tab.pageFileToken != token) return@post
                val payload = try { JSONObject(payloadJson) } catch (_: Exception) { return@post }
                upsertTabPageFile(tab, payload, emitIfNew = true)
            }
        }

        @JavascriptInterface
        fun rpc(rpcId: Int, token: String, action: String, payloadJson: String) {
            uiHandler.post {
                val tab = tabs[tabId]
                val wv = tab?.webView
                if (tab == null || wv == null || tab.activeToken != token) {
                    resolvePageRpc(wv ?: shellWebView, rpcId, "Unauthorized AutoDOM token", "null")
                    return@post
                }
                val jobId = tab.activeJobId
                if (jobId == null) {
                    resolvePageRpc(wv, rpcId, null, "null")
                    return@post
                }
                val payload = try { JSONObject(payloadJson) } catch (_: Exception) { JSONObject() }

                when (action) {
                    "getState" -> resolvePageRpc(wv, rpcId, null, jobStore.getJob(jobId)?.toString() ?: "null")
                    "setTotal" -> {
                        val j = jobStore.setTotal(jobId, payload.optInt("totalCount", 0))
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        j?.let { sendToShell("autodom:job-updated", it) }
                        resolvePageRpc(wv, rpcId, null, j?.toString() ?: "null")
                    }
                    "markCompleted" -> {
                        val j = jobStore.markCompleted(jobId, payload.optString("key"), payload.optJSONObject("meta"))
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        j?.let { sendToShell("autodom:job-updated", it) }
                        emitStateUpdate()
                        resolvePageRpc(wv, rpcId, null, j?.toString() ?: "null")
                    }
                    "markFailed" -> {
                        val key = payload.optString("key")
                        var j = jobStore.markFailed(jobId, key, payload.optString("reason", "Failed"))
                        if (j != null && j.optString("errorMode") == "pause") {
                            wv.evaluateJavascript("globalThis.__autodomPauseSignal = true;", null)
                            j = jobStore.setStatus(jobId, "paused", active = true, currentStep = "Paused on error ($key)", logMessage = "Paused on error")
                        }
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        j?.let { sendToShell("autodom:job-updated", it) }
                        emitStateUpdate()
                        resolvePageRpc(wv, rpcId, null, j?.toString() ?: "null")
                    }
                    "setStep" -> {
                        val j = jobStore.setStep(jobId, payload.optString("currentStep"))
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        j?.let { sendToShell("autodom:job-updated", it) }
                        resolvePageRpc(wv, rpcId, null, j?.toString() ?: "null")
                    }
                    "saveCheckpoint" -> {
                        val j = jobStore.saveCheckpoint(jobId, payload.optJSONObject("patch"))
                        j?.let { sendToShell("autodom:job-updated", it) }
                        resolvePageRpc(wv, rpcId, null, j?.toString() ?: "null")
                    }
                    "log" -> {
                        val j = jobStore.appendLog(jobId, payload.optString("message"))
                        j?.let { sendToShell("autodom:job-updated", it) }
                        resolvePageRpc(wv, rpcId, null, j?.toString() ?: "null")
                    }
                    "toast" -> {
                        sendToShell("autodom:toast", JSONObject().put("message", payload.optString("message")))
                        resolvePageRpc(wv, rpcId, null, "true")
                    }
                    "pauseSubmitGuard" -> {
                        val lbl = payload.optString("label", payload.optString("selector"))
                        val j = jobStore.setStatus(
                            jobId,
                            "submit_guard",
                            active = true,
                            currentStep = "Paused before Submit: $lbl",
                            logMessage = "Submit Guard paused before \"$lbl\""
                        )
                        tab.submitGuardRpcId = rpcId
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        emitStateUpdate()
                        j?.let { sendToShell("autodom:job-updated", it) }
                    }
                    else -> resolvePageRpc(wv, rpcId, null, "null")
                }
            }
        }

        @JavascriptInterface
        fun hudAction(token: String, action: String, payloadJson: String) {
            uiHandler.post {
                val tab = tabs[tabId] ?: return@post
                if (tab.hudToken != token) return@post
                val payload = try { JSONObject(payloadJson) } catch (_: Exception) { JSONObject() }

                when (action) {
                    "stopJob" -> emergencyStop(tab.id)
                    "confirmSubmit" -> {
                        val rpcId = tab.submitGuardRpcId ?: return@post
                        tab.submitGuardRpcId = null
                        tab.activeJobId?.let { jobId ->
                            jobStore.setStatus(jobId, "running", active = true, currentStep = "Submitting…", logMessage = "Approved via HUD")
                            renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                            emitStateUpdate()
                        }
                        tab.webView?.let { wv -> resolvePageRpc(wv, rpcId, null, JSONObject.quote("proceed")) }
                    }
                    "xraySelect" -> {
                        sendToShell("autodom:xray-selected", payload)
                    }
                    "hideElement" -> {
                        val sel = payload.optString("selector", "").trim()
                        if (sel.isNotEmpty() && !tab.hiddenSelectors.contains(sel)) {
                            tab.hiddenSelectors.add(sel)
                            emitStateUpdate()
                        }
                    }
                    "clearHiddenElements" -> {
                        tab.hiddenSelectors.clear()
                        emitStateUpdate()
                    }
                    "distractionPickerClosed" -> {
                        emitStateUpdate()
                    }
                    "copyText" -> {
                        val txt = payload.optString("text", "")
                        if (txt.isNotEmpty()) {
                            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cm.setPrimaryClip(ClipData.newPlainText("ArianFlow", txt))
                            sendToShell("autodom:toast", JSONObject().put("message", "Copied selector"))
                        }
                    }
                    "scrollPosition" -> {
                        tab.lastScrollX = maxOf(0, payload.optInt("scrollX", tab.webView?.scrollX ?: 0))
                        tab.lastScrollY = maxOf(0, payload.optInt("scrollY", tab.webView?.scrollY ?: 0))
                        if (!tab.isPrivate) persistSessionState()
                    }
                    "injectedUiChanged" -> {
                        tab.hasInjectedBottomUi = payload.optBoolean("hasInteractiveBottomUi", false)
                        if (tab.hasInjectedBottomUi && chromeAutoHidden) {
                            chromeAutoHidden = false
                            syncChromePillForTab(tab)
                            updateLayoutBounds(animateChrome = true)
                        }
                        if (tab.id == activeTabId) emitStateUpdate()
                    }
                    "scrollChrome" -> {
                        if (!immersiveMode && !drawerOpen && !overlayOpen) {
                            val nextHidden = if (tab.hasInjectedBottomUi) false else payload.optBoolean("hidden", false)
                            if (nextHidden != chromeAutoHidden) {
                                chromeAutoHidden = nextHidden
                                syncChromePillForTab(tab)
                                updateLayoutBounds(animateChrome = true)
                                emitStateUpdate()
                            }
                        }
                    }
                    "exitImmersive", "revealChrome" -> {
                        immersiveMode = false
                        chromeAutoHidden = false
                        syncChromePillForTab(tab)
                        updateLayoutBounds(animateChrome = true)
                        emitStateUpdate()
                    }
                    "pauseJob" -> {
                        val jobId = tab.activeJobId ?: return@post
                        tab.webView?.evaluateJavascript("globalThis.__autodomPauseSignal = true;", null)
                        val j = jobStore.setStatus(jobId, "paused", active = true, currentStep = "Paused", logMessage = "Paused via HUD")
                        renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                        emitStateUpdate()
                        j?.let { sendToShell("autodom:job-updated", it) }
                    }
                    "resumeJob" -> {
                        val jobId = tab.activeJobId ?: return@post
                        tab.webView?.evaluateJavascript("globalThis.__autodomPauseSignal = false;", null)
                        if (tab.executingJob) {
                            val j = jobStore.setStatus(jobId, "running", active = true, currentStep = "Resumed…")
                            renderPageHud(tab, jobStore.getHudSnapshot(jobId))
                            emitStateUpdate()
                            j?.let { sendToShell("autodom:job-updated", it) }
                        } else {
                            executeTabJob(tab.id, jobId)
                        }
                    }
                    "autofillCredential" -> {
                        val id = payload.optString("id")
                        val all = vaultStore.listCredentials()
                        for (i in 0 until all.length()) {
                            val c = all.getJSONObject(i)
                            if (c.optString("id") == id) {
                                fillTabCredential(tab, c)
                                break
                            }
                        }
                    }
                }
            }
        }
    }
}
