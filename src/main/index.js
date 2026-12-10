'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  clipboard,
  dialog,
  session,
  safeStorage,
  shell,
} = require('electron');

if (process.env.AUTODOM_DATA_DIR) {
  app.setPath('userData', process.env.AUTODOM_DATA_DIR);
}

const { buildCompactBlueprint, buildAiPrompt } = require('../core/prompt-builder');
const { getDemoPreset: buildDemoPreset } = require('../core/presets');
const { JobStore } = require('../core/job-store');
const { RecipeStore } = require('../core/recipe-store');
const { VaultStore } = require('../core/vault-store');
const { BrowserDataStore } = require('../core/browser-data-store');
const { SessionStore } = require('../core/session-store');
const { shouldBlockRequest, isThirdPartyRequest, recordBlockedRequestForTab } = require('../core/content-blocker');
const { canonicalizeDownloadKey, classifyDownloadableResource } = require('../core/download-utils');
const { resolveCustomSchemeNavigation } = require('../core/url-scheme-utils');
const { DownloadEngine } = require('./download-engine');
const { startDemoServer } = require('./demo-server');

const DISTILLER_SOURCE = fs.readFileSync(path.join(__dirname, '../core/distiller.js'), 'utf8');
const RUNTIME_SOURCE = fs.readFileSync(path.join(__dirname, '../core/runtime-bridge.js'), 'utf8');
const OVERLAY_SOURCE = fs.readFileSync(path.join(__dirname, '../core/overlay.js'), 'utf8');
const AUTOFILL_SOURCE = fs.readFileSync(path.join(__dirname, '../core/autofill.js'), 'utf8');
const VIEWPORT_FIT_SOURCE = fs.readFileSync(path.join(__dirname, '../core/viewport-fit.js'), 'utf8');
const DOWNLOAD_UTILS_SOURCE = fs.readFileSync(path.join(__dirname, '../core/download-utils.js'), 'utf8');
const CONTENT_BLOCKER_SOURCE = fs.readFileSync(path.join(__dirname, '../core/content-blocker.js'), 'utf8');

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
let DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let chromeHeight = 86;
let bottomInset = 0;
let overlayOpen = false;
let immersiveMode = false;
let htmlFullscreen = false;
let chromeAutoHidden = false;

const IS_E2E_MODE = process.env.AUTODOM_E2E === '1';
const START_PAGE_URL = pathToFileURL(path.join(__dirname, '../renderer/start.html')).href;
const IDLE_TAB_SLEEP_MS = 10 * 60 * 1000;
let tabSleepTimer = null;

let mainWindow = null;
let demoServer = null;
let jobStore = null;
let recipeStore = null;
let vaultStore = null;
let browserDataStore = null;
let sessionStore = null;
let downloadEngine = null;

const tabs = new Map();
const pageFilesByTab = new Map(); // tabId -> Map<canonicalKey, detectedItem>
const redirectAliasesByTab = new Map(); // tabId -> Map<normUrl, targetKey>
let tabOrder = [];
let closedTabs = [];
const configuredSessions = new Set();
let activeTabId = null;
let drawerOpen = true;
let drawerWidth = 450;
let drawerSnap = 'half';
let pendingSaveCredential = null;

function getThemeBgColor(mode) {
  if (mode === 'amoled') return '#000000';
  if (mode === 'dark') return '#12141a';
  return '#ffffff';
}

function getAppTheme() {
  return browserDataStore ? browserDataStore.getAppTheme() : 'off';
}

function appendThemeQueryIfStartUrl(rawUrl) {
  if (!isStartPageUrl(rawUrl)) return rawUrl;
  const u = String(rawUrl || '').trim();
  if (!u || u === 'autodom://home' || u === 'autodom://start' || u.startsWith(START_PAGE_URL)) {
    const t = getAppTheme();
    return t === 'dark' || t === 'amoled' ? `${START_PAGE_URL}?theme=${t}` : START_PAGE_URL;
  }
  return rawUrl;
}

function syncAppWindowTheme() {
  const bg = getThemeBgColor(getAppTheme());
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.setBackgroundColor(bg); } catch { /* ignore */ }
  }
  for (const tab of tabs.values()) {
    if (tab && tab.view && !tab.view.webContents.isDestroyed() && typeof tab.view.setBackgroundColor === 'function') {
      try { tab.view.setBackgroundColor(getThemeBgColor(getTabDarkMode(tab))); } catch { /* ignore */ }
    }
  }
}

function getDefaultHomeUrl() {
  return IS_E2E_MODE && demoServer ? demoServer.baseUrl : appendThemeQueryIfStartUrl(START_PAGE_URL);
}

function isStartPageUrl(raw) {
  const u = String(raw || '').trim();
  if (!u || u === 'autodom://home' || u === 'autodom://start') return true;
  if (u === START_PAGE_URL || u.startsWith(`${START_PAGE_URL}?`) || u.startsWith(`${START_PAGE_URL}#`)) return true;
  return /^file:.*\/renderer\/start\.html(\?|#|$)/i.test(u);
}

function persistSessionState() {
  if (!sessionStore) return;
  const orderedTabs = tabOrder
    .map((id) => tabs.get(id))
    .filter((t) => t && !t.isPrivate)
    .map((t) => ({
      id: t.id,
      url: t.url,
      title: t.title,
      desktopMode: t.desktopMode,
      scrollX: t.scrollX || 0,
      scrollY: t.scrollY || 0,
      activeJobId: t.activeJobId || null,
    }));
  const activeIsPublic = activeTabId && tabs.get(activeTabId) && !tabs.get(activeTabId).isPrivate;
  sessionStore.save({
    tabs: orderedTabs,
    activeTabId: activeIsPublic ? activeTabId : (orderedTabs[orderedTabs.length - 1]?.id || null),
    closedTabs,
  });
}

function normalizeNavigationUrl(rawInput, homeUrl) {
  const input = String(rawInput || '').trim();
  const resolvedHome = homeUrl || getDefaultHomeUrl();
  if (!input || input === 'autodom://home' || input === 'autodom://start') return resolvedHome;
  if (IS_E2E_MODE && demoServer) {
    if (input === 'autodom://marks') return `${demoServer.baseUrl}/portal/marks`;
    if (input === 'autodom://spa') return `${demoServer.baseUrl}/portal/spa-form`;
  }
  if (/^(https?|file):\/\//i.test(input)) return input;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(input)) {
    return `http://${input}`;
  }
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(input)) {
    return `https://${input}`;
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(input)}`;
}

function sendToShell(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function getTabSiteDarkOverride(tab) {
  if (!tab) return 'auto';
  if (tab.isPrivate) return ['off', 'dark', 'amoled'].includes(tab.privateDarkMode) ? tab.privateDarkMode : 'auto';
  const sh = browserDataStore ? browserDataStore.getShieldsForOrigin(tab.url) : null;
  return (sh && sh.siteDarkMode) || 'auto';
}

function getTabDarkMode(tab) {
  const ds = browserDataStore ? browserDataStore.getDefaultShields() : null;
  const effectiveTheme = ds && ds.darkenPages === false ? 'off' : getAppTheme();
  if (!tab) return effectiveTheme;
  if (tab.isPrivate) {
    return ['off', 'dark', 'amoled'].includes(tab.privateDarkMode) ? tab.privateDarkMode : effectiveTheme;
  }
  const sh = browserDataStore ? browserDataStore.getShieldsForOrigin(tab.url) : null;
  return (sh && sh.darkMode) || effectiveTheme;
}

function getShellState() {
  const activeTab = activeTabId ? tabs.get(activeTabId) : null;
  const tabSummaries = tabOrder
    .map((id) => tabs.get(id))
    .filter(Boolean)
    .map((t) => ({
      id: t.id,
      title: t.title || 'New Tab',
      url: t.url || '',
      isLoading: Boolean(t.isLoading),
      isSleeping: Boolean(t.isSleeping),
      desktopMode: t.desktopMode,
      isPrivate: Boolean(t.isPrivate),
      canGoBack: Boolean(t.view && !t.view.webContents.isDestroyed() && t.view.webContents.navigationHistory.canGoBack()),
      canGoForward: Boolean(t.view && !t.view.webContents.isDestroyed() && t.view.webContents.navigationHistory.canGoForward()),
      hasActiveJob: Boolean(t.activeJobId && jobStore.getJob(t.activeJobId)?.active),
    }));

  const currentJob = activeTab && activeTab.activeJobId ? jobStore.getJob(activeTab.activeJobId) : null;
  const fallbackJob =
    !currentJob && activeTab ? jobStore.findLatestJobForScope(activeTab.url) : null;

  const siteCreds = activeTab && vaultStore ? vaultStore.findForOrigin(activeTab.url) : [];
  const activeShields = activeTab && browserDataStore ? browserDataStore.getShieldsForOrigin(activeTab.url) : { shieldsEnabled: true };
  const isBookmarked = Boolean(activeTab && browserDataStore && browserDataStore.findBookmarkByUrl(activeTab.url));

  return {
    e2eMode: IS_E2E_MODE,
    homeUrl: getDefaultHomeUrl(),
    appTheme: getAppTheme(),
    drawerOpen,
    drawerWidth,
    drawerSnap,
    immersiveMode,
    chromeAutoHidden,
    closedTabsCount: closedTabs.length,
    activeTabId,
    tabs: tabSummaries,
    activeTab: activeTab
      ? {
          id: activeTab.id,
          url: activeTab.url,
          title: activeTab.title,
          isLoading: Boolean(activeTab.isLoading),
          isSleeping: Boolean(activeTab.isSleeping),
          desktopMode: activeTab.desktopMode,
          isPrivate: Boolean(activeTab.isPrivate),
          xrayVisible: activeTab.xrayVisible,
          lastInspection: activeTab.lastInspection,
          siteCredentialsCount: siteCreds.length,
          blockedCount: activeTab.blockedCount || 0,
          blockedPopupsCount: activeTab.blockedPopupsCount || 0,
          shieldsEnabled: activeShields.shieldsEnabled !== false,
          darkMode: getTabDarkMode(activeTab),
          siteDarkMode: getTabSiteDarkOverride(activeTab),
          hiddenCount: Array.isArray(activeTab.hiddenSelectors) ? activeTab.hiddenSelectors.length : 0,
          isBookmarked,
          hasInjectedBottomUi: Boolean(activeTab.injectedUi && activeTab.injectedUi.hasInteractiveBottomUi),
          pageFiles: getTabPageFiles(activeTab),
          pageFilesCount: getTabPageFiles(activeTab).length,
        }
      : null,
    activeJob: currentJob || fallbackJob,
    pendingSaveCredential: pendingSaveCredential
      ? {
          origin: pendingSaveCredential.origin,
          username: pendingSaveCredential.username,
          label: pendingSaveCredential.label,
        }
      : null,
  };
}

function emitStateUpdate() {
  sendToShell('shell:state-updated', getShellState());
}

let layoutAnimTimer = null;
let lastLayoutBounds = null;
let lastWidthViewportTimer = null;
let shellViewportSize = null;

function layoutActiveTab({ animate = false } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (layoutAnimTimer) {
    clearInterval(layoutAnimTimer);
    layoutAnimTimer = null;
  }
  const prevWidth = lastLayoutBounds ? lastLayoutBounds.width : null;
  const [width, height] = mainWindow.getContentSize();
  const isMobile = width < 768 || (height <= 540 && width <= 1024);
  const hideChromeBars = htmlFullscreen || ((immersiveMode || (isMobile && chromeAutoHidden)) && !drawerOpen && !overlayOpen);
  const effectiveTop = hideChromeBars ? 0 : chromeHeight;
  const effectiveBottom = hideChromeBars ? 0 : (isMobile ? bottomInset : 0);
  const rightMargin = htmlFullscreen || !(!isMobile && drawerOpen) ? 0 : drawerWidth;
  const targetBounds = {
    x: 0,
    y: effectiveTop,
    width: Math.max(120, width - rightMargin),
    height: Math.max(0, height - effectiveTop - effectiveBottom),
  };

  const activeTab = activeTabId ? tabs.get(activeTabId) : null;
  for (const tab of tabs.values()) {
    if (tab.id !== activeTabId && tab.view) {
      tab.view.setVisible(false);
    }
  }
  if (!activeTab || !activeTab.view || activeTab.view.webContents.isDestroyed()) return;

  if (overlayOpen || targetBounds.height < 24) {
    activeTab.view.setVisible(false);
    lastLayoutBounds = { ...targetBounds };
    return;
  }

  activeTab.view.setVisible(true);
  if (
    animate &&
    lastLayoutBounds &&
    lastLayoutBounds.width === targetBounds.width &&
    (lastLayoutBounds.y !== targetBounds.y || lastLayoutBounds.height !== targetBounds.height)
  ) {
    const start = { ...lastLayoutBounds };
    const startAt = Date.now();
    const duration = 150;
    layoutAnimTimer = setInterval(() => {
      if (!mainWindow || mainWindow.isDestroyed() || !activeTab.view || activeTab.view.webContents.isDestroyed()) {
        clearInterval(layoutAnimTimer);
        layoutAnimTimer = null;
        return;
      }
      const rawT = Math.min(1, (Date.now() - startAt) / duration);
      const t = 1 - Math.pow(1 - rawT, 3);
      const cur = {
        x: targetBounds.x,
        y: Math.round(start.y + (targetBounds.y - start.y) * t),
        width: targetBounds.width,
        height: Math.round(start.height + (targetBounds.height - start.height) * t),
      };
      activeTab.view.setBounds(cur);
      lastLayoutBounds = cur;
      if (rawT >= 1) {
        clearInterval(layoutAnimTimer);
        layoutAnimTimer = null;
      }
    }, 16);
  } else {
    activeTab.view.setBounds(targetBounds);
    lastLayoutBounds = { ...targetBounds };
  }

  if (prevWidth !== null && prevWidth !== targetBounds.width) {
    if (lastWidthViewportTimer) clearTimeout(lastWidthViewportTimer);
    lastWidthViewportTimer = setTimeout(() => {
      lastWidthViewportTimer = null;
      const cur = activeTabId ? tabs.get(activeTabId) : null;
      if (cur) applyViewportMode(cur);
    }, 80);
  }
}

function isCompactWindowSize(width, height) {
  return width < 768 || (height <= 540 && width <= 1024);
}

async function syncChromePillForTab(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  const hudToken = tab.hudToken || crypto.randomUUID();
  tab.hudToken = hudToken;
  const [winWidth, winHeight] = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentSize() : [1440, 900];
  const showAutoHiddenPill = !immersiveMode && isCompactWindowSize(winWidth, winHeight) && chromeAutoHidden && !drawerOpen && !overlayOpen;
  try {
    await wc.executeJavaScript(`
      (() => {
        if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
        globalThis.__autodomHudCallback = (action, payload) => {
          if (window.__autodomNativeBridge) {
            return window.__autodomNativeBridge.hudAction(${JSON.stringify(hudToken)}, action, payload);
          }
        };
        if (globalThis.__AutoDomOverlay.attachScrollChromeWatcher) {
          globalThis.__AutoDomOverlay.attachScrollChromeWatcher(document);
        }
        if (globalThis.__AutoDomOverlay.renderChromeControlPill) {
          globalThis.__AutoDomOverlay.renderChromeControlPill(
            { immersive: ${JSON.stringify(immersiveMode)}, autoHidden: ${JSON.stringify(showAutoHiddenPill)} },
            document
          );
        }
      })();
    `);
  } catch {
    // ignore mid-navigation
  }
}

function getHeaderCI(headers, name) {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) {
      return Array.isArray(v) ? v[0] || '' : String(v || '');
    }
  }
  return '';
}

function getTabPageFilesMap(tabId) {
  if (!tabId) return null;
  let m = pageFilesByTab.get(tabId);
  if (!m) {
    m = new Map();
    pageFilesByTab.set(tabId, m);
  }
  return m;
}

function getTabRedirectMap(tabId) {
  if (!tabId) return null;
  let m = redirectAliasesByTab.get(tabId);
  if (!m) {
    m = new Map();
    redirectAliasesByTab.set(tabId, m);
  }
  return m;
}

function clearTabPageFiles(tabId) {
  if (!tabId) return;
  pageFilesByTab.delete(tabId);
  redirectAliasesByTab.delete(tabId);
}

function canonicalPageFileKey(tabId, rawUrl) {
  const aliases = tabId ? redirectAliasesByTab.get(tabId) : null;
  return canonicalizeDownloadKey(rawUrl, aliases);
}

async function resolveSessionCookieString(partitionName, url) {
  if (!partitionName || !url || !/^https?:/i.test(url)) return '';
  try {
    const sess = session.fromPartition(partitionName);
    const cookies = await sess.cookies.get({ url });
    return cookies && cookies.length ? cookies.map((c) => `${c.name}=${c.value}`).join('; ') : '';
  } catch {
    return '';
  }
}

function upsertTabPageFile(tab, item, emitIfNew = false) {
  if (!tab || !item || !item.url) return null;
  const store = getTabPageFilesMap(tab.id);
  const aliases = getTabRedirectMap(tab.id);
  const rawUrl = String(item.url).trim();
  const key = item.canonicalKey
    ? canonicalizeDownloadKey(item.canonicalKey, aliases)
    : canonicalPageFileKey(tab.id, rawUrl);
  if (!key) return null;

  const prev = store.get(key);
  const sizeBytes = Number(item.sizeBytes ?? item.size ?? (prev && (prev.sizeBytes || prev.size))) || 0;
  const ua = item.userAgent || (prev && prev.userAgent) || (tab.desktopMode ? DESKTOP_UA : MOBILE_UA);
  const referer = item.referer || (prev && prev.referer) || tab.url || '';
  const isGeneric = (n) => /^portal[-_]file(?:\.[^.]+)?$/i.test(String(n || '').trim());
  const incomingName = String(item.filename || '').trim();
  const prevName = String((prev && prev.filename) || '').trim();
  const resolvedName =
    prevName && !isGeneric(prevName) && (!incomingName || isGeneric(incomingName))
      ? prevName
      : incomingName || prevName || 'portal-file';
  const resolvedLabel =
    prevName && !isGeneric(prevName) && (!incomingName || isGeneric(incomingName))
      ? (prev && prev.label) || prevName
      : item.label || resolvedName;
  const resolvedAcceptRanges =
    item.acceptRanges !== undefined && item.acceptRanges !== null
      ? Boolean(item.acceptRanges)
      : prev && prev.acceptRanges !== undefined && prev.acceptRanges !== null
      ? Boolean(prev.acceptRanges)
      : null;
  const merged = {
    tabId: tab.id,
    canonicalKey: key,
    url: rawUrl,
    filename: resolvedName,
    ext: item.ext || (prev && prev.ext) || 'bin',
    kind: item.kind || (prev && prev.kind) || 'document',
    mimeType: item.mimeType || (prev && prev.mimeType) || '',
    sizeBytes,
    size: sizeBytes,
    acceptRanges: resolvedAcceptRanges,
    source: item.source || (prev && prev.source) || 'page',
    label: resolvedLabel,
    cookies: item.cookies || item.cookie || (prev && prev.cookies) || '',
    referer,
    userAgent: ua,
    dataUrl: item.dataUrl || (prev && prev.dataUrl) || '',
    thumbnailUrl: item.thumbnailUrl || (prev && prev.thumbnailUrl) || '',
  };

  store.set(key, merged);
  if (!merged.cookies && /^https?:/i.test(merged.url) && !tab.isPrivate) {
    resolveSessionCookieString(tab.partition, merged.url).then((cookieStr) => {
      if (cookieStr) {
        const cur = store.get(key);
        if (cur && !cur.cookies) cur.cookies = cookieStr;
      }
    });
  }
  if (!prev && emitIfNew && tab.id === activeTabId) {
    emitStateUpdate();
  }
  return merged;
}

function getTabPageFiles(tabOrId) {
  const tabId = typeof tabOrId === 'string' ? tabOrId : tabOrId && tabOrId.id;
  if (!tabId) return [];
  const store = pageFilesByTab.get(tabId);
  return store ? Array.from(store.values()) : [];
}

async function installPageFileHooksForTab(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const token = tab.pageFileToken || crypto.randomUUID();
  tab.pageFileToken = token;
  const frames = tab.view.webContents.mainFrame.framesInSubtree;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    if (i > 0) continue; // preload bridge only exposes on main frame; execute hooks cleanly
    try {
      await frame.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomDownloadUtils) { ${DOWNLOAD_UTILS_SOURCE} }
          if (typeof globalThis.__AutoDomDownloadUtils.installPageFileCaptureHooks === 'function') {
            globalThis.__AutoDomDownloadUtils.installPageFileCaptureHooks(window, (item) => {
              if (window.__autodomNativeBridge && typeof window.__autodomNativeBridge.pageFileDetected === 'function') {
                window.__autodomNativeBridge.pageFileDetected(${JSON.stringify(token)}, item).catch(() => {});
              }
            });
          }
          return true;
        })();
      `);
    } catch {
      // ignore mid-navigation
    }
  }
}

