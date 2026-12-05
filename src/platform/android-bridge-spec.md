# Android APK Packaging Guide & Host Bridge Contract

AutoDOM Browser keeps all core automation logic and UI completely free of Node/Electron runtime dependencies so the tested application can be wrapped into an Android APK using an Android `WebView` host (native Kotlin shell or Capacitor + custom `WebView` plugin).

## Portable Modules (Shared Verbatim Across Desktop & Android)

All assets staged by `npm run prepare:mobile` into `dist/mobile-assets/`:

- `core/distiller.js` — DOM Distiller (`window.__AutoDomDistiller.distillDocument`)
- `core/prompt-builder.js` — Compact JSON Blueprint & AI prompt builder (`window.__AutoDomPromptBuilder`)
- `core/runtime-bridge.js` — Framework-safe setters, CSV/TSV parser, Dry-Run interceptor, `executeScript`
- `core/overlay.js` — Shadow DOM X-Ray, Dry-Run highlights, and Floating HUD
- `core/storage-adapter.js` — Pluggable storage (`localStorage` / Android bridge / Node `fs`)
- `core/job-store.js` & `core/recipe-store.js` — Reload-persistent checkpoint & `.autodom.json` stores
- `renderer/` — Mobile-responsive Browser Chrome + Bottom-Sheet Automation Drawer

## Required Android Host Wiring (Kotlin / Java)

1. **Shell WebView** loads `file:///android_asset/autodom/renderer/index.html` and registers `@JavascriptInterface` object `__autodomAndroidHost` with `invoke(reqId: Int, method: String, payloadJson: String)`.
   - Responses resolve via `shellWebView.evaluateJavascript("window.__autodomOnHostResponse($reqId, $errJson, $resultJson)", null)`.
   - State/job push events emit via `shellWebView.evaluateJavascript("window.__autodomOnHostEvent('$channel', $dataJson)", null)`.
2. **Page WebView(s)** (one `android.webkit.WebView` per tab, with `settings.javaScriptEnabled = true`, `domStorageEnabled = true`) browse external websites directly (avoiding `X-Frame-Options` iframe blocks).
   - Inject `core/distiller.js`, `core/runtime-bridge.js`, `core/overlay.js`, and a small `@JavascriptInterface` shim exposing `window.__autodomNativeBridge = { rpc, hudAction }` inside `WebViewClient.onPageFinished`.
   - On `onPageFinished(view, url)`, query `JobStore.findActiveJobForTabAndUrl(tabId, url)` and auto-resume any active persistent job.
   - Intercept Android hardware Back / Volume-or-Banner Stop button -> call `emergencyStop()` (`globalThis.__autodomAbortSignal = true` + `JobStore.stopAllActiveForTab`).
3. **File Import/Export**:
   - `platform-bridge.js` already checks `supportsNativeFilePicker = false` on Android and automatically falls back to browser `<input type="file">` import and Blob download for `.autodom.json` export.