async function scanTabPageFiles(tabId) {
  const tab = tabs.get(tabId);
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return [];
  try {
    await installPageFileHooksForTab(tab);
    const frames = tab.view.webContents.mainFrame.framesInSubtree;
    for (const frame of frames) {
      try {
        const list = await frame.executeJavaScript(`
          (() => {
            if (!globalThis.__AutoDomDownloadUtils) { ${DOWNLOAD_UTILS_SOURCE} }
            return globalThis.__AutoDomDownloadUtils.extractPageFilesFromDocument(document, location.href);
          })();
        `);
        if (Array.isArray(list)) {
          for (const item of list) {
            upsertTabPageFile(tab, item, false);
          }
        }
      } catch {
        // ignore restricted frame
      }
    }
  } catch {
    // ignore mid-navigation
  }
  return getTabPageFiles(tab.id);
}

async function syncShieldsCosmetic(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const shields = browserDataStore ? browserDataStore.getShieldsForOrigin(tab.url) : null;
  const enableBlock = Boolean(!shields || (shields.shieldsEnabled && shields.blockAdsTrackers));
  try {
    await tab.view.webContents.executeJavaScript(`
      (() => {
        let styleEl = document.getElementById('__autodom-shields-cosmetic');
        if (${enableBlock}) {
          if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = '__autodom-shields-cosmetic';
            styleEl.textContent = 'ins.adsbygoogle, [id^="google_ads_"], [id^="div-gpt-ad"], [data-ad-slot], [data-ad-client], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"] { display: none !important; }';
            (document.head || document.documentElement).appendChild(styleEl);
          }
        } else if (styleEl) {
          styleEl.remove();
        }
      })();
    `);
  } catch {
    // ignore mid-navigation
  }
}

function findTabByWebContentsId(webContentsId) {
  for (const tab of tabs.values()) {
    if (tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.id === webContentsId) {
      return tab;
    }
  }
  return null;
}

function configureSession(partitionName) {
  if (configuredSessions.has(partitionName)) return;
  configuredSessions.add(partitionName);

  const sess = session.fromPartition(partitionName);
  if (DESKTOP_UA) sess.setUserAgent(DESKTOP_UA);

  sess.webRequest.onBeforeRequest((details, callback) => {
    const tab = details.webContentsId ? findTabByWebContentsId(details.webContentsId) : null;
    const firstParty = tab ? tab.url : details.referrer || '';
    const shields = browserDataStore ? browserDataStore.getShieldsForOrigin(firstParty) : null;
    const check = shouldBlockRequest(details.url, firstParty, shields, details.resourceType);
    if (check.blocked) {
      if (tab && recordBlockedRequestForTab(tab, details.url)) {
        emitStateUpdate();
      }
      callback({ cancel: true });
      return;
    }
    callback({});
  });

  sess.webRequest.onBeforeSendHeaders((details, callback) => {
    const tab = details.webContentsId ? findTabByWebContentsId(details.webContentsId) : null;
    const firstParty = tab ? tab.url : details.referrer || '';
    const shields = browserDataStore ? browserDataStore.getShieldsForOrigin(firstParty) : null;
    if (shields && shields.shieldsEnabled && shields.isolateThirdParty && isThirdPartyRequest(details.url, firstParty)) {
      const headers = { ...details.requestHeaders };
      delete headers.Cookie;
      delete headers.cookie;
      callback({ requestHeaders: headers });
      return;
    }
    callback({ requestHeaders: details.requestHeaders });
  });

  sess.webRequest.onBeforeRedirect((details) => {
    const tab = details.webContentsId ? findTabByWebContentsId(details.webContentsId) : null;
    if (!tab || !details.url || !details.redirectURL) return;
    const aliases = getTabRedirectMap(tab.id);
    const store = getTabPageFilesMap(tab.id);
    const fromKey = canonicalPageFileKey(tab.id, details.url);
    const toKey = canonicalPageFileKey(tab.id, details.redirectURL);
    if (fromKey && toKey && fromKey !== toKey) {
      aliases.set(fromKey, toKey);
      const oldEntry = store.get(fromKey);
      if (oldEntry) {
        store.delete(fromKey);
        const existingDest = store.get(toKey);
        store.set(toKey, {
          ...(existingDest || {}),
          ...oldEntry,
          url: details.redirectURL,
          canonicalKey: toKey,
        });
      }
    }
  });

  sess.webRequest.onHeadersReceived((details, callback) => {
    const tab = details.webContentsId ? findTabByWebContentsId(details.webContentsId) : null;
    const firstParty = tab ? tab.url : details.referrer || '';
    const shields = browserDataStore ? browserDataStore.getShieldsForOrigin(firstParty) : null;

    if (tab && details.statusCode >= 200 && details.statusCode < 400) {
      const mimeType = getHeaderCI(details.responseHeaders, 'content-type').split(';')[0].trim();
      const contentDisposition = getHeaderCI(details.responseHeaders, 'content-disposition');
      const contentLength = Number(getHeaderCI(details.responseHeaders, 'content-length')) || 0;
      const acceptRanges = /bytes/i.test(getHeaderCI(details.responseHeaders, 'accept-ranges'));
      const meta = classifyDownloadableResource({
        url: details.url,
        mimeType,
        contentDisposition,
      });
      if (meta.downloadable) {
        upsertTabPageFile(
          tab,
          {
            url: details.url,
            filename: meta.filename,
            ext: meta.ext,
            kind: meta.kind,
            mimeType: meta.mimeType || mimeType,
            sizeBytes: contentLength,
            size: contentLength,
            acceptRanges,
            source: 'network',
            label: meta.filename,
            referer: firstParty,
            userAgent: tab.desktopMode ? DESKTOP_UA : MOBILE_UA,
          },
          true
        );
      }
    }

    if (shields && shields.shieldsEnabled && shields.isolateThirdParty && isThirdPartyRequest(details.url, firstParty)) {
      const headers = { ...details.responseHeaders };
      delete headers['set-cookie'];
      delete headers['Set-Cookie'];
      callback({ responseHeaders: headers });
      return;
    }
    callback({ responseHeaders: details.responseHeaders });
  });

  sess.on('will-download', (event, item, webContents) => {
    if (!browserDataStore) return;
    const url = item.getURL() || '';
    const filename = item.getFilename() || 'download';

    // Let blob:/data: client exports (such as .autodom.json) proceed via Chromium's native writer
    if (!url || /^(blob|data):/i.test(url) || !downloadEngine) {
      const downloadsDir = app.getPath('downloads');
      const targetPath = path.join(downloadsDir, filename);
      try {
        item.setSavePath(targetPath);
      } catch {
        // fallback to Electron default
      }
      const rec = browserDataStore.addDownload({
        filename,
        url,
        mimeType: item.getMimeType(),
        totalBytes: item.getTotalBytes(),
        receivedBytes: item.getReceivedBytes(),
        savePath: targetPath,
        state: 'in_progress',
      });
      sendToShell('browser:downloads-updated', browserDataStore.listDownloads());
      item.on('updated', (_ev, state) => {
        browserDataStore.updateDownload(rec.id, {
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          state: state === 'interrupted' ? 'interrupted' : 'in_progress',
        });
        sendToShell('browser:downloads-updated', browserDataStore.listDownloads());
      });
      item.once('done', (_ev, state) => {
        browserDataStore.updateDownload(rec.id, {
          receivedBytes: item.getReceivedBytes(),
          totalBytes: item.getTotalBytes(),
          savePath: item.getSavePath() || targetPath,
          state: state === 'completed' ? 'completed' : 'interrupted',
        });
        sendToShell('browser:downloads-updated', browserDataStore.listDownloads());
        if (state === 'completed') {
          sendToShell('autodom:toast', { message: `Downloaded ${filename}` });
        }
      });
      return;
    }

    // Intercept HTTP/HTTPS WebView downloads with Cookie + Referer + UA download engine
    event.preventDefault();
    const wcId = webContents && !webContents.isDestroyed() ? webContents.id : null;
    const tab = (wcId && findTabByWebContentsId(wcId)) || tabs.get(activeTabId) || null;
    const referer = (tab && tab.url) || '';
    const ua = tab ? (tab.desktopMode ? DESKTOP_UA : MOBILE_UA) : DESKTOP_UA;
    if (tab) {
      const meta = classifyDownloadableResource({
        url,
        mimeType: item.getMimeType() || '',
        filenameHint: filename,
        forceAttachment: true,
      });
      upsertTabPageFile(
        tab,
        {
          url,
          filename: filename || meta.filename || 'download',
          ext: meta.ext || 'bin',
          kind: meta.kind || 'attachment',
          mimeType: item.getMimeType() || meta.mimeType || '',
          sizeBytes: item.getTotalBytes() || 0,
          source: 'network',
          label: filename || meta.filename || 'download',
          referer,
          userAgent: ua,
        },
        true
      );
    }
    const storedItem = tab
      ? getTabPageFiles(tab.id).find((f) => canonicalPageFileKey(tab.id, f.url) === canonicalPageFileKey(tab.id, url))
      : null;
    downloadEngine
      .enqueue({
        url,
        filename,
        mimeType: item.getMimeType() || '',
        referer,
        cookie: (storedItem && storedItem.cookies) || '',
        userAgent: ua,
        sizeBytes: (storedItem && storedItem.sizeBytes) || item.getTotalBytes() || 0,
        acceptRanges: storedItem ? storedItem.acceptRanges : undefined,
        isPrivate: Boolean(tab && tab.isPrivate),
        partition: partitionName,
      })
      .catch(() => {});
  });
}

async function syncHiddenElements(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const list = Array.isArray(tab.hiddenSelectors) ? tab.hiddenSelectors : [];
  try {
    await tab.view.webContents.executeJavaScript(`
      (() => {
        if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
        return globalThis.__AutoDomOverlay.applyHiddenSelectors(${JSON.stringify(list)}, document, false);
      })();
    `);
  } catch {
    // ignore mid-navigation
  }
}

async function applyViewportMode(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  const [winWidth, winHeight] = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentSize() : [1440, 900];
  const isCompactWin = isCompactWindowSize(winWidth, winHeight);
  const boundsW = tab.view && typeof tab.view.getBounds === 'function' ? tab.view.getBounds().width : 0;
  const targetW = boundsW > 0 ? boundsW : winWidth;
  const darkMode = getTabDarkMode(tab);
  if (typeof tab.view.setBackgroundColor === 'function') {
    try { tab.view.setBackgroundColor(getThemeBgColor(darkMode)); } catch { /* ignore */ }
  }
  const isStart = isStartPageUrl(tab.url);
  const darkExpr = isStart
    ? `if (typeof window.__autodomSetStartTheme === 'function') window.__autodomSetStartTheme(${JSON.stringify(darkMode)}); if (globalThis.__AutoDomViewportFit) globalThis.__AutoDomViewportFit.applyForceDark(document, 'off');`
    : `globalThis.__AutoDomViewportFit.applyForceDark(document, ${JSON.stringify(darkMode)});`;
  try {
    if (!tab.desktopMode) {
      const forceFit = Boolean(tab.forceFitMobile);
      await wc.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomViewportFit) { ${VIEWPORT_FIT_SOURCE} }
          const r = globalThis.__AutoDomViewportFit.applyFitMobile(document, { viewportWidth: ${JSON.stringify(targetW)}, force: ${JSON.stringify(forceFit)} });
          ${darkExpr}
          return r;
        })();
      `);
    } else if (isCompactWin) {
      await wc.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomViewportFit) { ${VIEWPORT_FIT_SOURCE} }
          const r = globalThis.__AutoDomViewportFit.applyDesktopViewport(document, 1280);
          ${darkExpr}
          return r;
        })();
      `);
    } else {
      await wc.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomViewportFit) { ${VIEWPORT_FIT_SOURCE} }
          const r = globalThis.__AutoDomViewportFit.removeFitMobile(document);
          ${darkExpr}
          return r;
        })();
      `);
    }
  } catch {
    // ignore mid-navigation
  }
}

async function ensureInjected(webContents, options = {}) {
  const { includeDistiller = true, includeRuntime = true, includeOverlay = true } = options;
  const frames = webContents.mainFrame.framesInSubtree;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    try {
      if (includeDistiller) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomContentBlocker) { ${CONTENT_BLOCKER_SOURCE} } if (!globalThis.__AutoDomDistiller) { ${DISTILLER_SOURCE} } true;`
        );
      }
      if (includeRuntime && i === 0) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomRuntime) { ${RUNTIME_SOURCE} } true;`
        );
      } else if (includeRuntime && i > 0) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomRuntime) { ${RUNTIME_SOURCE} } true;`
        );
      }
      if (includeOverlay && i === 0) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} } true;`
        );
      }
    } catch {
      // Frame may be navigating or unreachable
    }
  }
}

async function renderPageHud(tab, hudState) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return;
  try {
    await ensureInjected(tab.view.webContents, {
      includeDistiller: false,
      includeRuntime: false,
      includeOverlay: true,
    });
    const token = tab.hudToken || crypto.randomUUID();
    tab.hudToken = token;
    await tab.view.webContents.executeJavaScript(`
      (() => {
        globalThis.__autodomHudCallback = (action, payload) => {
          if (window.__autodomNativeBridge) {
            return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
          }
        };
        if (globalThis.__AutoDomOverlay) {
          globalThis.__AutoDomOverlay.renderHud(${JSON.stringify(hudState)}, document);
        }
      })();
    `);
  } catch {
    // Ignore if page is currently mid-navigation
  }
}

function scheduleJobResume(tab, jobId, delayMs = 280) {
  if (tab.resumeTimer) {
    clearTimeout(tab.resumeTimer);
    tab.resumeTimer = null;
  }
  tab.pendingResumeJobId = null;
  tab.resumeTimer = setTimeout(() => {
    tab.resumeTimer = null;
    const latest = jobStore.getJob(jobId);
    if (latest && latest.active && !tab.executingJob && !(tab.activeRun && tab.activeRun.aborted)) {
      executeTabJob(tab.id, jobId);
    }
  }, delayMs);
}

async function inspectTab(tabId, opts = {}) {
  const tab = tabs.get(tabId);
  if (!tab) throw new Error('Tab not found');
  if (tab.isSleeping || !tab.view) wakeTab(tab);

  const wc = tab.view.webContents;
  await ensureInjected(wc, { includeDistiller: true, includeRuntime: false, includeOverlay: true });

  const shields = browserDataStore ? browserDataStore.getShieldsForOrigin(tab.url) : null;
  const stripAdsTrackers = Boolean(!shields || (shields.shieldsEnabled && shields.blockAdsTrackers));

  const frames = wc.mainFrame.framesInSubtree;
  const frameResults = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    try {
      const res = await frame.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomDistiller) return null;
          return globalThis.__AutoDomDistiller.distillDocument(document, {
            url: location.href,
            stripAdsTrackers: ${JSON.stringify(stripAdsTrackers)}
          });
        })();
      `);
      if (res) {
        res.frameIndex = i;
        res.isMainFrame = i === 0;
        res.frameName = frame.name || '';
        res.frameUrl = frame.url || res.url || '';
        frameResults.push(res);
      }
    } catch {
      // Skip restricted/closed frame
    }
  }

  const compactBlueprint = buildCompactBlueprint(frameResults);
  const inspection = {
    url: tab.url,
    title: tab.title,
    inspectedAt: new Date().toISOString(),
    frames: frameResults,
    compactBlueprint,
  };

  tab.lastInspection = inspection;
  if (opts.showXRay !== false) {
    tab.xrayVisible = true;
    const mainFrame = frameResults.find((f) => f.isMainFrame) || frameResults[0];
    if (mainFrame) {
      const token = tab.hudToken || crypto.randomUUID();
      tab.hudToken = token;
      await wc.executeJavaScript(`
        (() => {
          globalThis.__autodomHudCallback = (action, payload) => {
            if (window.__autodomNativeBridge) {
              return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
            }
          };
          if (globalThis.__AutoDomOverlay) {
            globalThis.__AutoDomOverlay.renderXRay(
              ${JSON.stringify(mainFrame.fields)},
              ${JSON.stringify(mainFrame.tables)},
              document
            );
          }
        })();
      `);
    }
  }

  emitStateUpdate();
  return inspection;
}

async function toggleXRay(tabId, show) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  tab.xrayVisible = Boolean(show);
  if (!tab.xrayVisible) {
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      try {
        await tab.view.webContents.executeJavaScript(
          `if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);`
        );
      } catch {
        // ignore
      }
    }
    emitStateUpdate();
  } else {
    await inspectTab(tabId, { showXRay: true });
  }
}

async function runDryRun(tabId, { script, rawData, submitGuard = true }) {
  const tab = tabs.get(tabId);
  if (!tab) throw new Error('Tab not found');
  if (tab.isSleeping || !tab.view) wakeTab(tab);
  const wc = tab.view.webContents;

  await ensureInjected(wc, { includeDistiller: false, includeRuntime: true, includeOverlay: true });

  const token = crypto.randomUUID();
  tab.hudToken = token;
  tab.activeRun = { token, aborted: false, isDryRun: true };

  const execResult = await wc.executeJavaScript(`
    (async () => {
      globalThis.__autodomAbortSignal = false;
      globalThis.__autodomHudCallback = (action, payload) => {
        if (window.__autodomNativeBridge) {
          return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
        }
      };
      const res = await globalThis.__AutoDomRuntime.executeScript(${JSON.stringify(script)}, {
        doc: document,
        isDryRun: true,
        submitGuard: ${JSON.stringify(Boolean(submitGuard))},
        rawData: ${JSON.stringify(String(rawData || ''))},
      });
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.renderDryRun(res.actions || [], document);
        const setCount = (res.actions || []).filter((a) => a.kind === 'setValue' && a.valid).length;
        const warnCount = (res.actions || []).filter((a) => !a.valid).length;
        globalThis.__AutoDomOverlay.renderHud({
          status: 'dry_run',
          completedCount: setCount,
          totalCount: (res.actions || []).length,
          failedCount: warnCount,
          message: warnCount > 0 ? warnCount + ' warning(s) detected in preview' : 'Dry-Run ready: review highlighted targets',
        }, document);
      }
      return res;
    })();
  `);

  return execResult;
}

async function clearOverlays(tabId) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  tab.xrayVisible = false;
  if (tab.view && !tab.view.webContents.isDestroyed()) {
    try {
      await tab.view.webContents.executeJavaScript(`
        if (globalThis.__AutoDomOverlay) {
          globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);
          globalThis.__AutoDomOverlay.clearLayer('dryrun-layer', document);
          globalThis.__AutoDomOverlay.clearLayer('hud-layer', document);
        }
      `);
    } catch {
      // ignore
    }
  }
  emitStateUpdate();
}

async function executeTabJob(tabId, jobId) {
  const tab = tabs.get(tabId);
  const job = jobStore.getJob(jobId);
  if (!tab || !job) return null;
  if (tab.executingJob) return null;
  if (tab.isSleeping || !tab.view) wakeTab(tab);
  const wc = tab.view.webContents;
  tab.executingJob = true;
  tab.navigatedDuringRun = false;
  tab.reloadedDuringRun = false;
  tab.pendingResumeJobId = null;

  const token = crypto.randomUUID();
  tab.hudToken = token;
  tab.activeRun = {
    token,
    jobId,
    aborted: false,
    paused: false,
    submitGuardResolver: null,
  };

  jobStore.setStatus(jobId, 'running', {
    active: Boolean(job.persistent),
    currentStep: job.runCount > 1 ? `Resumed after reload (pass #${job.runCount})` : 'Running script…',
    lastRunAt: Date.now(),
  });
  emitStateUpdate();
  sendToShell('autodom:job-updated', jobStore.getJob(jobId));

  try {
    wc.focus();
    await ensureInjected(wc, { includeDistiller: false, includeRuntime: true, includeOverlay: true });
    await renderPageHud(tab, jobStore.getHudSnapshot(jobId));

    const currentJobSnapshot = jobStore.getJob(jobId);
    const res = await wc.executeJavaScript(`
      (async () => {
        globalThis.__autodomAbortSignal = false;
        globalThis.__autodomPauseSignal = false;
        globalThis.__autodomHudCallback = (action, payload) => {
          if (window.__autodomNativeBridge) {
            return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
          }
        };
        const hostRpc = (action, payload) => {
          if (!window.__autodomNativeBridge) return Promise.resolve(null);
          return window.__autodomNativeBridge.rpc(${JSON.stringify(token)}, action, payload);
        };
        if (globalThis.__AutoDomOverlay) {
          globalThis.__AutoDomOverlay.clearLayer('dryrun-layer', document);
          globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);
        }
        return await globalThis.__AutoDomRuntime.executeScript(${JSON.stringify(currentJobSnapshot.script)}, {
          doc: document,
          isDryRun: false,
          submitGuard: ${JSON.stringify(currentJobSnapshot.submitGuard)},
          rawData: ${JSON.stringify(currentJobSnapshot.rawData || '')},
          initialState: ${JSON.stringify({
            currentStep: currentJobSnapshot.currentStep,
            totalCount: currentJobSnapshot.totalCount,
            completedKeys: currentJobSnapshot.completedKeys,
            failedKeys: currentJobSnapshot.failedKeys,
            custom: currentJobSnapshot.custom,
          })},
          hostRpc,
        });
      })();
    `);

    const latest = jobStore.getJob(jobId);
    if (!latest) return res;

    // Poll briefly to see if a click/submit queued navigation
    if (!tab.navigatedDuringRun && !tab.reloadedDuringRun && !wc.isLoading()) {
      await new Promise((r) => setTimeout(r, 150));
    }

    if (tab.activeRun && tab.activeRun.aborted) {
      return res;
    }

    if (tab.navigatedDuringRun || tab.reloadedDuringRun || wc.isLoading()) {
      if (latest.persistent) {
        if (!tab.reloadedDuringRun) {
          jobStore.setStatus(jobId, 'waiting_reload', {
            active: true,
            currentStep: 'Waiting for page reload…',
          });
          emitStateUpdate();
          sendToShell('autodom:job-updated', jobStore.getJob(jobId));
        }
      }
      return res;
    }

    if (res && res.aborted) {
      jobStore.stopJob(jobId, res.error || 'Stopped by user');
    } else if (res && res.ok === false) {
      jobStore.setStatus(jobId, 'error', {
        active: false,
        currentStep: `Error: ${res.error}`,
        logMessage: `❌ Script error: ${res.error}`,
      });
    } else {
      const updated = jobStore.getJob(jobId);
      jobStore.setStatus(jobId, 'completed', {
        active: false,
        currentStep: `Completed (${updated.completedKeys.length}${updated.totalCount ? ` / ${updated.totalCount}` : ''} records)`,
        logMessage: `✓ Finished cleanly (${updated.completedKeys.length} completed, ${updated.failedKeys.length} failed)`,
      });
    }

    const finalJob = jobStore.getJob(jobId);
    if (finalJob) {
      await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', finalJob);
    }
    return res;
  } catch (err) {
    const latest = jobStore.getJob(jobId);
    const msg = err && err.message ? err.message : String(err);
    if (
      latest &&
      latest.persistent &&
      latest.active &&
      (tab.navigatedDuringRun || tab.reloadedDuringRun || /destroyed|navigated|aborted/i.test(msg)) &&
      !(tab.activeRun && tab.activeRun.aborted)
    ) {
      if (!tab.reloadedDuringRun) {
        jobStore.setStatus(jobId, 'waiting_reload', {
          active: true,
          currentStep: 'Navigating / reloading page…',
        });
        emitStateUpdate();
        sendToShell('autodom:job-updated', jobStore.getJob(jobId));
      }
      return { ok: true, reloading: true };
    }

    if (latest && !(tab.activeRun && tab.activeRun.aborted)) {
      jobStore.setStatus(jobId, 'error', {
        active: false,
        currentStep: `Error: ${msg}`,
        logMessage: `❌ Execution error: ${msg}`,
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', jobStore.getJob(jobId));
    }
    return { ok: false, error: msg };
  } finally {
    tab.executingJob = false;
    if (tab.pendingResumeJobId) {
      const nextJobId = tab.pendingResumeJobId;
      scheduleJobResume(tab, nextJobId, 260);
    }
  }
}

async function emergencyStop(targetTabId = null, opts = {}) {
  const { notifyIfIdle = true } = opts || {};
  const targetTabs = targetTabId ? [tabs.get(targetTabId)].filter(Boolean) : Array.from(tabs.values());
  let hadActiveAutomation = false;
  for (const tab of targetTabs) {
    const hadTabWork = Boolean(tab.activeRun || tab.executingJob || tab.resumeTimer);
    if (tab.activeRun) {
      tab.activeRun.aborted = true;
      if (tab.activeRun.submitGuardResolver) {
        tab.activeRun.submitGuardResolver('abort');
        tab.activeRun.submitGuardResolver = null;
      }
    }
    if (tab.resumeTimer) {
      clearTimeout(tab.resumeTimer);
      tab.resumeTimer = null;
    }
    const stopped = jobStore.stopAllActiveForTab(tab.id, 'Stopped by Emergency Kill Switch (Esc)');
    if (hadTabWork || stopped.length > 0) {
      hadActiveAutomation = true;
    }
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      try {
        await tab.view.webContents.executeJavaScript(`
          (() => {
            globalThis.__autodomAbortSignal = true;
            if (globalThis.__autodomActiveTimers) {
              for (const t of globalThis.__autodomActiveTimers) clearTimeout(t);
              globalThis.__autodomActiveTimers.clear();
            }
          })();
        `);
        if (stopped.length > 0) {
          await renderPageHud(tab, jobStore.getHudSnapshot(stopped[0].id));
        }
      } catch {
        // ignore if view closed
      }
    }
  }
  persistSessionState();
  emitStateUpdate();
  if (hadActiveAutomation || notifyIfIdle) {
    sendToShell('autodom:toast', { type: 'warn', message: 'Kill Switch activated — all automation stopped.' });
  }
}

async function syncStartPageLinks(tab) {
  if (!tab || !tab.view || tab.view.webContents.isDestroyed() || !isStartPageUrl(tab.url)) return;
  const pinned = browserDataStore ? browserDataStore.listPinned() : [];
  const bookmarks = browserDataStore ? browserDataStore.listBookmarks() : [];
  try {
    await tab.view.webContents.executeJavaScript(
      `if (typeof window.__autodomRenderStartLinks === 'function') window.__autodomRenderStartLinks(${JSON.stringify(pinned)}, ${JSON.stringify(bookmarks)});`
    );
  } catch {
    // ignore start page script errors
  }
}

function createAndAttachTabView(tab) {
  configureSession(tab.partition);
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload-page.js'),
      partition: tab.partition,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (typeof view.setBackgroundColor === 'function') {
    view.setBackgroundColor(getThemeBgColor(getTabDarkMode(tab)));
  }
  tab.view = view;
  tab.isSleeping = false;
  tab.isLoading = true;

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.addChildView(view);
  }

  const wc = view.webContents;
  if (!tab.desktopMode) {
    wc.setUserAgent(MOBILE_UA);
  }

  wc.setWindowOpenHandler(({ url }) => {
    const schemeCheck = resolveCustomSchemeNavigation(url);
    if (schemeCheck.action !== 'allow_in_app') {
      if (schemeCheck.action === 'external_or_fallback' && schemeCheck.fallbackUrl) {
        createTab(schemeCheck.fallbackUrl, true, { isPrivate: tab.isPrivate, desktopMode: tab.desktopMode });
      } else if (schemeCheck.action === 'external' || schemeCheck.action === 'external_or_fallback') {
        shell.openExternal(schemeCheck.url || url).catch(() => {
          sendToShell('autodom:toast', { message: 'No external app installed for this link' });
        });
      }
      return { action: 'deny' };
    }
    const shields = browserDataStore ? browserDataStore.getShieldsForOrigin(tab.url) : null;
    const isAd = shouldBlockRequest(url, tab.url, shields, 'mainFrame').blocked;
    const isPopupBlocked =
      shields && shields.shieldsEnabled && shields.blockPopups && isThirdPartyRequest(url, tab.url);
    if (isAd || isPopupBlocked) {
      tab.blockedPopupsCount = (tab.blockedPopupsCount || 0) + 1;
      emitStateUpdate();
      sendToShell('autodom:toast', { message: 'Shields blocked a pop-up' });
      return { action: 'deny' };
    }
    createTab(url, true, { isPrivate: tab.isPrivate, desktopMode: tab.desktopMode });
    return { action: 'deny' };
  });

  wc.on('will-navigate', (event, navUrl) => {
    const schemeCheck = resolveCustomSchemeNavigation(navUrl);
    if (schemeCheck.action === 'allow_in_app') return;
    event.preventDefault();
    if (schemeCheck.action === 'external_or_fallback') {
      if (schemeCheck.fallbackUrl) {
        wc.loadURL(schemeCheck.fallbackUrl).catch(() => {});
      } else {
        shell.openExternal(schemeCheck.url || navUrl).catch(() => {
          sendToShell('autodom:toast', { message: 'Unable to open external link' });
        });
      }
    } else if (schemeCheck.action === 'external') {
      shell.openExternal(navUrl).catch(() => {
        sendToShell('autodom:toast', { message: 'No app installed to open link' });
      });
    }
  });

  wc.on('enter-html-full-screen', () => {
    if (tab.id === activeTabId) {
      htmlFullscreen = true;
      layoutActiveTab();
      emitStateUpdate();
    }
  });

  wc.on('leave-html-full-screen', () => {
    if (htmlFullscreen) {
      htmlFullscreen = false;
      layoutActiveTab();
      emitStateUpdate();
    }
  });

  wc.on('found-in-page', (_event, result) => {
    sendToShell('browser:find-result', {
      activeMatchOrdinal: result.activeMatchOrdinal || 0,
      matches: result.matches || 0,
      finalUpdate: Boolean(result.finalUpdate),
    });
  });

  wc.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      const hasActive =
        (tab.activeRun && !tab.activeRun.aborted) ||
        Boolean(tab.activeJobId && jobStore.getJob(tab.activeJobId)?.active);
      if (hasActive) {
        emergencyStop(tab.id);
      }
    }
  });

  wc.on('did-start-loading', () => {
    tab.isLoading = true;
    tab.navigatedDuringRun = true;
    if (tab.resumeTimer) {
      clearTimeout(tab.resumeTimer);
      tab.resumeTimer = null;
    }
    emitStateUpdate();
  });

  wc.on('did-navigate', (_event, url) => {
    const prevOrigin = (() => { try { return new URL(tab.url).origin; } catch { return ''; } })();
    const nextOrigin = (() => { try { return new URL(url).origin; } catch { return ''; } })();
    if (prevOrigin && nextOrigin && prevOrigin !== nextOrigin) {
      tab.hiddenSelectors = [];
      tab.forceFitMobile = false;
    }
    tab.url = url;
    tab.xrayVisible = false;
    tab.lastInspection = null;
    tab.blockedCount = 0;
    tab.blockedPopupsCount = 0;
    if (tab.blockedTrackerKeys) tab.blockedTrackerKeys.clear();
    tab.injectedUi = null;
    tab.scrollX = 0;
    tab.scrollY = 0;
    clearTabPageFiles(tab.id);
    if (!tab.isPrivate) persistSessionState();
    emitStateUpdate();
  });

  wc.on('did-navigate-in-page', (_event, url) => {
    tab.url = url;
    if (!tab.isPrivate) persistSessionState();
    emitStateUpdate();
  });

  wc.on('page-title-updated', (_event, title) => {
    tab.title = title;
    if (!tab.isPrivate) persistSessionState();
    emitStateUpdate();
  });

  wc.on('dom-ready', () => {
    applyViewportMode(tab);
    syncHiddenElements(tab);
    installPageFileHooksForTab(tab);
  });

  wc.on('did-finish-load', async () => {
    tab.url = wc.getURL();
    tab.title = wc.getTitle() || (isStartPageUrl(tab.url) ? 'Start Page' : tab.url);
    if (tab.executingJob) {
      tab.reloadedDuringRun = true;
    }
    if (browserDataStore && !tab.isPrivate) {
      browserDataStore.recordVisit({ url: tab.url, title: tab.title, isPrivate: false });
    }
    if (isStartPageUrl(tab.url)) {
      await syncStartPageLinks(tab);
    }
    await applyViewportMode(tab);
    await syncShieldsCosmetic(tab);
    await syncHiddenElements(tab);
    await scanTabPageFiles(tab.id);
    await syncChromePillForTab(tab);
    if (tab.pendingRestoreScroll) {
      const { x, y } = tab.pendingRestoreScroll;
      tab.pendingRestoreScroll = null;
      try {
        await wc.executeJavaScript(`window.scrollTo(${Number(x) || 0}, ${Number(y) || 0});`);
      } catch {
        // ignore
      }
    }
    tab.isLoading = false;
    if (!tab.isPrivate) persistSessionState();
    emitStateUpdate();

    try {
      await setupAutofillForTab(tab);
    } catch {
      // ignore on mid-navigation pages
    }

    const matchingJob = jobStore.findActiveJobForTabAndUrl(tab.id, tab.url);
    if (matchingJob && matchingJob.active && matchingJob.persistent) {
      tab.activeJobId = matchingJob.id;
      if (matchingJob.status === 'paused' || matchingJob.status === 'submit_guard') {
        if (matchingJob.status === 'submit_guard') {
          jobStore.setStatus(matchingJob.id, 'paused', {
            active: true,
            currentStep: `Paused at checkpoint (${matchingJob.completedKeys.length} done)`,
          });
        }
        await renderPageHud(tab, jobStore.getHudSnapshot(matchingJob.id));
        emitStateUpdate();
        sendToShell('autodom:job-updated', jobStore.getJob(matchingJob.id));
      } else {
        jobStore.setStatus(matchingJob.id, 'resuming', {
          active: true,
          incrementRunCount: true,
          currentStep: `Reload detected — resuming from checkpoint (${matchingJob.completedKeys.length} done)…`,
          logMessage: `↻ Reload detected on ${tab.url}; auto-resuming…`,
        });
        await renderPageHud(tab, jobStore.getHudSnapshot(matchingJob.id));
        emitStateUpdate();
        sendToShell('autodom:job-updated', jobStore.getJob(matchingJob.id));

        if (tab.executingJob) {
          tab.pendingResumeJobId = matchingJob.id;
        } else {
          scheduleJobResume(tab, matchingJob.id, 260);
        }
      }
    }
  });

  return view;
}

function createTab(initialUrl, makeActive = true, opts = {}) {
  const id = String(opts.id || '').trim() || crypto.randomUUID();
  const isPrivate = Boolean(opts.isPrivate);
  const partition = isPrivate ? `autodom-incognito-${id}` : 'persist:autodom-browser';

  const targetUrl = normalizeNavigationUrl(initialUrl, getDefaultHomeUrl());
  const defaultDesktop = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentSize()[0] >= 768 : true;
  const initScrollX = Math.max(0, Math.round(Number(opts.scrollX) || 0));
  const initScrollY = Math.max(0, Math.round(Number(opts.scrollY) || 0));
  const tab = {
    id,
    view: null,
    partition,
    url: targetUrl,
    title: opts.title || (isStartPageUrl(targetUrl) ? 'Start Page' : 'Loading…'),
    isLoading: true,
    isSleeping: false,
    lastActiveAt: Date.now(),
    desktopMode: opts.desktopMode !== undefined ? Boolean(opts.desktopMode) : defaultDesktop,
    forceFitMobile: Boolean(opts.forceFitMobile),
    isPrivate,
    privateDarkMode: null,
    hiddenSelectors: [],
    blockedCount: 0,
    blockedPopupsCount: 0,
    blockedTrackerKeys: new Set(),
    pageFileToken: null,
    xrayVisible: false,
    lastInspection: null,
    activeJobId: opts.activeJobId || null,
    activeRun: null,
    hudToken: null,
    loginToken: null,
    executingJob: false,
    navigatedDuringRun: false,
    resumeTimer: null,
    scrollX: initScrollX,
    scrollY: initScrollY,
    pendingRestoreScroll: initScrollX > 0 || initScrollY > 0 ? { x: initScrollX, y: initScrollY } : null,
    injectedUi: null,
  };

  tabs.set(id, tab);
  tabOrder.push(id);

  const view = createAndAttachTabView(tab);

  if (makeActive) {
    activeTabId = id;
    layoutActiveTab();
  } else {
    view.setVisible(false);
  }

  view.webContents.loadURL(appendThemeQueryIfStartUrl(targetUrl)).catch(() => {});
  if (!opts.skipSessionSave && !tab.isPrivate) persistSessionState();
  emitStateUpdate();
  return tab;
}

function canSleepTab(tab) {
  if (!tab || tab.id === activeTabId || tab.isSleeping || tab.isLoading) return false;
  if (tab.executingJob || tab.resumeTimer) return false;
  if (tab.activeJobId) {
    const job = jobStore ? jobStore.getJob(tab.activeJobId) : null;
    if (job && ['running', 'waiting_reload', 'resuming', 'submit_guard'].includes(job.status)) {
      return false;
    }
  }
  return true;
}

function sleepTab(tabId) {
  const tab = tabs.get(tabId);
  if (!canSleepTab(tab)) return false;
  tab.pendingRestoreScroll = { x: tab.scrollX || 0, y: tab.scrollY || 0 };
  tab.isSleeping = true;
  tab.isLoading = false;
  tab.xrayVisible = false;
  if (tab.view) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.contentView.removeChildView(tab.view); } catch { /* ignore */ }
    }
    try {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    } catch { /* ignore */ }
    tab.view = null;
  }
  if (!tab.isPrivate) persistSessionState();
  emitStateUpdate();
  return true;
}

function wakeTab(tab) {
  if (!tab || (!tab.isSleeping && tab.view && !tab.view.webContents.isDestroyed())) return tab;
  tab.pendingRestoreScroll = { x: tab.scrollX || 0, y: tab.scrollY || 0 };
  const view = createAndAttachTabView(tab);
  if (tab.id !== activeTabId) {
    view.setVisible(false);
  } else {
    layoutActiveTab();
  }
  view.webContents.loadURL(appendThemeQueryIfStartUrl(tab.url || getDefaultHomeUrl())).catch(() => {});
  emitStateUpdate();
  return tab;
}

function sleepIdleTabs(minIdleMs = 0) {
  const now = Date.now();
  const sleptIds = [];
  for (const id of tabOrder) {
    const tab = tabs.get(id);
    if (!canSleepTab(tab)) continue;
    if (minIdleMs > 0 && now - (tab.lastActiveAt || now) < minIdleMs) continue;
    if (sleepTab(id)) sleptIds.push(id);
  }
  return sleptIds;
}

function closeTab(tabId) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  if (!tab.isPrivate && !isStartPageUrl(tab.url) && /^https?:\/\//i.test(String(tab.url || '').trim())) {
    closedTabs.unshift({
      url: tab.url,
      title: tab.title,
      desktopMode: tab.desktopMode,
      isPrivate: false,
    });
    if (closedTabs.length > 15) closedTabs = closedTabs.slice(0, 15);
  }
  emergencyStop(tabId, { notifyIfIdle: false });
  if (tab.view) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      try { mainWindow.contentView.removeChildView(tab.view); } catch { /* ignore */ }
    }
    try {
      if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close();
    } catch { /* ignore */ }
    tab.view = null;
  }
  tabs.delete(tabId);
  clearTabPageFiles(tabId);
  tabOrder = tabOrder.filter((id) => id !== tabId);

  if (htmlFullscreen) htmlFullscreen = false;
  if (tabOrder.length === 0) {
    createTab(getDefaultHomeUrl(), true);
  } else if (activeTabId == tabId) {
    activeTabId = tabOrder[tabOrder.length - 1];
    const nextActive = tabs.get(activeTabId);
    if (nextActive) {
      nextActive.lastActiveAt = Date.now();
      if (nextActive.isSleeping || !nextActive.view) wakeTab(nextActive);
      else syncChromePillForTab(nextActive);
    }
    layoutActiveTab();
  }
  persistSessionState();
  emitStateUpdate();
}

function switchTab(tabId, opts = {}) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  activeTabId = tabId;
  tab.lastActiveAt = Date.now();
  chromeAutoHidden = false;
  htmlFullscreen = false;
  if (tab.isSleeping || !tab.view) {
    wakeTab(tab);
  } else {
    layoutActiveTab();
    syncChromePillForTab(tab);
  }
  if (!opts.skipSessionSave) persistSessionState();
  emitStateUpdate();
}

function getDemoPreset(kind) {
  return buildDemoPreset(kind, demoServer ? demoServer.baseUrl : '');
}

function createVaultCodec() {
  return {
    encrypt(plain) {
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        return 'enc:' + safeStorage.encryptString(String(plain)).toString('base64');
      }
      return 'b64:' + Buffer.from(String(plain), 'utf8').toString('base64');
    },
    decrypt(raw) {
      if (!raw) return '';
      if (raw.startsWith('enc:') && safeStorage && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'));
      }
      if (raw.startsWith('b64:')) {
        return Buffer.from(raw.slice(4), 'base64').toString('utf8');
      }
      return raw;
    },
  };
}

async function setupAutofillForTab(tab) {
  if (!tab || !tab.view || !vaultStore || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  const loginToken = crypto.randomUUID();
  tab.loginToken = loginToken;
  const hudToken = tab.hudToken || crypto.randomUUID();
  tab.hudToken = hudToken;

  const siteCreds = vaultStore.findForOrigin(tab.url);
  const settings = vaultStore.getSettings();
  const safeCreds = siteCreds.map((c) => ({
    id: c.id,
    origin: c.origin,
    label: c.label,
    username: c.username,
  }));

  const hasPasswordForm = await wc.executeJavaScript(`
    (() => {
      if (!globalThis.__AutoDomAutofill) { ${AUTOFILL_SOURCE} }
      if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
      globalThis.__autodomHudCallback = (action, payload) => {
        if (window.__autodomNativeBridge) {
          return window.__autodomNativeBridge.hudAction(${JSON.stringify(hudToken)}, action, payload);
        }
      };
      if (${JSON.stringify(!tab.isPrivate)}) {
        globalThis.__AutoDomAutofill.attachLoginCapture(document, (captured) => {
          if (window.__autodomNativeBridge && window.__autodomNativeBridge.loginCapture) {
            window.__autodomNativeBridge.loginCapture(${JSON.stringify(loginToken)}, captured);
          }
        });
      }
      const forms = globalThis.__AutoDomAutofill.detectLoginForms(document);
      return forms.length > 0;
    })();
  `);

  if (!hasPasswordForm || safeCreds.length === 0) return;

  if (settings.autoFillSingle && siteCreds.length === 1) {
    await fillTabCredential(tab, siteCreds[0]);
  } else {
    await wc.executeJavaScript(`
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.renderAutofillPrompt(${JSON.stringify(safeCreds)}, document);
      }
    `);
  }
}

async function fillTabCredential(tab, credential) {
  if (!tab || !tab.view || !credential || tab.view.webContents.isDestroyed()) return { filled: false };
  return tab.view.webContents.executeJavaScript(`
    (() => {
      if (!globalThis.__AutoDomAutofill) { ${AUTOFILL_SOURCE} }
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.clearLayer('autofill-layer', document);
      }
      return globalThis.__AutoDomAutofill.autofillCredentials(${JSON.stringify(credential)}, document);
    })();
  `);
}

function registerIpcHandlers() {
  ipcMain.handle('shell:get-state', () => getShellState());
  ipcMain.handle('shell:set-chrome-height', (_e, h) => {
    const num = Math.round(Number(h) || 86);
    if (num >= 44 && num <= 320 && num !== chromeHeight) {
      chromeHeight = num;
      layoutActiveTab();
    }
    return chromeHeight;
  });
  ipcMain.handle('shell:set-layout-insets', (_e, insets = {}) => {
    const nextTop = Math.round(Number(insets.top ?? chromeHeight));
    const nextBottom = Math.round(Number(insets.bottom ?? 0));
    const nextOverlay = Boolean(insets.overlayOpen);
    const nextW = Math.round(Number(insets.width || 0));
    const nextH = Math.round(Number(insets.height || 0));
    let changed = false;
    if (nextW >= 240 && nextH >= 240) {
      if (!shellViewportSize || shellViewportSize.width !== nextW || shellViewportSize.height !== nextH) {
        shellViewportSize = { width: nextW, height: nextH };
        changed = true;
      }
    }
    if (nextTop >= 0 && nextTop <= 360 && nextTop !== chromeHeight) {
      chromeHeight = nextTop;
      changed = true;
    }
    if (nextBottom >= 0 && nextBottom <= 1400 && nextBottom !== bottomInset) {
      bottomInset = nextBottom;
      changed = true;
    }
    if (nextOverlay !== overlayOpen) {
      overlayOpen = nextOverlay;
      changed = true;
    }
    if (changed) layoutActiveTab();
    return { chromeHeight, bottomInset, overlayOpen };
  });
  ipcMain.handle('shell:toggle-desktop-mode', () => {
    const tab = tabs.get(activeTabId);
    if (!tab) return false;
    tab.desktopMode = !tab.desktopMode;
    tab.forceFitMobile = false;
    if (tab.isSleeping || !tab.view) {
      wakeTab(tab);
    } else {
      tab.view.webContents.setUserAgent(tab.desktopMode ? DESKTOP_UA : MOBILE_UA);
      tab.view.webContents.reload();
    }
    persistSessionState();
    emitStateUpdate();
    return tab.desktopMode;
  });
  ipcMain.handle('shell:set-desktop-mode', (_e, arg) => {
    const tab = tabs.get(activeTabId);
    if (!tab) return false;
    const isObj = arg && typeof arg === 'object';
    const nextDesktop = Boolean(isObj ? arg.desktopMode : arg);
    const wantForceFit = Boolean(isObj ? arg.forceFit : !nextDesktop);
    tab.forceFitMobile = !nextDesktop && wantForceFit;
    if (tab.desktopMode !== nextDesktop) {
      tab.desktopMode = nextDesktop;
      if (tab.isSleeping || !tab.view) {
        wakeTab(tab);
      } else {
        tab.view.webContents.setUserAgent(tab.desktopMode ? DESKTOP_UA : MOBILE_UA);
        tab.view.webContents.reload();
      }
      persistSessionState();
      emitStateUpdate();
    } else {
      applyViewportMode(tab);
    }
    return tab.desktopMode;
  });
  ipcMain.handle('shell:new-tab', (_e, url, opts) => {
    const tab = createTab(url || getDefaultHomeUrl(), true, opts || {});
    return tab.id;
  });
  ipcMain.handle('shell:close-tab', (_e, tabId) => closeTab(tabId));
  ipcMain.handle('shell:switch-tab', (_e, tabId) => switchTab(tabId));
  ipcMain.handle('shell:reopen-closed-tab', () => {
    if (!closedTabs.length) return null;
    const prev = closedTabs.shift();
    const tab = createTab(prev.url, true, {
      desktopMode: prev.desktopMode,
      isPrivate: prev.isPrivate,
    });
    persistSessionState();
    return tab.id;
  });
  ipcMain.handle('shell:navigate', (_e, rawUrl) => {
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    if (tab.isSleeping || !tab.view) wakeTab(tab);
    chromeAutoHidden = false;
    const rawTrimmed = String(rawUrl || '').trim();
    const schemeCheck = resolveCustomSchemeNavigation(rawTrimmed);
    if (schemeCheck.action !== 'allow_in_app') {
      if (schemeCheck.action === 'external_or_fallback' && schemeCheck.fallbackUrl) {
        tab.view.webContents.loadURL(schemeCheck.fallbackUrl).catch(() => {});
      } else if (schemeCheck.action === 'external' || schemeCheck.action === 'external_or_fallback') {
        shell.openExternal(schemeCheck.url || rawTrimmed).catch(() => {
          sendToShell('autodom:toast', { message: 'No external app installed for this link' });
        });
      }
      return;
    }
    const url = appendThemeQueryIfStartUrl(normalizeNavigationUrl(rawUrl, getDefaultHomeUrl()));
    tab.view.webContents.loadURL(url).catch(() => {});
  });
  ipcMain.handle('shell:sleep-idle-tabs', () => sleepIdleTabs(0));
  ipcMain.handle('shell:go-back', () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  });
  ipcMain.handle('shell:go-forward', () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.view && !tab.view.webContents.isDestroyed() && tab.view.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  });
  ipcMain.handle('shell:reload', () => {
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    if (tab.isSleeping || !tab.view) wakeTab(tab);
    else if (!tab.view.webContents.isDestroyed()) tab.view.webContents.reload();
  });
  ipcMain.handle('shell:stop-loading', () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.stop();
  });
  ipcMain.handle('shell:set-immersive', async (_e, want) => {
    immersiveMode = Boolean(want);
    if (immersiveMode) drawerOpen = false;
    chromeAutoHidden = false;
    const tab = tabs.get(activeTabId);
    if (tab) await syncChromePillForTab(tab);
    layoutActiveTab({ animate: true });
    emitStateUpdate();
    return immersiveMode;
  });
  ipcMain.handle('shell:reveal-chrome', async () => {
    chromeAutoHidden = false;
    immersiveMode = false;
    const tab = tabs.get(activeTabId);
    if (tab) await syncChromePillForTab(tab);
    layoutActiveTab({ animate: true });
    emitStateUpdate();
    return true;
  });
  ipcMain.handle('shell:set-drawer', (_e, { open, width, snap }) => {
    if (open !== undefined) drawerOpen = Boolean(open);
    if (drawerOpen) {
      chromeAutoHidden = false;
      immersiveMode = false;
    }
    if (width && Number(width) >= 320 && Number(width) <= 720) drawerWidth = Number(width);
    if (snap && ['peek', 'half', 'full'].includes(snap)) drawerSnap = snap;
    layoutActiveTab();
    const tab = tabs.get(activeTabId);
    if (tab) syncChromePillForTab(tab);
    emitStateUpdate();
    return { drawerOpen, drawerWidth, drawerSnap };
  });

  // Find in Page
  ipcMain.handle('browser:find-in-page', (_e, query, opts = {}) => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.view || tab.view.webContents.isDestroyed() || !query) return 0;
    return tab.view.webContents.findInPage(String(query), {
      findNext: Boolean(opts.findNext),
      forward: opts.forward !== false,
    });
  });
  ipcMain.handle('browser:stop-find', () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.stopFindInPage('clearSelection');
    return true;
  });

  // Bookmarks & Pinned Portals
  ipcMain.handle('browser:bookmarks-list', (_e, opts) => browserDataStore.listBookmarks(opts || {}));
  ipcMain.handle('browser:bookmarks-folders', () => browserDataStore.listFolders());
  ipcMain.handle('browser:bookmarks-add', (_e, bm) => {
    const saved = browserDataStore.addBookmark(bm);
    emitStateUpdate();
    return saved;
  });
  ipcMain.handle('browser:bookmarks-toggle', (_e, bm) => {
    const res = browserDataStore.toggleBookmark(bm);
    emitStateUpdate();
    return res;
  });
  ipcMain.handle('browser:bookmarks-delete', (_e, id) => {
    const ok = browserDataStore.deleteBookmark(id);
    emitStateUpdate();
    return ok;
  });
  ipcMain.handle('browser:pin-portal', (_e, item) => browserDataStore.pinPortal(item));
  ipcMain.handle('browser:unpin-portal', (_e, url) => browserDataStore.unpinPortal(url));
  ipcMain.handle('browser:pinned-list', () => browserDataStore.listPinned());

  // History
  ipcMain.handle('browser:history-search', (_e, query) => browserDataStore.searchHistory(query || ''));
  ipcMain.handle('browser:history-delete', (_e, id) => browserDataStore.deleteHistoryEntry(id));
  ipcMain.handle('browser:history-clear', (_e, range) => browserDataStore.clearHistory(range || 'all'));

  // Downloads & Page Files
  ipcMain.handle('browser:downloads-list', () => {
    const list = browserDataStore.listDownloads();
    return list.map((d) => {
      if (d && d.state === 'completed' && d.savePath && !d.fileUrl) {
        const isMedia = /\.(png|jpe?g|webp|gif|bmp|mp4|webm|mov|mkv)$/i.test(d.savePath) ||
          /^(image|video)\//i.test(String(d.mimeType || ''));
        if (isMedia && fs.existsSync(d.savePath)) {
          return { ...d, fileUrl: pathToFileURL(d.savePath).href };
        }
      }
      return d;
    });
  });
  const enrichDownloadItem = (tab, item) => {
    const storeMap = tab ? getTabPageFilesMap(tab.id) : null;
    const rawKey = item.canonicalKey || (tab ? canonicalPageFileKey(tab.id, item.url) : '');
    const stored = storeMap && rawKey ? storeMap.get(rawKey) : null;
    const ua = (stored && stored.userAgent) || (tab ? (tab.desktopMode ? DESKTOP_UA : MOBILE_UA) : DESKTOP_UA);
    return {
      url: String(item.url || (stored && stored.url) || '').trim(),
      filename: item.filename || (stored && stored.filename) || '',
      mimeType: item.mimeType || (stored && stored.mimeType) || '',
      referer: item.referer || (stored && stored.referer) || (tab && tab.url) || '',
      cookie: item.cookies || item.cookie || (stored && stored.cookies) || '',
      userAgent: item.userAgent || ua,
      sizeBytes: Number(item.sizeBytes ?? item.size ?? (stored && stored.sizeBytes)) || 0,
      acceptRanges:
        item.acceptRanges !== undefined && item.acceptRanges !== null
          ? item.acceptRanges
          : (stored && stored.acceptRanges !== undefined ? stored.acceptRanges : null),
      dataUrl: item.dataUrl || (stored && stored.dataUrl) || '',
      isPrivate: Boolean(tab && tab.isPrivate),
      partition: (tab && tab.partition) || 'persist:autodom-browser',
    };
  };
  ipcMain.handle('browser:downloads-start', async (_e, item = {}) => {
    const tab = tabs.get(activeTabId) || null;
    const enriched = enrichDownloadItem(tab, item);
    if (!enriched.url || !downloadEngine) throw new Error('Valid URL is required');
    return downloadEngine.enqueue(enriched);
  });
  ipcMain.handle('browser:downloads-batch', async (_e, items = []) => {
    const tab = tabs.get(activeTabId) || null;
    const started = [];
    for (const item of Array.isArray(items) ? items : []) {
      if (!item || !item.url || !downloadEngine) continue;
      try {
        const enriched = enrichDownloadItem(tab, item);
        const rec = await downloadEngine.enqueue(enriched);
        started.push(rec);
      } catch {
        // skip disallowed/invalid item
      }
    }
    return started;
  });
  ipcMain.handle('browser:downloads-pause', (_e, id) => (downloadEngine ? downloadEngine.pause(id) : null));
  ipcMain.handle('browser:downloads-resume', (_e, id) => {
    if (!downloadEngine) return null;
    const tab = tabs.get(activeTabId) || null;
    return downloadEngine.resume(id, {
      partition: (tab && tab.partition) || '',
      userAgent: tab ? (tab.desktopMode ? DESKTOP_UA : MOBILE_UA) : DESKTOP_UA,
    });
  });
  ipcMain.handle('browser:downloads-retry', (_e, id) => {
    if (!downloadEngine) return null;
    const tab = tabs.get(activeTabId) || null;
    return downloadEngine.retry(id, {
      partition: (tab && tab.partition) || '',
      userAgent: tab ? (tab.desktopMode ? DESKTOP_UA : MOBILE_UA) : DESKTOP_UA,
    });
  });
  ipcMain.handle('browser:downloads-open', async (_e, id) => {
    const dl = browserDataStore.listDownloads().find((d) => d.id === id);
    if (dl && dl.savePath) await shell.openPath(dl.savePath);
    return true;
  });
  ipcMain.handle('browser:downloads-share', (_e, id) => {
    const dl = browserDataStore.listDownloads().find((d) => d.id === id);
    if (dl && dl.savePath) {
      clipboard.writeText(dl.savePath);
      shell.showItemInFolder(dl.savePath);
      sendToShell('autodom:toast', { message: `Path copied & revealed: ${dl.filename}` });
      return true;
    }
    return false;
  });
  ipcMain.handle('browser:downloads-folder', (_e, id) => {
    const dl = browserDataStore.listDownloads().find((d) => d.id === id);
    if (dl && dl.savePath) shell.showItemInFolder(dl.savePath);
    return true;
  });
  ipcMain.handle('browser:downloads-delete', (_e, id) => {
    if (downloadEngine) return downloadEngine.cancel(id);
    return browserDataStore.deleteDownload(id);
  });
  ipcMain.handle('browser:downloads-delete-file', async (_e, id) => {
    if (downloadEngine && typeof downloadEngine.deleteFile === 'function') {
      return downloadEngine.deleteFile(id);
    }
    const rec = browserDataStore.listDownloads().find((d) => d.id === id);
    let deleted = false;
    if (rec && rec.savePath && fs.existsSync(rec.savePath)) {
      try {
        await fs.promises.unlink(rec.savePath);
        deleted = true;
      } catch (err) {
        return { ok: false, deleted: false, error: err?.message || 'Delete failed' };
      }
    }
    const removedRecord = browserDataStore.deleteDownload(id);
    return {
      ok: true,
      deleted,
      missing: !deleted,
      removedRecord,
      message: deleted ? `Deleted ${rec?.filename || 'file'} from device` : 'File already missing; removed entry',
    };
  });
  ipcMain.handle('browser:downloads-clear', () => browserDataStore.clearDownloads());

  ipcMain.handle('browser:page-files-list', () => {
    const tab = tabs.get(activeTabId);
    return tab ? getTabPageFiles(tab) : [];
  });
  ipcMain.handle('browser:page-files-scan', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab) return [];
    const list = await scanTabPageFiles(tab.id);
    emitStateUpdate();
    return list;
  });

  // Privacy, Shields & Page Appearance
  ipcMain.handle('browser:shields-get', (_e, url) => {
    const activeTab = tabs.get(activeTabId);
    const sh = browserDataStore.getShieldsForOrigin(url);
    if (activeTab && activeTab.isPrivate && (!url || url === activeTab.url)) {
      return {
        ...sh,
        darkMode: getTabDarkMode(activeTab),
        siteDarkMode: getTabSiteDarkOverride(activeTab),
      };
    }
    return sh;
  });
  ipcMain.handle('browser:shields-set', async (_e, url, patch) => {
    const activeTab = tabs.get(activeTabId);
    let next = browserDataStore.setShieldsForOrigin(url, patch);
    if (activeTab && activeTab.isPrivate && patch && patch.darkMode !== undefined) {
      activeTab.privateDarkMode = ['off', 'dark', 'amoled'].includes(patch.darkMode) ? patch.darkMode : null;
      next = {
        ...next,
        darkMode: getTabDarkMode(activeTab),
        siteDarkMode: getTabSiteDarkOverride(activeTab),
      };
    }
    if (patch && patch.darkenPages !== undefined) {
      for (const t of tabs.values()) {
        if (t && t.view && !t.view.webContents.isDestroyed()) {
          await applyViewportMode(t);
        }
      }
    } else if (activeTab) {
      await syncShieldsCosmetic(activeTab);
      if (patch && patch.darkMode !== undefined) await applyViewportMode(activeTab);
    }
    emitStateUpdate();
    return next;
  });
  ipcMain.handle('browser:set-dark-mode', async (_e, mode) => {
    const nextMode = mode === 'amoled' || mode === 'dark' ? mode : 'off';
    if (browserDataStore) {
      browserDataStore.setAppTheme(nextMode);
    }
    const tab = tabs.get(activeTabId);
    if (tab) {
      if (tab.isPrivate) {
        tab.privateDarkMode = null;
      } else if (browserDataStore && tab.url && !isStartPageUrl(tab.url)) {
        browserDataStore.setShieldsForOrigin(tab.url, { darkMode: 'auto' });
      }
    }
    syncAppWindowTheme();
    for (const t of tabs.values()) {
      if (t && t.view && !t.view.webContents.isDestroyed()) {
        await applyViewportMode(t);
      }
    }
    emitStateUpdate();
    return nextMode;
  });

  ipcMain.handle('autodom:inspect', (_e, opts) => inspectTab(activeTabId, opts));
  ipcMain.handle('autodom:toggle-xray', (_e, show) => toggleXRay(activeTabId, show));
  ipcMain.handle('autodom:toggle-distraction-picker', async (_e, enable) => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.view || tab.view.webContents.isDestroyed()) return false;
    const hudToken = tab.hudToken || crypto.randomUUID();
    tab.hudToken = hudToken;
    await tab.view.webContents.executeJavaScript(`
      (() => {
        if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
        globalThis.__autodomHudCallback = (action, payload) => {
          if (window.__autodomNativeBridge) {
            return window.__autodomNativeBridge.hudAction(${JSON.stringify(hudToken)}, action, payload);
          }
        };
        if (${JSON.stringify(Boolean(enable))}) {
          globalThis.__AutoDomOverlay.enableDistractionPicker(document);
        } else {
          globalThis.__AutoDomOverlay.disableDistractionPicker(document);
        }
        return true;
      })();
    `).catch(() => {});
    return Boolean(enable);
  });
  ipcMain.handle('autodom:clear-hidden-elements', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab) return [];
    tab.hiddenSelectors = [];
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      await tab.view.webContents.executeJavaScript(`
        if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearHiddenElements(document);
      `).catch(() => {});
    }
    emitStateUpdate();
    return [];
  });
  ipcMain.handle('autodom:flash-field', async (_e, { selector, frameIndex = 0 }) => {
    const tab = tabs.get(activeTabId);
    if (!tab) return false;
    const frames = tab.view.webContents.mainFrame.framesInSubtree;
    const frame = frames[frameIndex] || frames[0];
    if (!frame) return false;
    await frame.executeJavaScript(`
      if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
      globalThis.__AutoDomOverlay.flashElement(${JSON.stringify(selector)}, document);
    `);
    return true;
  });

  ipcMain.handle('autodom:build-prompt', async (_e, opts = {}) => {
    const tab = tabs.get(activeTabId);
    if (!tab) throw new Error('No active tab');
    const inspection = tab.lastInspection || (await inspectTab(tab.id, { showXRay: false }));
    return buildAiPrompt(inspection.frames, opts);
  });

  ipcMain.handle('autodom:copy-text', (_e, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  ipcMain.handle('autodom:dry-run', (_e, payload) => runDryRun(activeTabId, payload));
  ipcMain.handle('autodom:clear-overlays', () => clearOverlays(activeTabId));

  ipcMain.handle('autodom:start-job', async (_e, payload) => {
    const tab = tabs.get(activeTabId);
    if (!tab) throw new Error('No active tab');
    const job = jobStore.createJob({
      tabId: tab.id,
      url: tab.url,
      scopeMode: payload.scopeMode || 'origin',
      name: payload.name || '',
      script: payload.script || '',
      rawData: payload.rawData || '',
      submitGuard: payload.submitGuard !== false,
      errorMode: payload.errorMode || 'continue',
      persistent: Boolean(payload.persistent),
    });
    tab.activeJobId = job.id;
    persistSessionState();
    emitStateUpdate();
    sendToShell('autodom:job-updated', job);
    // Start asynchronously so IPC call returns job immediately
    executeTabJob(tab.id, job.id);
    return job;
  });

  ipcMain.handle('autodom:pause-job', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.activeJobId) return null;
    try {
      await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = true;');
    } catch {
      // ignore
    }
    const job = jobStore.setStatus(tab.activeJobId, 'paused', {
      active: true,
      currentStep: 'Paused by user',
      logMessage: '⏸ Job paused',
    });
    await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
    persistSessionState();
    emitStateUpdate();
    sendToShell('autodom:job-updated', job);
    return job;
  });

  ipcMain.handle('autodom:resume-job', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.activeJobId) return null;
    const job = jobStore.getJob(tab.activeJobId);
    if (!job) return null;
    try {
      await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = false;');
    } catch {
      // ignore
    }
    if (tab.executingJob) {
      const updated = jobStore.setStatus(tab.activeJobId, 'running', {
        active: true,
        currentStep: 'Resumed…',
        logMessage: '▶ Job resumed',
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', updated);
      return updated;
    }
    executeTabJob(tab.id, job.id);
    return jobStore.getJob(job.id);
  });

  ipcMain.handle('autodom:confirm-submit', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.activeRun || !tab.activeRun.submitGuardResolver) return false;
    const resolver = tab.activeRun.submitGuardResolver;
    tab.activeRun.submitGuardResolver = null;
    if (tab.activeJobId) {
      jobStore.setStatus(tab.activeJobId, 'running', {
        active: true,
        currentStep: 'Submit approved — submitting…',
        logMessage: '✓ Submit Guard approved by user',
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', jobStore.getJob(tab.activeJobId));
    }
    resolver('proceed');
    return true;
  });

  ipcMain.handle('autodom:stop-all', () => emergencyStop(activeTabId));
  ipcMain.handle('autodom:clear-job', (_e, jobId) => {
    const ok = jobStore.clearJob(jobId);
    emitStateUpdate();
    return ok;
  });

  // Page-to-Main RPC with per-run ephemeral token verification
  ipcMain.handle('autodom:page-rpc', async (event, { token, action, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view && t.view.webContents === event.sender);
    if (!tab || !tab.activeRun || tab.activeRun.token !== token) {
      throw new Error('Unauthorized or expired AutoDOM execution token');
    }
    const jobId = tab.activeRun.jobId;
    if (!jobId) return null;

    switch (action) {
      case 'getState':
        return jobStore.getJob(jobId);
      case 'setTotal': {
        const j = jobStore.setTotal(jobId, payload.totalCount);
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'markCompleted': {
        const j = jobStore.markCompleted(jobId, payload.key, payload.meta);
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        emitStateUpdate();
        return j;
      }
      case 'markFailed': {
        let j = jobStore.markFailed(jobId, payload.key, payload.reason);
        if (j && j.errorMode === 'pause') {
          try {
            await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = true;');
          } catch {
            // ignore
          }
          j = jobStore.setStatus(jobId, 'paused', {
            active: true,
            currentStep: `Paused on error (${payload.key})`,
            logMessage: `⏸ Paused because On Row Error = Pause`,
          });
        }
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        emitStateUpdate();
        return j;
      }
      case 'setStep': {
        const j = jobStore.setStep(jobId, payload.currentStep);
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'saveCheckpoint': {
        const j = jobStore.saveCheckpoint(jobId, payload.patch);
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'log': {
        const j = jobStore.appendLog(jobId, payload.message);
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'toast': {
        sendToShell('autodom:toast', { message: String(payload.message || '') });
        return true;
      }
      case 'pauseSubmitGuard': {
        const j = jobStore.setStatus(jobId, 'submit_guard', {
          active: true,
          currentStep: `Paused before Submit: ${payload.label || payload.selector}`,
          logMessage: `🛡 Submit Guard paused before clicking "${payload.label || payload.selector}"`,
        });
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        emitStateUpdate();
        sendToShell('autodom:job-updated', j);
        return new Promise((resolve) => {
          tab.activeRun.submitGuardResolver = resolve;
        });
      }
      case 'frameSetValue': {
        const frames = tab.view.webContents.mainFrame.framesInSubtree;
        const targetFrame = frames[payload.frameIndex];
        if (!targetFrame) throw new Error(`Iframe #${payload.frameIndex} not found`);
        await targetFrame.executeJavaScript(`
          if (!globalThis.__AutoDomRuntime) { ${RUNTIME_SOURCE} }
          (() => {
            const el = document.querySelector(${JSON.stringify(payload.selector)});
            if (!el) throw new Error('Element not found in iframe: ' + ${JSON.stringify(payload.selector)});
            return globalThis.__AutoDomRuntime.applyFrameworkSafeValue(el, ${JSON.stringify(payload.value)}, document);
          })();
        `);
        return true;
      }
      case 'frameClick': {
        const frames = tab.view.webContents.mainFrame.framesInSubtree;
        const targetFrame = frames[payload.frameIndex];
        if (!targetFrame) throw new Error(`Iframe #${payload.frameIndex} not found`);
        await targetFrame.executeJavaScript(`
          (() => {
            const el = document.querySelector(${JSON.stringify(payload.selector)});
            if (!el) throw new Error('Element not found in iframe: ' + ${JSON.stringify(payload.selector)});
            el.click();
            return true;
          })();
        `);
        return true;
      }
      default:
        return null;
    }
  });

  ipcMain.handle('autodom:hud-action', async (event, { token, action, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view && t.view.webContents === event.sender);
    if (!tab || tab.hudToken !== token) return false;

    if (action === 'stopJob') {
      await emergencyStop(tab.id);
    } else if (action === 'confirmSubmit') {
      if (tab.activeRun && tab.activeRun.submitGuardResolver) {
        const resolver = tab.activeRun.submitGuardResolver;
        tab.activeRun.submitGuardResolver = null;
        if (tab.activeJobId) {
          jobStore.setStatus(tab.activeJobId, 'running', {
            active: true,
            currentStep: 'Submit approved — submitting…',
            logMessage: '✓ Submit Guard approved via HUD',
          });
          await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
          emitStateUpdate();
        }
        resolver('proceed');
      }
    } else if (action === 'xraySelect') {
      sendToShell('autodom:xray-selected', payload);
    } else if (action === 'copyText') {
      clipboard.writeText(String(payload?.text || ''));
    } else if (action === 'hideElement') {
      const sel = String(payload?.selector || '').trim();
      if (sel) {
        if (!Array.isArray(tab.hiddenSelectors)) tab.hiddenSelectors = [];
        if (!tab.hiddenSelectors.includes(sel)) tab.hiddenSelectors.push(sel);
        emitStateUpdate();
      }
    } else if (action === 'clearHiddenElements') {
      tab.hiddenSelectors = [];
      emitStateUpdate();
    } else if (action === 'distractionPickerClosed') {
      emitStateUpdate();
    } else if (action === 'scrollPosition') {
      tab.scrollX = Math.max(0, Math.round(Number(payload?.scrollX) || 0));
      tab.scrollY = Math.max(0, Math.round(Number(payload?.scrollY) || 0));
      if (!tab.isPrivate) persistSessionState();
    } else if (action === 'injectedUiChanged') {
      tab.injectedUi = payload || null;
      if (tab.injectedUi && tab.injectedUi.hasInteractiveBottomUi && chromeAutoHidden) {
        chromeAutoHidden = false;
        await syncChromePillForTab(tab);
        layoutActiveTab({ animate: true });
      }
      if (tab.id === activeTabId) emitStateUpdate();
    } else if (action === 'scrollChrome') {
      const [winWidth, winHeight] = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentSize() : [1440, 900];
      const keepChromeForInjectedUi = Boolean(tab.injectedUi && tab.injectedUi.hasInteractiveBottomUi);
      if (isCompactWindowSize(winWidth, winHeight) && !immersiveMode && !drawerOpen && !overlayOpen) {
        const nextHidden = keepChromeForInjectedUi ? false : Boolean(payload?.hidden);
        if (nextHidden !== chromeAutoHidden) {
          chromeAutoHidden = nextHidden;
          await syncChromePillForTab(tab);
          layoutActiveTab({ animate: true });
          emitStateUpdate();
        }
      }
    } else if (action === 'exitImmersive' || action === 'revealChrome') {
      immersiveMode = false;
      chromeAutoHidden = false;
      await syncChromePillForTab(tab);
      layoutActiveTab({ animate: true });
      emitStateUpdate();
    } else if (action === 'pauseJob') {
      if (tab.activeJobId) {
        try {
          await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = true;');
        } catch {
          // ignore
        }
        const j = jobStore.setStatus(tab.activeJobId, 'paused', {
          active: true,
          currentStep: 'Paused by user',
          logMessage: '⏸ Paused via HUD',
        });
        await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
        emitStateUpdate();
        sendToShell('autodom:job-updated', j);
      }
    } else if (action === 'resumeJob') {
      if (tab.activeJobId) {
        try {
          await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = false;');
        } catch {
          // ignore
        }
        if (tab.executingJob) {
          const j = jobStore.setStatus(tab.activeJobId, 'running', {
            active: true,
            currentStep: 'Resumed via HUD…',
          });
          await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
          emitStateUpdate();
          sendToShell('autodom:job-updated', j);
        } else {
          executeTabJob(tab.id, tab.activeJobId);
        }
      }
    } else if (action === 'autofillCredential') {
      const cred = vaultStore.listCredentials().find((c) => c.id === payload?.id);
      if (cred) {
        await fillTabCredential(tab, cred);
      }
    }
    return true;
  });

  ipcMain.handle('autodom:login-capture', (_e, { token, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view && t.view.webContents === _e.sender);
    if (!tab || tab.isPrivate || tab.loginToken !== token || !payload || !payload.password) return false;
    if (!vaultStore.getSettings().offerSave) return false;
    if (vaultStore.hasMatchingCredential(payload.origin, payload.username, payload.password)) {
      return false;
    }
    pendingSaveCredential = {
      origin: payload.origin,
      label: payload.label || '',
      username: payload.username || '',
      password: payload.password,
      usernameSelector: payload.usernameSelector || '',
      passwordSelector: payload.passwordSelector || '',
    };
    emitStateUpdate();
    return true;
  });

  ipcMain.handle('autodom:page-file-detected', (_e, { token, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view && t.view.webContents === _e.sender);
    if (!tab || tab.pageFileToken !== token || !payload || !payload.url) return false;
    upsertTabPageFile(tab, payload, true);
    if (tab.id === activeTabId) emitStateUpdate();
    return true;
  });

  // Password Vault
  ipcMain.handle('vault:list', (_e, origin) => vaultStore.listCredentials(origin));
  ipcMain.handle('vault:save', (_e, cred) => {
    const saved = vaultStore.saveCredential(cred);
    emitStateUpdate();
    return saved;
  });
  ipcMain.handle('vault:delete', (_e, id) => {
    const ok = vaultStore.deleteCredential(id);
    emitStateUpdate();
    return ok;
  });
  ipcMain.handle('vault:get-settings', () => vaultStore.getSettings());
  ipcMain.handle('vault:update-settings', (_e, patch) => vaultStore.updateSettings(patch));
  ipcMain.handle('vault:autofill', async (_e, id) => {
    const tab = tabs.get(activeTabId);
    const cred = vaultStore.listCredentials().find((c) => c.id === id);
    if (!tab || !cred) return { filled: false };
    return fillTabCredential(tab, cred);
  });
  ipcMain.handle('vault:save-pending', () => {
    if (!pendingSaveCredential) return null;
    const saved = vaultStore.saveCredential(pendingSaveCredential);
    pendingSaveCredential = null;
    emitStateUpdate();
    return saved;
  });
  ipcMain.handle('vault:dismiss-pending', () => {
    pendingSaveCredential = null;
    emitStateUpdate();
    return true;
  });

  // Recipes
  ipcMain.handle('recipes:list', () => recipeStore.listRecipes());
  ipcMain.handle('recipes:save', (_e, recipe) => recipeStore.saveRecipe(recipe));
  ipcMain.handle('recipes:delete', (_e, id) => recipeStore.deleteRecipe(id));
  ipcMain.handle('recipes:export-file', async (_e, recipe) => {
    const json = recipeStore.exportRecipeJson(recipe);
    const slug = String(recipe.name || 'workflow')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export ArianFlow Recipe',
      defaultPath: `${slug || 'workflow'}.autodom.json`,
      filters: [{ name: 'ArianFlow Recipe', extensions: ['autodom.json', 'json'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, json, 'utf8');
    return { canceled: false, filePath: res.filePath };
  });
  ipcMain.handle('recipes:import-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import ArianFlow Recipe',
      filters: [{ name: 'ArianFlow Recipe', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const content = fs.readFileSync(res.filePaths[0], 'utf8');
    const saved = recipeStore.importRecipeJson(content);
    return { canceled: false, recipe: saved };
  });

  ipcMain.handle('autodom:demo-preset', (_e, kind) => getDemoPreset(kind));
}

async function createAppWindow() {
  const userDataDir = process.env.AUTODOM_DATA_DIR || app.getPath('userData');
  jobStore = new JobStore(path.join(userDataDir, 'autodom-jobs.json'));
  recipeStore = new RecipeStore(path.join(userDataDir, 'autodom-recipes.json'));
  vaultStore = new VaultStore(path.join(userDataDir, 'autodom-vault.json'), createVaultCodec());
  browserDataStore = new BrowserDataStore(path.join(userDataDir, 'autodom-browser-data.json'));
  sessionStore = new SessionStore(path.join(userDataDir, 'autodom-session.json'));
  const downloadsDir = process.env.AUTODOM_DOWNLOADS_DIR || app.getPath('downloads');
  downloadEngine = new DownloadEngine({
    browserDataStore,
    downloadsDir,
    getRequestHeaders: async ({ url, referer, isPrivate, partition }) => {
      let targetPartition = partition;
      if (!targetPartition) {
        if (isPrivate) {
          const matchingTab = Array.from(tabs.values()).find((t) => t.isPrivate);
          targetPartition = matchingTab ? matchingTab.partition : '';
        } else {
          targetPartition = 'persist:autodom-browser';
        }
      }
      let cookieHeader = '';
      if (targetPartition) {
        try {
          const sess = session.fromPartition(targetPartition);
          const cookies = await sess.cookies.get({ url });
          if (cookies && cookies.length) {
            cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
          }
        } catch {
          // ignore cookie read issue
        }
      }
      const out = { 'User-Agent': DESKTOP_UA };
      if (cookieHeader) out.Cookie = cookieHeader;
      if (referer) out.Referer = referer;
      return out;
    },
    onUpdated: (list) => sendToShell('browser:downloads-updated', list),
    onToast: (t) => sendToShell('autodom:toast', t),
  });
  if (IS_E2E_MODE) {
    demoServer = await startDemoServer({
      getHomeData: () => ({
        pinned: browserDataStore ? browserDataStore.listPinned() : [],
        bookmarks: browserDataStore ? browserDataStore.listBookmarks() : [],
      }),
    });
  }

  const browserSession = session.fromPartition('persist:autodom-browser');
  const cleanUa = browserSession
    .getUserAgent()
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*autodom-browser\/[^\s]+/gi, '');
  DESKTOP_UA = cleanUa;
  configureSession('persist:autodom-browser');

  const isHeadless = process.env.AUTODOM_HEADLESS === '1';
  const appIconPath = path.join(__dirname, '..', 'assets', 'arianflow-icon.png');
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 320,
    minHeight: 320,
    ...(fs.existsSync(appIconPath) ? { icon: appIconPath } : {}),
    ...(isHeadless
      ? { x: -32000, y: -32000, show: false, skipTaskbar: true, focusable: false, opacity: 0 }
      : { show: true }),
    title: 'ArianFlow: Browser Automator',
    backgroundColor: getThemeBgColor(getAppTheme()),
    webPreferences: {
      preload: path.join(__dirname, 'preload-shell.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  if (isHeadless && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.showInactive();
  }

  let viewportResizeTimer = null;
  mainWindow.on('resize', () => {
    layoutActiveTab();
    if (viewportResizeTimer) clearTimeout(viewportResizeTimer);
    viewportResizeTimer = setTimeout(() => {
      viewportResizeTimer = null;
      const tab = activeTabId ? tabs.get(activeTabId) : null;
      if (tab) {
        applyViewportMode(tab);
        syncChromePillForTab(tab);
      }
    }, 80);
  });
  mainWindow.on('show', () => layoutActiveTab());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      emergencyStop(activeTabId);
    }
  });

  registerIpcHandlers();
  await mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  const savedSession = (!IS_E2E_MODE || process.env.AUTODOM_RESTORE_SESSION === '1') && sessionStore
    ? sessionStore.load()
    : { tabs: [], activeTabId: null, closedTabs: [] };

  if (Array.isArray(savedSession.closedTabs) && savedSession.closedTabs.length) {
    closedTabs = savedSession.closedTabs.slice(0, 15);
  }
  if (savedSession.tabs && savedSession.tabs.length > 0) {
    const targetActiveId = savedSession.activeTabId || savedSession.tabs[savedSession.tabs.length - 1].id;
    for (const st of savedSession.tabs) {
      createTab(st.url, st.id === targetActiveId, {
        id: st.id,
        title: st.title,
        desktopMode: st.desktopMode,
        scrollX: st.scrollX,
        scrollY: st.scrollY,
        activeJobId: st.activeJobId,
        skipSessionSave: true,
      });
    }
    switchTab(targetActiveId, { skipSessionSave: true });
  } else {
    createTab(getDefaultHomeUrl(), true);
  }
}

app.whenReady().then(async () => {
  await createAppWindow();

  if (!tabSleepTimer) {
    tabSleepTimer = setInterval(() => sleepIdleTabs(IDLE_TAB_SLEEP_MS), 60000);
  }

  // Optional automated E2E driver when launched with AUTODOM_E2E=1
  if (process.env.AUTODOM_E2E === '1') {
    const { runElectronSelfTest } = require('../../tests/electron-driver');
    runElectronSelfTest({
      app,
      mainWindow,
      getActiveTab: () => tabs.get(activeTabId),
      getTabById: (tid) => tabs.get(tid),
      sleepTab,
      sleepIdleTabs,
      wakeTab,
      switchTab,
      demoServer,
      jobStore,
      recipeStore,
      vaultStore,
      browserDataStore,
      downloadEngine,
      inspectTab,
      runDryRun,
      executeTabJob,
      emergencyStop,
      createTab,
      getDemoPreset,
      buildAiPrompt,
    }).catch((err) => {
      console.error('E2E FAILED:', err);
      app.exit(1);
    });
  }
});

app.on('before-quit', () => {
  if (tabSleepTimer) {
    clearInterval(tabSleepTimer);
    tabSleepTimer = null;
  }
  persistSessionState();
});

app.on('window-all-closed', async () => {
  persistSessionState();
  if (demoServer) {
    await demoServer.close().catch(() => {});
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
