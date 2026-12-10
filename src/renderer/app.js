'use strict';

(function () {
  const api = window.AutoDomBridge;

  const els = {
    chromeHeader: document.getElementById('chrome-header'),
    tabStrip: document.querySelector('.tab-strip'),
    tabsList: document.getElementById('tabs-list'),
    btnNewTab: document.getElementById('btn-new-tab'),
    btnNewPrivateTop: document.getElementById('btn-new-private-top'),
    btnReopenClosedTop: document.getElementById('btn-reopen-closed-top'),
    btnBack: document.getElementById('btn-back'),
    btnForward: document.getElementById('btn-forward'),
    btnReload: document.getElementById('btn-reload'),
    iconReload: document.getElementById('icon-reload'),
    iconStopLoad: document.getElementById('icon-stop-load'),
    btnHome: document.getElementById('btn-home'),
    btnShields: document.getElementById('btn-shields'),
    shieldsCountBadge: document.getElementById('shields-count-badge'),
    urlForm: document.getElementById('url-form'),
    urlInput: document.getElementById('url-input'),
    btnUrlClear: document.getElementById('btn-url-clear'),
    urlOriginBadge: document.getElementById('url-origin-badge'),
    btnBookmarkStar: document.getElementById('btn-bookmark-star'),
    btnTabSwitcher: document.getElementById('btn-tab-switcher'),
    tabsCountNum: document.getElementById('tabs-count-num'),
    btnBrowserMenu: document.getElementById('btn-browser-menu'),
    menuPageFilesDot: document.getElementById('menu-page-files-dot'),
    loadingBar: document.getElementById('loading-bar'),
    chromeNavControls: document.querySelector('.nav-controls'),
    chromeToolbarActions: document.getElementById('toolbar-actions'),
    viewportToggle: document.getElementById('viewport-toggle'),
    hubMenuViewportSlot: document.getElementById('hub-menu-viewport-slot'),
    mobileThumbBar: document.getElementById('mobile-thumb-bar'),
    btnFitMobile: document.getElementById('btn-fit-mobile'),
    btnDesktopMode: document.getElementById('btn-desktop-mode'),
    btnFindPage: document.getElementById('btn-find-page'),
    btnDownloads: document.getElementById('btn-downloads'),
    btnImmersive: document.getElementById('btn-immersive'),
    btnPasswords: document.getElementById('btn-passwords'),
    passwordsDot: document.getElementById('passwords-dot'),
    btnInspect: document.getElementById('btn-inspect'),
    btnKillSwitch: document.getElementById('btn-kill-switch'),
    btnToggleDrawer: document.getElementById('btn-toggle-drawer'),

    findBar: document.getElementById('find-bar'),
    findInput: document.getElementById('find-input'),
    findCount: document.getElementById('find-count'),
    btnFindPrev: document.getElementById('btn-find-prev'),
    btnFindNext: document.getElementById('btn-find-next'),
    btnFindClose: document.getElementById('btn-find-close'),

    browserHub: document.getElementById('browser-hub'),
    btnHubClose: document.getElementById('btn-hub-close'),
    htabs: Array.from(document.querySelectorAll('.htab')),
    hubViews: {
      menu: document.getElementById('hub-view-menu'),
      tabs: document.getElementById('hub-view-tabs'),
      bookmarks: document.getElementById('hub-view-bookmarks'),
      history: document.getElementById('hub-view-history'),
      downloads: document.getElementById('hub-view-downloads'),
      'page-files': document.getElementById('hub-view-page-files'),
      shields: document.getElementById('hub-view-shields'),
    },
    hubPageFilesBadge: document.getElementById('hub-page-files-badge'),
    btnMenuHome: document.getElementById('btn-menu-home'),
    btnMenuBookmark: document.getElementById('btn-menu-bookmark'),
    btnMenuFind: document.getElementById('btn-menu-find'),
    btnMenuImmersive: document.getElementById('btn-menu-immersive'),
    btnMenuDarkMode: document.getElementById('btn-menu-dark-mode'),
    btnMenuNewTab: document.getElementById('btn-menu-new-tab'),
    btnMenuPrivateTab: document.getElementById('btn-menu-private-tab'),
    btnMenuReopenTab: document.getElementById('btn-menu-reopen-tab'),
    btnMenuPasswords: document.getElementById('btn-menu-passwords'),
    btnMenuBookmarks: document.getElementById('btn-menu-bookmarks'),
    btnMenuHistory: document.getElementById('btn-menu-history'),
    btnMenuDownloads: document.getElementById('btn-menu-downloads'),
    btnMenuPageFiles: document.getElementById('btn-menu-page-files'),
    menuPageFilesBadge: document.getElementById('menu-page-files-badge'),
    btnMenuShields: document.getElementById('btn-menu-shields'),

    btnHubNewTab: document.getElementById('btn-hub-new-tab'),
    btnHubNewPrivate: document.getElementById('btn-hub-new-private'),
    btnHubReopenTab: document.getElementById('btn-hub-reopen-tab'),
    btnHubSleepTabs: document.getElementById('btn-hub-sleep-tabs'),
    closedTabsCount: document.getElementById('closed-tabs-count'),
    hubTabsList: document.getElementById('hub-tabs-list'),

    bmTitle: document.getElementById('bm-title'),
    bmUrl: document.getElementById('bm-url'),
    bmFolderSelect: document.getElementById('bm-folder-select'),
    bmFolder: document.getElementById('bm-folder'),
    btnBmSave: document.getElementById('btn-bm-save'),
    btnBmPin: document.getElementById('btn-bm-pin'),
    bmSearch: document.getElementById('bm-search'),
    bmFolders: document.getElementById('bm-folders'),
    bmList: document.getElementById('bm-list'),

    histSearch: document.getElementById('hist-search'),
    selHistClearRange: document.getElementById('sel-hist-clear-range'),
    btnHistClear: document.getElementById('btn-hist-clear'),
    histList: document.getElementById('hist-list'),

    btnDlPageFiles: document.getElementById('btn-dl-page-files'),
    btnDlClear: document.getElementById('btn-dl-clear'),
    dlQueueSummary: document.getElementById('dl-queue-summary'),
    dlList: document.getElementById('dl-list'),

    btnPfScan: document.getElementById('btn-pf-scan'),
    chkPfSelectAll: document.getElementById('chk-pf-select-all'),
    btnPfDownloadSelected: document.getElementById('btn-pf-download-selected'),
    btnPfDownloadAll: document.getElementById('btn-pf-download-all'),
    pfFilterBtns: Array.from(document.querySelectorAll('[data-pf-filter]')),
    pfList: document.getElementById('pf-list'),

    shieldOriginLabel: document.getElementById('shield-origin-label'),
    shieldBlockedStats: document.getElementById('shield-blocked-stats'),
    chkShieldEnabled: document.getElementById('chk-shield-enabled'),
    chkShieldAds: document.getElementById('chk-shield-ads'),
    chkShieldPopups: document.getElementById('chk-shield-popups'),
    chkShieldCookies: document.getElementById('chk-shield-cookies'),
    chkDarkenPages: document.getElementById('chk-darken-pages'),
    appThemeBtns: Array.from(document.querySelectorAll('.app-theme-btn')),
    darkModeBtns: Array.from(document.querySelectorAll('.dark-mode-btn')),
    btnShieldZap: document.getElementById('btn-shield-zap'),
    btnShieldUnhide: document.getElementById('btn-shield-unhide'),
    shieldHiddenCount: document.getElementById('shield-hidden-count'),
    shieldSessionBadge: document.getElementById('shield-session-badge'),
    btnShieldOpenPrivate: document.getElementById('btn-shield-open-private'),
    drawer: document.getElementById('automation-drawer'),
    resizeHandle: document.getElementById('drawer-resize-handle'),
    sheetDragHandle: document.getElementById('sheet-drag-handle'),
    peekJobStatus: document.getElementById('peek-job-status'),
    peekJobProgress: document.getElementById('peek-job-progress'),
    btnPeekStop: document.getElementById('btn-peek-stop'),
    btnSheetClose: document.getElementById('btn-sheet-close'),
    snapPills: Array.from(document.querySelectorAll('.snap-pill')),

    halfStatInputs: document.getElementById('half-stat-inputs'),
    halfStatTables: document.getElementById('half-stat-tables'),
    halfStatActions: document.getElementById('half-stat-actions'),
    btnHalfInspect: document.getElementById('btn-half-inspect'),
    btnHalfCopyBlueprint: document.getElementById('btn-half-copy-blueprint'),
    halfScriptInput: document.getElementById('half-script-input'),
    halfDataBadge: document.getElementById('half-data-badge'),
    btnHalfDryRun: document.getElementById('btn-half-dry-run'),
    btnHalfRun: document.getElementById('btn-half-run'),

    savePasswordBar: document.getElementById('save-password-bar'),
    savePwUser: document.getElementById('save-pw-user'),
    savePwOrigin: document.getElementById('save-pw-origin'),
    btnSavePwConfirm: document.getElementById('btn-save-pw-confirm'),
    btnSavePwDismiss: document.getElementById('btn-save-pw-dismiss'),

    dtabs: Array.from(document.querySelectorAll('.dtab')),
    panels: {
      inspect: document.getElementById('panel-inspect'),
      script: document.getElementById('panel-script'),
      job: document.getElementById('panel-job'),
      recipes: document.getElementById('panel-recipes'),
      logins: document.getElementById('panel-logins'),
    },

    chkXray: document.getElementById('chk-xray'),
    inspectUrlSub: document.getElementById('inspect-url-sub'),
    statInputs: document.getElementById('stat-inputs'),
    statTables: document.getElementById('stat-tables'),
    statActions: document.getElementById('stat-actions'),
    statFrames: document.getElementById('stat-frames'),
    btnCopyPrompt: document.getElementById('btn-copy-prompt'),
    btnCopyJson: document.getElementById('btn-copy-json'),
    btnZapElement: document.getElementById('btn-zap-element'),
    btnUnhideElements: document.getElementById('btn-unhide-elements'),
    hiddenElementsCount: document.getElementById('hidden-elements-count'),
    tablesList: document.getElementById('tables-list'),
    fieldsList: document.getElementById('fields-list'),
    fieldsCountBadge: document.getElementById('fields-count-badge'),
    fieldSearch: document.getElementById('field-search'),
    filterChips: Array.from(document.querySelectorAll('.filter-chip')),
    blueprintPreview: document.getElementById('blueprint-json-preview'),

    presetCard: document.getElementById('preset-card'),
    btnPresetMarks: document.getElementById('btn-preset-marks'),
    btnPresetSpa: document.getElementById('btn-preset-spa'),
    dataInput: document.getElementById('data-input'),
    dataRowsBadge: document.getElementById('data-rows-badge'),
    dataColumnsBar: document.getElementById('data-columns-bar'),
    btnLoadJs: document.getElementById('btn-load-js'),
    scriptFileInput: document.getElementById('script-file-input'),
    selSnippet: document.getElementById('sel-snippet'),
    scriptInput: document.getElementById('script-input'),
    chkSubmitGuard: document.getElementById('chk-submit-guard'),
    chkPersistent: document.getElementById('chk-persistent'),
    selScopeMode: document.getElementById('sel-scope-mode'),
    selErrorMode: document.getElementById('sel-error-mode'),
    btnDryRun: document.getElementById('btn-dry-run'),
    btnRunJob: document.getElementById('btn-run-job'),
    btnClearOverlays: document.getElementById('btn-clear-overlays'),
    dryRunReport: document.getElementById('dry-run-report'),

    jobTabBadge: document.getElementById('job-tab-badge'),
    jobStatusPill: document.getElementById('job-status-pill'),
    jobMeta: document.getElementById('job-meta'),
    jobProgressFill: document.getElementById('job-progress-fill'),
    jobProgressText: document.getElementById('job-progress-text'),
    jobProgressPct: document.getElementById('job-progress-pct'),
    submitGuardBanner: document.getElementById('submit-guard-banner'),
    btnConfirmSubmit: document.getElementById('btn-confirm-submit'),
    btnPauseJob: document.getElementById('btn-pause-job'),
    btnResumeJob: document.getElementById('btn-resume-job'),
    btnStopJob: document.getElementById('btn-stop-job'),
    completedKeysCount: document.getElementById('completed-keys-count'),
    failedKeysCount: document.getElementById('failed-keys-count'),
    completedKeysList: document.getElementById('completed-keys-list'),
    failedKeysList: document.getElementById('failed-keys-list'),
    jobLogsList: document.getElementById('job-logs-list'),

    recipeFormTitle: document.getElementById('recipe-form-title'),
    btnCancelRecipeEdit: document.getElementById('btn-cancel-recipe-edit'),
    recipeName: document.getElementById('recipe-name'),
    recipeDesc: document.getElementById('recipe-desc'),
    btnSaveRecipe: document.getElementById('btn-save-recipe'),
    btnImportRecipe: document.getElementById('btn-import-recipe'),
    recipeFileInput: document.getElementById('recipe-file-input'),
    recipesList: document.getElementById('recipes-list'),

    chkOfferSave: document.getElementById('chk-offer-save'),
    chkAutofillSingle: document.getElementById('chk-autofill-single'),
    vaultOrigin: document.getElementById('vault-origin'),
    vaultUsername: document.getElementById('vault-username'),
    vaultPassword: document.getElementById('vault-password'),
    btnVaultSave: document.getElementById('btn-vault-save'),
    vaultCountBadge: document.getElementById('vault-count-badge'),
    vaultList: document.getElementById('vault-list'),

    toastBar: document.getElementById('toast-bar'),
  };

  let shellState = null;
  let toastTimer = null;
  let activeFieldFilter = 'all';
  let currentAllFields = [];
  let currentSheetSnap = 'half';
  let activePanelName = 'inspect';
  let lastViewportIsMobile = null;
  let editingRecipeId = null;

  const SNIPPETS = {
    setValue: `await autodom.setValue('#field-selector', 'value');`,
    tableLoop: `await autodom.setTotal(autodom.data.length);
for (const row of autodom.data) {
  if (await autodom.isCompleted(row.id)) continue;
  const tr = autodom.findRowByKey('table', row.id, 0);
  if (!tr) continue;
  await autodom.setValue(tr.querySelector('td:nth-child(2) input'), row.value);
  await autodom.markCompleted(row.id);
}`,
    iframeSet: `await autodom.setValue({ frame: 1, selector: '#iframe-input' }, 'value');`,
    submitGuard: `await autodom.submitOrPause('button[type="submit"]');`,
  };

  function showToast(msg, isWarn = false) {
    els.toastBar.textContent = msg;
    els.toastBar.className = isWarn ? 'toast warn' : 'toast';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toastBar.classList.add('hidden');
    }, 2800);
  }

  function updateHalfTabMode() {
    const showFullTabInHalf = ['job', 'recipes', 'logins'].includes(activePanelName);
    els.drawer.classList.toggle('half-tab-override', showFullTabInHalf);
  }

  function applySheetSnapUi(snap) {
    currentSheetSnap = snap || 'half';
    els.drawer.dataset.snap = currentSheetSnap;
    els.drawer.style.height = '';
    for (const pill of els.snapPills) {
      pill.classList.toggle('active', pill.dataset.snap === currentSheetSnap);
    }
    updateHalfTabMode();
    if (typeof window.__autodomForcePushInsets === 'function') {
      requestAnimationFrame(window.__autodomForcePushInsets);
    }
  }

  function setDrawerSnap(snap, open = true) {
    applySheetSnapUi(snap);
    return api.setDrawerOpen(open, undefined, currentSheetSnap);
  }

  function isCompactMobile() {
    if (window.__AutoDomPlatformBridge && typeof window.__AutoDomPlatformBridge.isCompactViewport === 'function') {
      return window.__AutoDomPlatformBridge.isCompactViewport();
    }
    if (typeof window.__autodomAndroidHost !== 'undefined') return true;
    if (window.innerWidth < 768) return true;
    return window.innerHeight <= 540 && window.innerWidth <= 1024;
  }

  function syncResponsiveToolbar() {
    const isMobile = isCompactMobile();
    document.documentElement.classList.toggle('is-mobile-shell', isMobile);
    const chromeHidden = Boolean(
      (shellState?.immersiveMode || shellState?.chromeAutoHidden) &&
      !shellState?.drawerOpen &&
      els.browserHub.classList.contains('hidden') &&
      els.findBar.classList.contains('hidden')
    );

    if (els.chromeHeader) {
      els.chromeHeader.classList.toggle('chrome-hidden', chromeHidden);
    }

    if (isMobile && els.mobileThumbBar) {
      if (lastViewportIsMobile !== true) {
        els.mobileThumbBar.append(
          els.btnBack,
          els.btnForward,
          els.btnNewTab,
          els.btnImmersive,
          els.btnInspect,
          els.btnKillSwitch,
          els.btnToggleDrawer
        );
        if (els.hubMenuViewportSlot && els.viewportToggle) {
          els.hubMenuViewportSlot.append(els.viewportToggle);
        }
      }
      const hideBar = Boolean(shellState?.drawerOpen) || !els.browserHub.classList.contains('hidden');
      els.mobileThumbBar.classList.toggle('hidden', hideBar);
      els.mobileThumbBar.classList.toggle('chrome-hidden', chromeHidden);
      if (lastViewportIsMobile !== true) {
        applySheetSnapUi(currentSheetSnap);
      }
    } else {
      if (lastViewportIsMobile === true) {
        if (els.tabStrip && els.btnNewTab && els.btnNewPrivateTop) {
          els.tabStrip.insertBefore(els.btnNewTab, els.btnNewPrivateTop);
        }
        if (els.chromeNavControls) {
          els.chromeNavControls.prepend(els.btnBack, els.btnForward);
        }
        if (els.chromeToolbarActions) {
          if (els.viewportToggle) els.chromeToolbarActions.prepend(els.viewportToggle);
          els.chromeToolbarActions.append(els.btnImmersive, els.btnInspect, els.btnKillSwitch, els.btnToggleDrawer);
        }
        els.drawer.style.height = '';
      }
      if (els.mobileThumbBar) els.mobileThumbBar.classList.add('hidden');
    }
    lastViewportIsMobile = isMobile;
    if (typeof window.__autodomForcePushInsets === 'function') {
      requestAnimationFrame(window.__autodomForcePushInsets);
    }
  }

  function switchDrawerPanel(panelName) {
    activePanelName = panelName || 'inspect';
    for (const btn of els.dtabs) {
      btn.classList.toggle('active', btn.dataset.panel === activePanelName);
    }
    for (const [name, panel] of Object.entries(els.panels)) {
      panel.classList.toggle('active', name === activePanelName);
    }
    updateHalfTabMode();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function updateDataPreview() {
    const raw = els.dataInput.value.trim();
    if (!raw) {
      els.dataRowsBadge.textContent = '0 rows';
      els.dataColumnsBar.classList.add('hidden');
      els.dataColumnsBar.innerHTML = '';
      return;
    }

    let cols = [];
    let rowCount = 0;

    if (raw.startsWith('[') || raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        rowCount = arr.length;
        if (arr[0] && typeof arr[0] === 'object') {
          cols = Object.keys(arr[0]);
        }
      } catch {
        // fallback below
      }
    }

    if (cols.length === 0) {
      const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
      rowCount = Math.max(0, lines.length - 1);
      if (lines[0]) {
        const delim = lines[0].includes('\t') ? '\t' : ',';
        cols = lines[0]
          .split(delim)
          .map((c) => c.replace(/^"|"$/g, '').trim())
          .filter(Boolean);
      }
    }

    els.dataRowsBadge.textContent = `${rowCount} rows`;
    if (els.halfDataBadge) els.halfDataBadge.textContent = `${rowCount} rows`;
    if (cols.length > 0) {
      els.dataColumnsBar.classList.remove('hidden');
      els.dataColumnsBar.innerHTML = cols
        .slice(0, 10)
        .map((c) => `<span class="col-chip">${escapeHtml(c)}</span>`)
        .join('') + (cols.length > 10 ? `<span class="col-chip">+${cols.length - 10}</span>` : '');
    } else {
      els.dataColumnsBar.classList.add('hidden');
    }
  }

  function isInternalStartPage(url) {
    const u = String(url || '').trim();
    if (!u || u === 'autodom://home' || u === 'autodom://start' || u === 'about:blank') return true;
    return /^file:.*\/renderer\/start\.html(\?|#|$)/i.test(u);
  }

  function getHttpOrigin(rawUrl) {
    try {
      const u = new URL(String(rawUrl || '').trim());
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.origin;
    } catch {
      // ignore
    }
    return '';
  }

  function updateOriginBadge(url, activeTab = null) {
    if (activeTab && activeTab.isPrivate) {
      els.urlOriginBadge.textContent = 'PRIVATE';
      els.urlOriginBadge.className = 'omnibox-badge';
      return;
    }
    if (isInternalStartPage(url)) {
      els.urlOriginBadge.textContent = 'START';
      els.urlOriginBadge.className = 'omnibox-badge';
      return;
    }
    try {
      const u = new URL(url);
      if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
        els.urlOriginBadge.textContent = 'LOCAL';
        els.urlOriginBadge.className = 'omnibox-badge';
      } else if (u.protocol === 'https:') {
        els.urlOriginBadge.textContent = 'HTTPS';
        els.urlOriginBadge.className = 'omnibox-badge secure';
      } else {
        els.urlOriginBadge.textContent = u.protocol.replace(':', '').toUpperCase();
        els.urlOriginBadge.className = 'omnibox-badge';
      }
    } catch {
      els.urlOriginBadge.textContent = 'URL';
      els.urlOriginBadge.className = 'omnibox-badge';
    }
  }

  let activeHubTab = 'menu';
  let activeBookmarkFolder = 'All';
  let editingBookmarkId = null;

  const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
  const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv)$/i;
  const mediaThumbCache = new Map(); // canonicalUrl -> dataUrl
  const videoThumbQueue = [];
  const videoThumbInFlight = new Map();
  let activeVideoThumbCount = 0;

  function setMediaThumbCache(key, value) {
    if (!key || !value) return;
    if (mediaThumbCache.has(key)) mediaThumbCache.delete(key);
    mediaThumbCache.set(key, value);
    while (mediaThumbCache.size > 60) {
      const oldest = mediaThumbCache.keys().next().value;
      mediaThumbCache.delete(oldest);
    }
  }

  function getItemMediaKind(item) {
    if (!item) return 'document';
    const k = String(item.kind || '').toLowerCase();
    if (k === 'image' || k === 'video') return k;
    const mime = String(item.mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) return 'image';
    if (mime.startsWith('video/')) return 'video';
    const nameOrUrl = String(item.filename || item.url || '').split('?')[0].split('#')[0];
    if (IMAGE_EXT_RE.test(nameOrUrl)) return 'image';
    if (VIDEO_EXT_RE.test(nameOrUrl)) return 'video';
    return k || 'document';
  }

  function getItemFallbackTag(item, mediaKind) {
    const ext = String(item?.ext || '').trim();
    if (ext && ext !== 'bin') return ext.toUpperCase().slice(0, 4);
    const nameOrUrl = String(item?.filename || item?.url || '').split('?')[0].split('#')[0];
    const m = nameOrUrl.match(/\.([a-z0-9]{2,5})$/i);
    if (m) return m[1].toUpperCase().slice(0, 4);
    if (mediaKind === 'image') return 'IMG';
    if (mediaKind === 'video') return 'VID';
    return 'FILE';
  }

  function pumpVideoThumbQueue() {
    while (activeVideoThumbCount < 2 && videoThumbQueue.length > 0) {
      const task = videoThumbQueue.shift();
      if (!task) continue;
      activeVideoThumbCount += 1;
      const vid = document.createElement('video');
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'metadata';
      if (/^https?:/i.test(task.src)) vid.crossOrigin = 'anonymous';

      let finished = false;
      const cleanup = () => {
        if (vid.parentNode) vid.remove();
        vid.onloadeddata = null;
        vid.onseeked = null;
        vid.onerror = null;
        try {
          vid.removeAttribute('src');
          vid.load();
        } catch {
          // ignore
        }
        activeVideoThumbCount = Math.max(0, activeVideoThumbCount - 1);
        pumpVideoThumbQueue();
      };
      const done = (dataUrl) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (dataUrl) setMediaThumbCache(task.src, dataUrl);
        const listeners = videoThumbInFlight.get(task.src) || [];
        videoThumbInFlight.delete(task.src);
        cleanup();
        for (const cb of listeners) cb(dataUrl || '');
      };
      const timer = setTimeout(() => done(''), 1800);

      const grabFrame = () => {
        try {
          const vw = vid.videoWidth || 0;
          const vh = vid.videoHeight || 0;
          if (!vw || !vh) {
            done('');
            return;
          }
          const scale = Math.min(1, 96 / Math.max(vw, vh));
          const cw = Math.max(16, Math.round(vw * scale));
          const ch = Math.max(16, Math.round(vh * scale));
          const canvas = document.createElement('canvas');
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            done('');
            return;
          }
          ctx.drawImage(vid, 0, 0, cw, ch);
          done(canvas.toDataURL('image/jpeg', 0.68));
        } catch {
          done('');
        }
      };

      vid.onloadedmetadata = () => {
        try {
          const targetTime = Number.isFinite(vid.duration) && vid.duration > 0.6 ? 0.45 : 0;
          if (targetTime > 0) vid.currentTime = targetTime;
        } catch {
          // fallback to loadeddata
        }
      };
      vid.onseeked = grabFrame;
      vid.onloadeddata = () => {
        if (vid.currentTime === 0) grabFrame();
      };
      vid.onerror = () => done('');
      vid.src = task.src;
    }
  }

  function requestVideoFrameThumb(srcUrl, cb) {
    if (!srcUrl || /^blob:/i.test(srcUrl)) return;
    if (mediaThumbCache.has(srcUrl)) {
      cb(mediaThumbCache.get(srcUrl));
      return;
    }
    const existingListeners = videoThumbInFlight.get(srcUrl);
    if (existingListeners) {
      existingListeners.push(cb);
      return;
    }
    videoThumbInFlight.set(srcUrl, [cb]);
    videoThumbQueue.push({ src: srcUrl });
    pumpVideoThumbQueue();
  }

  function buildThumbBoxHtml(item) {
    const mediaKind = getItemMediaKind(item);
    const fallbackLabel = getItemFallbackTag(item, mediaKind);
    const playHtml = mediaKind === 'video' ? '<span class="media-thumb-play">▶</span>' : '';
    return `
      <div class="media-thumb-box" data-media-kind="${escapeHtml(mediaKind)}">
        <img class="media-thumb-img hidden" decoding="async" referrerpolicy="no-referrer" alt="" />
        <span class="media-thumb-fallback">${escapeHtml(fallbackLabel)}</span>
        ${playHtml}
      </div>
    `;
  }

  function bindCardThumbnail(cardEl, item) {
    const box = cardEl.querySelector('.media-thumb-box');
    if (!box) return;
    const imgEl = box.querySelector('.media-thumb-img');
    const fbEl = box.querySelector('.media-thumb-fallback');
    if (!imgEl || !fbEl) return;

    const mediaKind = getItemMediaKind(item);
    if (mediaKind !== 'image' && mediaKind !== 'video') return;

    const revealThumb = () => {
      if (!imgEl.isConnected) return;
      imgEl.classList.remove('hidden');
      fbEl.classList.add('hidden');
    };

    const showThumb = (src) => {
      if (!src || !imgEl.isConnected) return;
      imgEl.onload = revealThumb;
      imgEl.onerror = () => {
        if (!imgEl.isConnected) return;
        imgEl.classList.add('hidden');
        fbEl.classList.remove('hidden');
      };
      imgEl.src = src;
      if (imgEl.complete && imgEl.naturalWidth > 0) {
        revealThumb();
      }
    };

    const directSrc =
      item.thumbnailUrl ||
      (mediaKind === 'image'
        ? (item.fileUrl ||
            (item.dataUrl && /^data:image\//i.test(item.dataUrl) ? item.dataUrl : '') ||
            (/^https?:/i.test(String(item.url || '')) ? item.url : ''))
        : '');

    if (directSrc) {
      showThumb(directSrc);
      return;
    }

    if (mediaKind === 'video') {
      const videoSrc =
        item.fileUrl ||
        (item.dataUrl && /^data:video\//i.test(item.dataUrl) ? item.dataUrl : '') ||
        (/^https?:/i.test(String(item.url || '')) ? item.url : '');
      if (videoSrc) {
        requestVideoFrameThumb(videoSrc, (thumbDataUrl) => {
          if (thumbDataUrl) showThumb(thumbDataUrl);
        });
      }
    }
  }

  let lastBookmarkFolders = ['General', 'Portals'];

  function syncBookmarkFolderSelect(folders = [], preferred = null) {
    lastBookmarkFolders = Array.isArray(folders) && folders.length ? folders : ['General', 'Portals'];
    if (!els.bmFolderSelect) return;
    const desired =
      preferred !== null
        ? String(preferred || 'General').trim() || 'General'
        : els.bmFolderSelect.value || 'General';

    const opts = lastBookmarkFolders.map((f) => `<option value="${escapeHtml(f)}">${escapeHtml(f)}</option>`);
    opts.push('<option value="__new__">+ New group…</option>');
    els.bmFolderSelect.innerHTML = opts.join('');

    if (desired === '__new__') {
      els.bmFolderSelect.value = '__new__';
    } else {
      const match = lastBookmarkFolders.find((f) => f.toLowerCase() === desired.toLowerCase());
      els.bmFolderSelect.value = match || lastBookmarkFolders[0] || 'General';
    }
    if (els.bmFolder) {
      const showCustom = els.bmFolderSelect.value === '__new__';
      els.bmFolder.classList.toggle('hidden', !showCustom);
    }
  }

  function openHub(tabName = 'menu') {
    activeHubTab = tabName;
    for (const hbtn of els.htabs) {
      hbtn.classList.toggle('active', hbtn.dataset.hub === tabName);
    }
    for (const [k, view] of Object.entries(els.hubViews)) {
      if (view) view.classList.toggle('active', k === tabName);
    }
    els.browserHub.classList.remove('hidden');
    syncResponsiveToolbar();

    if (tabName === 'bookmarks') refreshBookmarks();
    else if (tabName === 'history') refreshHistory();
    else if (tabName === 'downloads') refreshDownloads();
    else if (tabName === 'page-files') {
      resetPageFilesFilter();
      renderPageFilesList();
      refreshPageFiles(true);
    } else if (tabName === 'shields') refreshShields();
    else if (tabName === 'tabs' && shellState) renderTabs(shellState);
  }

  function closeHub() {
    if (els.browserHub.classList.contains('hidden')) return;
    els.browserHub.classList.add('hidden');
    syncResponsiveToolbar();
  }

  async function refreshBookmarks() {
    if (!api.listBookmarks) return;
    const [folders, list] = await Promise.all([
      api.listFolders ? api.listFolders() : Promise.resolve(['General', 'Portals']),
      api.listBookmarks({
        folder: activeBookmarkFolder === 'All' ? 'All' : activeBookmarkFolder,
        query: els.bmSearch?.value || '',
      }),
    ]);

    syncBookmarkFolderSelect(
      folders || ['General', 'Portals'],
      activeBookmarkFolder !== 'All' ? activeBookmarkFolder : undefined
    );

    if (els.bmFolders) {
      const allFolders = ['All', ...(folders || [])];
      els.bmFolders.innerHTML = allFolders
        .map(
          (f) =>
            `<button class="filter-chip ${f === activeBookmarkFolder ? 'active' : ''}" data-bm-folder="${escapeHtml(f)}" type="button">${escapeHtml(f)}</button>`
        )
        .join('');
      els.bmFolders.querySelectorAll('[data-bm-folder]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeBookmarkFolder = btn.dataset.bmFolder || 'All';
          refreshBookmarks();
        });
      });
    }

    if (shellState?.activeTab && document.activeElement !== els.bmTitle && document.activeElement !== els.bmUrl) {
      if (!els.bmUrl.value && !editingBookmarkId) {
        els.bmTitle.value = shellState.activeTab.title || '';
        els.bmUrl.value = shellState.activeTab.url || '';
      }
    }

    if (!list || !list.length) {
      els.bmList.innerHTML = '<div class="empty-state">No bookmarks yet. Save the current page above!</div>';
      return;
    }

    els.bmList.innerHTML = '';
    for (const b of list) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">${escapeHtml(b.title)}</span>
          <span class="type-tag">${escapeHtml(b.folder || 'General')}</span>
        </div>
        <div class="item-sub">${escapeHtml(b.url)}</div>
        <div class="btn-row" style="margin-top:8px;">
          <button class="btn btn-xs btn-primary open-bm-btn" type="button">Open</button>
          <button class="btn btn-xs btn-secondary edit-bm-btn" type="button">Edit</button>
          <button class="btn btn-xs btn-secondary pin-bm-btn" type="button">Pin</button>
          <button class="btn btn-xs btn-secondary del-bm-btn" type="button">Delete</button>
        </div>
      `;
      card.querySelector('.open-bm-btn').addEventListener('click', () => {
        api.navigate(b.url);
        closeHub();
      });
      card.querySelector('.edit-bm-btn').addEventListener('click', () => {
        editingBookmarkId = b.id;
        els.bmTitle.value = b.title || '';
        els.bmUrl.value = b.url || '';
        if (els.bmFolder) els.bmFolder.value = '';
        syncBookmarkFolderSelect(lastBookmarkFolders, b.folder || 'General');
        els.bmTitle.focus();
      });
      card.querySelector('.pin-bm-btn').addEventListener('click', async () => {
        await api.pinPortal({ title: b.title, url: b.url });
        showToast('Pinned to Start Page');
      });
      card.querySelector('.del-bm-btn').addEventListener('click', async () => {
        if (editingBookmarkId === b.id) editingBookmarkId = null;
        await api.deleteBookmark(b.id);
        await refreshBookmarks();
        showToast('Bookmark deleted');
      });
      els.bmList.appendChild(card);
    }
  }

  function formatCleanHost(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ''));
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return u.hostname.replace(/^www\./, '');
      }
      return u.protocol.replace(':', '');
    } catch {
      return String(rawUrl || '').slice(0, 48);
    }
  }

  function formatHistoryTime(ts) {
    const n = Number(ts) || 0;
    if (!n) return '';
    const diffMin = Math.floor((Date.now() - n) / 60000);
    if (diffMin < 1) return 'Just now';
    if (diffMin < 60) return `${diffMin}m ago`;
    const d = new Date(n);
    const sameDay = d.toDateString() === new Date().toDateString();
    const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return sameDay ? hm : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })} · ${hm}`;
  }

  function formatPageFileSubtitle(item, sizeStr) {
    const raw = String((item && item.url) || '').trim();
    let base = '';
    if (/^data:/i.test(raw)) {
      base = 'Client-generated data';
    } else if (/^blob:/i.test(raw)) {
      const originHost = formatCleanHost(raw.slice(5));
      base = originHost ? `In-page blob (${originHost})` : 'In-page blob';
    } else {
      try {
        const u = new URL(raw);
        const host = u.hostname.replace(/^www\./, '');
        const cleanPath = (u.pathname && u.pathname !== '/' ? u.pathname : '');
        const full = `${host}${cleanPath}`;
        base = full.length > 56 ? `${full.slice(0, 32)}…${full.slice(-21)}` : full;
      } catch {
        base = raw.length > 56 ? `${raw.slice(0, 53)}…` : raw;
      }
    }
    return sizeStr ? `${sizeStr} · ${base}` : base;
  }

  async function refreshHistory() {
    if (!api.searchHistory) return;
    const rows = await api.searchHistory(els.histSearch?.value || '');
    if (!rows || !rows.length) {
      els.histList.innerHTML = '<div class="empty-state">Browsing history is empty (Private tabs are never recorded).</div>';
      return;
    }
    els.histList.innerHTML = '';
    for (const h of rows) {
      const card = document.createElement('div');
      card.className = 'item-card clickable-card';
      const domain = formatCleanHost(h.url);
      const when = formatHistoryTime(h.visitedAt);
      const metaSub = when ? `${domain} · ${when}` : domain;
      card.innerHTML = `
        <div class="hist-row">
          <div class="hist-main">
            <span class="hist-title">${escapeHtml(h.title || domain || h.url)}</span>
            <span class="hist-sub">${escapeHtml(metaSub)}</span>
          </div>
          <div class="btn-row-tight">
            <button class="btn btn-xs btn-primary open-hist-btn" type="button">Open</button>
            <button class="btn btn-xs btn-secondary del-hist-btn" type="button" aria-label="Remove history entry">×</button>
          </div>
        </div>
      `;
      const openEntry = (e) => {
        if (e) e.stopPropagation();
        card.classList.add('is-navigating');
        const btn = card.querySelector('.open-hist-btn');
        if (btn) btn.textContent = 'Opening…';
        if (els.loadingBar) els.loadingBar.classList.remove('hidden');
        showToast(`Opening ${domain || 'page'}…`);
        api.navigate(h.url);
        closeHub();
      };
      card.addEventListener('click', openEntry);
      card.querySelector('.open-hist-btn').addEventListener('click', openEntry);
      card.querySelector('.del-hist-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.deleteHistoryEntry(h.id);
        await refreshHistory();
      });
      els.histList.appendChild(card);
    }
  }

  function fmtBytes(n) {
    if (window.__AutoDomDownloadUtils && window.__AutoDomDownloadUtils.formatBytes) {
      return window.__AutoDomDownloadUtils.formatBytes(n);
    }
    const b = Number(n) || 0;
    if (b <= 0) return '0 B';
    if (b < 1024) return `${b} B`;
    if (b < 1048576) return `${Math.round(b / 1024)} KB`;
    return `${(b / 1048576).toFixed(1)} MB`;
  }

  function fmtSpeed(bps) {
    if (window.__AutoDomDownloadUtils && window.__AutoDomDownloadUtils.formatSpeed) {
      return window.__AutoDomDownloadUtils.formatSpeed(bps);
    }
    const b = Number(bps) || 0;
    return b > 0 ? `${fmtBytes(b)}/s` : '';
  }

  async function refreshDownloads() {
    if (!api.listDownloads) return;
    const rows = await api.listDownloads();
    if (els.dlQueueSummary) {
      const activeCnt = rows.filter((d) => d.state === 'in_progress' || d.state === 'queued').length;
      const doneCnt = rows.filter((d) => d.state === 'completed').length;
      const pausedCnt = rows.filter((d) => d.state === 'paused').length;
      els.dlQueueSummary.textContent = rows.length
        ? `${activeCnt} active · ${pausedCnt} paused · ${doneCnt} completed`
        : 'Cookie-aware multi-part transfer queue';
    }
    if (!rows || !rows.length) {
      els.dlList.innerHTML = '<div class="empty-state">No downloads yet. Files saved from portals or Page Files appear here.</div>';
      return;
    }
    els.dlList.innerHTML = '';
    for (const d of rows) {
      const total = Number(d.totalBytes) || 0;
      const received = Number(d.receivedBytes) || 0;
      const pct = d.state === 'completed'
        ? 100
        : total > 0
        ? Math.min(100, Math.round((received / total) * 100))
        : 0;
      const speedText = d.state === 'in_progress' ? fmtSpeed(d.speedBps) : '';
      const sizeText = total > 0
        ? (d.state === 'completed' ? fmtBytes(total) : `${fmtBytes(received)} / ${fmtBytes(total)}`)
        : received > 0
        ? fmtBytes(received)
        : 'Sizing…';
      const partsTag = d.partsCount > 1 ? `<span class="dl-parts-pill">${d.partsCount}x parts</span>` : '';
      const fillCls =
        d.state === 'completed'
          ? 'is-done'
          : d.state === 'paused'
          ? 'is-paused'
          : d.state === 'error' || d.state === 'interrupted'
          ? 'is-error'
          : '';

      const card = document.createElement('div');
      card.className = 'item-card';
      card.dataset.dlId = d.id;
      const thumbHtml = buildThumbBoxHtml(d);
      card.innerHTML = `
        <div class="dl-media-row">
          ${thumbHtml}
          <div class="dl-media-main">
            <div class="item-top">
              <span class="item-title dl-title-ellipsis">${escapeHtml(d.filename)}</span>
              <div class="btn-row-tight">
                ${partsTag}
                <span class="type-tag ${d.state === 'completed' ? 'req' : ''}">${escapeHtml(d.state)}</span>
              </div>
            </div>
            <div class="dl-progress-track"><div class="dl-progress-fill ${fillCls}" style="width:${pct}%"></div></div>
            <div class="dl-meta-row">
              <span>${escapeHtml(sizeText)}${speedText ? ` · <strong>${escapeHtml(speedText)}</strong>` : ''}</span>
              <span>${total > 0 || d.state === 'completed' ? `${pct}%` : ''}</span>
            </div>
            <div class="pf-sub-ellipsis" title="${escapeHtml(d.savePath || d.url)}">${escapeHtml(d.savePath || d.url)}</div>
            ${d.error ? `<div class="item-sub" style="color:#dc2626;">${escapeHtml(d.error)}</div>` : ''}
          </div>
        </div>
        <div class="btn-row" style="margin-top:8px;">
          ${(d.state === 'in_progress' || d.state === 'queued') && api.pauseDownload ? '<button class="btn btn-xs btn-secondary pause-dl-btn" type="button">Pause</button>' : ''}
          ${d.state === 'paused' && api.resumeDownload ? '<button class="btn btn-xs btn-primary resume-dl-btn" type="button">Resume</button>' : ''}
          ${(d.state === 'error' || d.state === 'interrupted') && api.retryDownload ? '<button class="btn btn-xs btn-primary retry-dl-btn" type="button">Retry</button>' : ''}
          ${d.state === 'completed' && api.openDownload ? '<button class="btn btn-xs btn-primary open-dl-btn" type="button">Open</button>' : ''}
          ${d.state === 'completed' && api.shareDownload ? '<button class="btn btn-xs btn-secondary share-dl-btn" type="button">Share</button>' : ''}
          ${d.state === 'completed' && api.showDownloadInFolder ? '<button class="btn btn-xs btn-secondary folder-dl-btn" type="button">Folder</button>' : ''}
          ${(d.state === 'completed' || d.savePath || d.mediaStoreUri) && api.deleteDownloadFile ? '<button class="btn btn-xs btn-danger del-file-dl-btn" type="button">Delete File</button>' : ''}
          <button class="btn btn-xs btn-secondary del-dl-btn" type="button">Remove</button>
        </div>
      `;
      const pauseBtn = card.querySelector('.pause-dl-btn');
      if (pauseBtn) pauseBtn.addEventListener('click', async () => { await api.pauseDownload(d.id); await refreshDownloads(); });
      const resumeBtn = card.querySelector('.resume-dl-btn');
      if (resumeBtn) resumeBtn.addEventListener('click', async () => { await api.resumeDownload(d.id); await refreshDownloads(); });
      const retryBtn = card.querySelector('.retry-dl-btn');
      if (retryBtn) retryBtn.addEventListener('click', async () => { await api.retryDownload(d.id); await refreshDownloads(); });
      const openBtn = card.querySelector('.open-dl-btn');
      if (openBtn) openBtn.addEventListener('click', () => api.openDownload(d.id));
      const shareBtn = card.querySelector('.share-dl-btn');
      if (shareBtn) shareBtn.addEventListener('click', () => api.shareDownload(d.id));
      const folderBtn = card.querySelector('.folder-dl-btn');
      if (folderBtn) folderBtn.addEventListener('click', () => api.showDownloadInFolder(d.id));
      const delFileBtn = card.querySelector('.del-file-dl-btn');
      if (delFileBtn) {
        let armTimer = null;
        delFileBtn.addEventListener('click', async () => {
          if (delFileBtn.dataset.armed !== '1') {
            delFileBtn.dataset.armed = '1';
            delFileBtn.textContent = 'Confirm Delete?';
            clearTimeout(armTimer);
            armTimer = setTimeout(() => {
              if (delFileBtn.isConnected) {
                delFileBtn.dataset.armed = '0';
                delFileBtn.textContent = 'Delete File';
              }
            }, 4000);
            showToast(`Tap "Confirm Delete?" again to remove ${d.filename} from device`);
            return;
          }
          clearTimeout(armTimer);
          delFileBtn.disabled = true;
          const res = await api.deleteDownloadFile(d.id);
          await refreshDownloads();
          if (res && res.error) showToast(res.error, true);
          else if (res && res.message) showToast(res.message);
          else showToast(`Deleted ${d.filename} from device`);
        });
      }
      card.querySelector('.del-dl-btn').addEventListener('click', async () => {
        await api.deleteDownload(d.id);
        await refreshDownloads();
        showToast('Removed from Downloads list');
      });
      els.dlList.appendChild(card);
      bindCardThumbnail(card, d);
    }
  }

  let activePfFilter = 'all';
  const pageFilesByTabState = new Map(); // tabId -> array of unified detected files
  let cachedPageFilesTabId = null;
  const selectedPageFileUrls = new Set();

  function getActivePageFilesTabId() {
    return (shellState && shellState.activeTab && shellState.activeTab.id) || cachedPageFilesTabId || '__default__';
  }

  function getActivePageFiles() {
    const tid = getActivePageFilesTabId();
    return pageFilesByTabState.get(tid) || [];
  }

  function setActivePageFiles(tabId, rows) {
    const tid = tabId || getActivePageFilesTabId();
    const clean = Array.isArray(rows) ? rows : [];
    pageFilesByTabState.set(tid, clean);
    return clean;
  }

  function resetPageFilesFilter() {
    activePfFilter = 'all';
    for (const b of els.pfFilterBtns) {
      b.classList.toggle('active', (b.dataset.pfFilter || 'all') === 'all');
    }
  }

  function pageFileKey(f) {
    return (f && (f.canonicalKey || f.url)) || '';
  }

  function updatePageFilesBadges(count) {
    const n = Number(count) || 0;
    for (const el of [els.menuPageFilesDot, els.menuPageFilesBadge, els.hubPageFilesBadge]) {
      if (!el) continue;
      el.textContent = String(n);
      el.classList.toggle('hidden', n <= 0);
    }
  }

  function filterPageFileItems(rows) {
    return (rows || []).filter((f) => {
      if (activePfFilter === 'docs') return !['image', 'video'].includes(f.kind);
      if (activePfFilter === 'media') return ['image', 'video'].includes(f.kind);
      return true;
    });
  }

  function renderPageFilesList() {
    if (!els.pfList) return;
    const allFiles = getActivePageFiles();
    updatePageFilesBadges(allFiles.length);
    const filtered = filterPageFileItems(allFiles);
    if (els.btnPfDownloadSelected) {
      const checkedCount = filtered.filter((f) => selectedPageFileUrls.has(pageFileKey(f))).length;
      els.btnPfDownloadSelected.textContent = checkedCount > 0 ? `Download Selected (${checkedCount})` : 'Download Selected';
      els.btnPfDownloadSelected.disabled = checkedCount === 0;
    }
    if (els.btnPfDownloadAll) {
      els.btnPfDownloadAll.textContent = allFiles.length > 0 ? `Download All (${allFiles.length})` : 'Download All';
      els.btnPfDownloadAll.disabled = allFiles.length === 0;
    }

    if (!filtered.length) {
      if (allFiles.length > 0 && activePfFilter !== 'all') {
        els.pfList.innerHTML = `<div class="empty-state">No files match the "${escapeHtml(activePfFilter)}" filter (${allFiles.length} detected in total). <button id="btn-pf-show-all" class="btn btn-xs btn-secondary" type="button" style="margin-left:6px;">Show All</button></div>`;
        const showBtn = document.getElementById('btn-pf-show-all');
        if (showBtn) {
          showBtn.addEventListener('click', () => {
            resetPageFilesFilter();
            renderPageFilesList();
          });
        }
        return;
      }
      els.pfList.innerHTML = '<div class="empty-state">No downloadable files or media detected on this page yet. Tap Rescan after content loads.</div>';
      return;
    }

    els.pfList.innerHTML = '';
    for (const f of filtered) {
      const card = document.createElement('div');
      card.className = 'item-card';
      const itemKey = pageFileKey(f);
      const checked = selectedPageFileUrls.has(itemKey);
      const sizeBytes = Number(f.sizeBytes ?? f.size) || 0;
      const sizeStr = sizeBytes ? fmtBytes(sizeBytes) : '';
      const subText = formatPageFileSubtitle(f, sizeStr);
      const thumbHtml = buildThumbBoxHtml(f);
      card.innerHTML = `
        <div class="pf-media-row">
          <input type="checkbox" class="pf-item-chk" ${checked ? 'checked' : ''} aria-label="Select file" />
          ${thumbHtml}
          <div class="pf-media-main">
            <span class="pf-title-ellipsis" title="${escapeHtml(f.filename || f.label)}">${escapeHtml(f.filename || f.label)}</span>
            <div class="pf-sub-ellipsis" title="${escapeHtml(subText)}">${escapeHtml(subText)}</div>
            <div class="pf-card-actions">
              <span class="type-tag">.${escapeHtml((f.ext || 'file').toUpperCase())}</span>
              <button class="btn btn-xs btn-primary pf-one-dl-btn" type="button">Download</button>
            </div>
          </div>
        </div>
      `;
      card.querySelector('.pf-item-chk').addEventListener('change', (ev) => {
        if (ev.target.checked) selectedPageFileUrls.add(itemKey);
        else selectedPageFileUrls.delete(itemKey);
        renderPageFilesList();
      });
      card.querySelector('.pf-one-dl-btn').addEventListener('click', async () => {
        if (!api.startDownload) return;
        await api.startDownload(f);
        openHub('downloads');
      });
      els.pfList.appendChild(card);
      bindCardThumbnail(card, f);
    }
  }

  async function refreshPageFiles(triggerScan = false) {
    const tabIdAtStart = getActivePageFilesTabId();
    const fn = triggerScan ? api.scanPageFiles : api.listPageFiles;
    if (!fn) {
      renderPageFilesList();
      return;
    }
    try {
      const rows = await fn();
      if (getActivePageFilesTabId() !== tabIdAtStart) return;
      setActivePageFiles(tabIdAtStart, rows);
    } catch {
      // keep existing tab snapshot if scan throws mid-navigation
    }
    renderPageFilesList();
  }

  async function refreshShields() {
    if (!api.getShields) return;
    const url = shellState?.activeTab?.url || '';
    const s = await api.getShields(url);
    els.shieldOriginLabel.textContent = s.origin || 'Local / Start Page';
    els.chkShieldEnabled.checked = s.shieldsEnabled !== false;
    els.chkShieldAds.checked = s.blockAdsTrackers !== false;
    els.chkShieldPopups.checked = s.blockPopups !== false;
    els.chkShieldCookies.checked = s.isolateThirdParty !== false;
    if (els.chkDarkenPages) els.chkDarkenPages.checked = s.darkenPages !== false;
    const blocked = shellState?.activeTab?.blockedCount || 0;
    const popBlocked = shellState?.activeTab?.blockedPopupsCount || 0;
    els.shieldBlockedStats.textContent = `${blocked} trackers · ${popBlocked} pop-ups`;
    const activeTab = shellState?.activeTab;
    const appTheme = shellState?.appTheme || 'off';
    for (const btn of els.appThemeBtns || []) {
      btn.classList.toggle('active', (btn.dataset.appTheme || 'off') === appTheme);
    }
    const siteDm = activeTab?.siteDarkMode || s.siteDarkMode || 'auto';
    for (const btn of els.darkModeBtns) {
      btn.classList.toggle('active', (btn.dataset.darkMode || 'auto') === siteDm);
    }
    const hiddenCnt = Number(activeTab?.hiddenCount) || 0;
    if (els.shieldHiddenCount) els.shieldHiddenCount.textContent = String(hiddenCnt);
    if (els.btnShieldUnhide) els.btnShieldUnhide.classList.toggle('hidden', hiddenCnt <= 0);
    if (activeTab?.isPrivate) {
      els.shieldSessionBadge.textContent = 'Private / Incognito';
      els.shieldSessionBadge.className = 'tab-badge-pill private';
    } else {
      els.shieldSessionBadge.textContent = 'Standard Session';
      els.shieldSessionBadge.className = 'tab-badge-pill';
    }
  }

  function renderTabs(state) {
    const tabArr = state.tabs || [];
    if (els.tabsCountNum) els.tabsCountNum.textContent = String(tabArr.length);
    if (els.closedTabsCount) els.closedTabsCount.textContent = String(state.closedTabsCount || 0);
    if (els.btnReopenClosedTop) els.btnReopenClosedTop.disabled = !(state.closedTabsCount > 0);
    if (els.btnHubReopenTab) els.btnHubReopenTab.disabled = !(state.closedTabsCount > 0);
    if (els.btnHubSleepTabs) {
      const canSleepAny = tabArr.some((t) => t.id !== state.activeTabId && !t.isSleeping);
      els.btnHubSleepTabs.disabled = !canSleepAny;
    }

    els.tabsList.innerHTML = '';
    if (els.hubTabsList) els.hubTabsList.innerHTML = '';

    for (const t of tabArr) {
      const div = document.createElement('div');
      div.className = `tab-item ${t.id === state.activeTabId ? 'active' : ''}${t.isSleeping ? ' sleeping' : ''}`;
      const prefix = `${t.isPrivate ? '🕵 ' : ''}${t.isSleeping ? '💤 ' : ''}`;
      const tabDisplayTitle = isInternalStartPage(t.url) && (!t.title || t.title === t.url) ? 'Start Page' : (t.title || t.url || 'New Tab');
      div.innerHTML = `
        ${t.hasActiveJob ? '<span class="tab-dot" title="Active job"></span>' : ''}
        <span class="tab-title">${prefix}${escapeHtml(tabDisplayTitle)}</span>
        <button class="tab-close" title="Close Tab">×</button>
      `;
      div.addEventListener('click', (e) => {
        if (e.target.classList.contains('tab-close')) {
          e.stopPropagation();
          api.closeTab(t.id);
        } else {
          api.switchTab(t.id);
        }
      });
      els.tabsList.appendChild(div);

      if (els.hubTabsList) {
        const card = document.createElement('div');
        card.className = `item-card ${t.id === state.activeTabId ? 'selected' : ''}`;
        const pillHtml = t.isPrivate
          ? '<span class="tab-badge-pill private">Private</span>'
          : '<span class="tab-badge-pill">Standard</span>';
        const sleepPill = t.isSleeping ? '<span class="tab-badge-pill sleeping">Sleeping</span>' : '';
        const subUrl = isInternalStartPage(t.url) ? 'Start Page' : formatCleanHost(t.url) || t.url || '';
        card.innerHTML = `
          <div class="item-top">
            <span class="item-title">${escapeHtml(tabDisplayTitle)}</span>
            <div class="btn-row-tight">
              ${t.hasActiveJob ? '<span class="type-tag req">Automation Active</span>' : ''}
              ${sleepPill}
              ${pillHtml}
            </div>
          </div>
          <div class="item-meta-row">
            <span class="hist-sub" style="flex:1;min-width:0;">${escapeHtml(subUrl)}</span>
            <button class="btn btn-xs btn-secondary close-tab-hub-btn" type="button">×</button>
          </div>
        `;
        card.addEventListener('click', (e) => {
          if (e.target.classList.contains('close-tab-hub-btn')) {
            e.stopPropagation();
            api.closeTab(t.id);
          } else {
            api.switchTab(t.id);
            closeHub();
          }
        });
        els.hubTabsList.appendChild(card);
      }
    }
  }

  function renderFilteredFields() {
    const query = (els.fieldSearch.value || '').trim().toLowerCase();
    const filtered = currentAllFields.filter((f) => {
      if (activeFieldFilter === 'input' && f.kind !== 'input') return false;
      if (activeFieldFilter === 'action' && f.kind !== 'action') return false;
      if (activeFieldFilter === 'required' && !f.required) return false;
      if (query) {
        const hay = `${f.label} ${f.selector} ${f.type}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    els.fieldsCountBadge.textContent =
      filtered.length === currentAllFields.length
        ? String(currentAllFields.length)
        : `${filtered.length} / ${currentAllFields.length}`;

    els.fieldsList.innerHTML = '';
    if (!currentAllFields.length) {
      els.fieldsList.innerHTML = '<div class="empty-hint">No controls scanned yet.</div>';
      return;
    }
    if (!filtered.length) {
      els.fieldsList.innerHTML = '<div class="empty-hint">No controls match the current filter.</div>';
      return;
    }

    for (const f of filtered.slice(0, 120)) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.dataset.selector = f.selector;
      const metaTags = [
        f.required ? 'required' : '',
        f.maxLength ? `max ${f.maxLength}` : '',
        f.frameIndex > 0 ? `iframe #${f.frameIndex}` : '',
        f.tableContext ? `row ${f.tableContext.rowKey || f.tableContext.rowIndex}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const badgeCls = f.isSubmitCandidate ? 'submit' : f.required ? 'req' : '';
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">#${f.index} ${escapeHtml(f.label)}</span>
          <span class="type-tag ${badgeCls}">${escapeHtml(f.type)}</span>
        </div>
        <div class="item-sub">${escapeHtml(f.selector)}</div>
        <div class="item-meta-row">
          <span class="item-meta">${escapeHtml(metaTags || f.kind)}</span>
          <button class="mini-copy-btn" type="button" title="Copy selector">Copy</button>
        </div>
      `;
      card.querySelector('.mini-copy-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyText(f.selector);
        showToast(`Copied ${f.selector}`);
      });
      card.addEventListener('click', () => api.flashField(f.selector, f.frameIndex));
      els.fieldsList.appendChild(card);
    }
  }

  function renderInspection(inspection, xrayVisible) {
    els.chkXray.checked = Boolean(xrayVisible);
    if (!inspection) {
      currentAllFields = [];
      els.inspectUrlSub.textContent = 'Scan the live page to extract inputs and tables';
      els.statInputs.textContent = '0';
      els.statTables.textContent = '0';
      els.statActions.textContent = '0';
      els.statFrames.textContent = '1';
      if (els.halfStatInputs) els.halfStatInputs.textContent = '0';
      if (els.halfStatTables) els.halfStatTables.textContent = '0';
      if (els.halfStatActions) els.halfStatActions.textContent = '0';
      els.tablesList.innerHTML =
        'Click <strong>Inspect</strong> in the toolbar to map form fields, labels, and table columns.';
      els.tablesList.className = 'list-stack empty-state';
      renderFilteredFields();
      els.blueprintPreview.textContent = 'Not inspected yet.';
      return;
    }

    const frames = inspection.frames || [];
    currentAllFields = frames.flatMap((f) =>
      (f.fields || []).map((fld) => ({ ...fld, frameIndex: f.frameIndex || 0 }))
    );
    const allTables = frames.flatMap((f) =>
      (f.tables || []).map((t) => ({ ...t, frameIndex: f.frameIndex || 0 }))
    );

    const inputsCount = currentAllFields.filter((f) => f.kind === 'input').length;
    const actionsCount = currentAllFields.filter((f) => f.kind === 'action').length;

    els.inspectUrlSub.textContent = inspection.title || inspection.url || 'Inspected page';
    els.statInputs.textContent = String(inputsCount);
    els.statTables.textContent = String(allTables.length);
    els.statActions.textContent = String(actionsCount);
    els.statFrames.textContent = String(frames.length || 1);
    if (els.halfStatInputs) els.halfStatInputs.textContent = String(inputsCount);
    if (els.halfStatTables) els.halfStatTables.textContent = String(allTables.length);
    if (els.halfStatActions) els.halfStatActions.textContent = String(actionsCount);

    if (allTables.length === 0) {
      els.tablesList.className = 'list-stack';
      els.tablesList.innerHTML = '<div class="empty-hint">No data tables detected on this page.</div>';
    } else {
      els.tablesList.className = 'list-stack';
      els.tablesList.innerHTML = '';
      for (const t of allTables) {
        const card = document.createElement('div');
        card.className = 'item-card';
        const keyTxt = t.rowKeyColumn ? `Key: ${t.rowKeyColumn.header}` : 'No key column';
        card.innerHTML = `
          <div class="item-top">
            <span class="item-title">Table #${t.tableIndex + 1} · ${t.rowCount} rows</span>
            <span class="type-tag req">${escapeHtml(keyTxt)}</span>
          </div>
          <div class="item-sub">${escapeHtml(t.headers.join(' | '))}</div>
        `;
        card.addEventListener('click', () => api.flashField(t.selector, t.frameIndex));
        els.tablesList.appendChild(card);
      }
    }

    renderFilteredFields();
    els.blueprintPreview.textContent = JSON.stringify(inspection.compactBlueprint, null, 2);
  }

  function renderJob(job) {
    const isRunningNow =
      job && ['running', 'waiting_reload', 'resuming', 'submit_guard'].includes(job.status);
    els.btnKillSwitch.classList.toggle('is-active', Boolean(isRunningNow));
    if (els.btnPeekStop) {
      els.btnPeekStop.classList.toggle('is-active', Boolean(isRunningNow));
    }

    if (!job) {
      els.jobTabBadge.classList.add('hidden');
      els.jobStatusPill.textContent = 'Idle';
      els.jobStatusPill.className = 'pill pill-idle';
      if (els.peekJobStatus) {
        els.peekJobStatus.textContent = 'IDLE';
        els.peekJobStatus.className = 'pill pill-idle';
      }
      if (els.peekJobProgress) els.peekJobProgress.textContent = '0 / 0';
      els.jobMeta.textContent = 'No active workflow on this tab.';
      els.jobProgressFill.style.width = '0%';
      els.jobProgressText.textContent = '0 / 0 completed';
      els.jobProgressPct.textContent = '0%';
      els.submitGuardBanner.classList.add('hidden');
      els.btnConfirmSubmit.classList.add('hidden');
      els.completedKeysCount.textContent = '0';
      els.failedKeysCount.textContent = '0';
      els.completedKeysList.innerHTML = '<span class="empty-hint">None</span>';
      els.failedKeysList.innerHTML = '<span class="empty-hint">None</span>';
      els.jobLogsList.innerHTML = '<span class="empty-hint">No activity yet</span>';
      return;
    }

    let pillCls = 'pill-idle';
    switch (job.status) {
      case 'running': pillCls = 'pill-running'; break;
      case 'waiting_reload':
      case 'resuming': pillCls = 'pill-waiting'; break;
      case 'submit_guard': pillCls = 'pill-guard'; break;
      case 'stopped':
      case 'error': pillCls = 'pill-stopped'; break;
      case 'completed': pillCls = 'pill-done'; break;
      default: break;
    }

    els.jobStatusPill.textContent = job.status.replace('_', ' ').toUpperCase();
    els.jobStatusPill.className = `pill ${pillCls}`;
    els.jobMeta.textContent = `${job.scopeKey} · ${job.currentStep || ''} (Pass #${job.runCount || 1})`;

    const done = (job.completedKeys || []).length;
    const total = job.totalCount || 0;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    els.jobProgressFill.style.width = `${pct}%`;
    els.jobProgressText.textContent = `${done}${total ? ` / ${total}` : ''} completed · ${(job.failedKeys || []).length} failed`;
    els.jobProgressPct.textContent = `${pct}%`;

    els.jobTabBadge.textContent = total > 0 ? `${done}/${total}` : String(done);
    els.jobTabBadge.classList.remove('hidden');

    if (els.peekJobStatus) {
      els.peekJobStatus.textContent = job.status.replace('_', ' ').toUpperCase();
      els.peekJobStatus.className = `pill ${pillCls}`;
    }
    if (els.peekJobProgress) {
      els.peekJobProgress.textContent = total > 0 ? `${done}/${total}` : `${done} done`;
    }

    const atGuard = job.status === 'submit_guard';
    els.submitGuardBanner.classList.toggle('hidden', !atGuard);
    els.btnConfirmSubmit.classList.toggle('hidden', !atGuard);

    els.completedKeysCount.textContent = String(done);
    els.completedKeysList.innerHTML = done
      ? job.completedKeys.map((k) => `<span class="key-chip">${escapeHtml(k)}</span>`).join('')
      : '<span class="empty-hint">None</span>';

    const failed = job.failedKeys || [];
    els.failedKeysCount.textContent = String(failed.length);
    els.failedKeysList.innerHTML = failed.length
      ? failed.map((f) => `<span class="key-chip fail">${escapeHtml(f.key)}: ${escapeHtml(f.reason)}</span>`).join('')
      : '<span class="empty-hint">None</span>';

    const logs = job.logs || [];
    els.jobLogsList.innerHTML = logs.length
      ? logs
          .slice(-60)
          .map((l) => `<div>[${new Date(l.ts).toLocaleTimeString()}] ${escapeHtml(l.message)}</div>`)
          .join('')
      : '<span class="empty-hint">No activity yet</span>';
    els.jobLogsList.scrollTop = els.jobLogsList.scrollHeight;
  }

  function triggerWebFileDownload(filename, content) {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function setRecipeEditMode(recipe = null) {
    editingRecipeId = recipe && recipe.id ? recipe.id : null;
    if (els.recipeFormTitle) {
      els.recipeFormTitle.textContent = editingRecipeId ? `Editing: ${recipe.name}` : 'Save Script to Library';
    }
    if (els.btnSaveRecipe) {
      els.btnSaveRecipe.textContent = editingRecipeId ? 'Update Script' : 'Save Script';
    }
    if (els.btnCancelRecipeEdit) {
      els.btnCancelRecipeEdit.classList.toggle('hidden', !editingRecipeId);
    }
  }

  function applyRecipeToEditor(r) {
    els.scriptInput.value = r.script || '';
    if (els.halfScriptInput) els.halfScriptInput.value = r.script || '';
    els.dataInput.value = r.rawData || '';
    els.chkSubmitGuard.checked = r.submitGuard !== false;
    els.chkPersistent.checked = Boolean(r.persistent);
    els.selScopeMode.value = r.scopeMode || 'origin';
    els.selErrorMode.value = r.errorMode || 'continue';
    if (els.recipeName) els.recipeName.value = r.name || '';
    if (els.recipeDesc) els.recipeDesc.value = r.description || '';
    updateDataPreview();
  }

  async function refreshRecipes() {
    const recipes = await api.listRecipes();
    if (!recipes.length) {
      els.recipesList.className = 'list-stack list-tall empty-state';
      els.recipesList.innerHTML = 'No saved scripts yet. Save your active script above for 1-tap reuse.';
      return;
    }
    els.recipesList.className = 'list-stack list-tall';
    els.recipesList.innerHTML = '';
    for (const r of recipes) {
      const card = document.createElement('div');
      card.className = 'item-card';
      const subDisplay = r.description || (r.urlPattern && r.urlPattern !== '*' ? formatCleanHost(r.urlPattern) : 'All sites');
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">${escapeHtml(r.name)}</span>
          <button class="persist-toggle-pill ${r.persistent ? 'on' : ''}" type="button" title="Toggle reload auto-resume">
            ${r.persistent ? 'Auto-Resume: ON' : 'Auto-Resume: OFF'}
          </button>
        </div>
        <div class="hist-sub">${escapeHtml(subDisplay)}</div>
        <div class="btn-row" style="margin-top:8px;">
          <button class="btn btn-xs btn-primary run-btn" type="button">▶ Run</button>
          <button class="btn btn-xs btn-secondary load-btn" type="button">Edit</button>
          <button class="btn btn-xs btn-secondary export-btn" type="button">Export</button>
          <button class="btn btn-xs btn-secondary del-btn" type="button" aria-label="Delete script">×</button>
        </div>
      `;
      card.querySelector('.run-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!String(r.script || '').trim()) {
          showToast('Saved script has no code', true);
          return;
        }
        applyRecipeToEditor(r);
        await api.startJob({
          script: r.script,
          rawData: r.rawData || '',
          submitGuard: r.submitGuard !== false,
          persistent: Boolean(r.persistent),
          scopeMode: r.scopeMode || 'origin',
          errorMode: r.errorMode || 'continue',
        });
        switchDrawerPanel('job');
        if (isCompactMobile()) {
          await setDrawerSnap('peek', true);
        }
        showToast(`Running "${r.name}"`);
      });
      card.querySelector('.persist-toggle-pill').addEventListener('click', async (e) => {
        e.stopPropagation();
        const nextPersistent = !Boolean(r.persistent);
        await api.saveRecipe({
          ...r,
          persistent: nextPersistent,
        });
        await refreshRecipes();
        showToast(`"${r.name}" Auto-Resume ${nextPersistent ? 'enabled' : 'disabled'}`);
      });
      card.querySelector('.load-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        applyRecipeToEditor(r);
        setRecipeEditMode(r);
        switchDrawerPanel('script');
        showToast(`Loaded "${r.name}" into editor`);
      });
      card.querySelector('.export-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (api.exportRecipeFile) {
          const res = await api.exportRecipeFile(r);
          if (!res.canceled) showToast(`Exported ${r.name}.autodom.json`);
        } else {
          const slug = String(r.name || 'workflow').toLowerCase().replace(/[^a-z0-9]+/g, '-');
          triggerWebFileDownload(`${slug}.autodom.json`, JSON.stringify({ format: 'autodom-recipe', version: 1, ...r }, null, 2));
          showToast(`Exported ${slug}.autodom.json`);
        }
      });
      card.querySelector('.del-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (editingRecipeId === r.id) setRecipeEditMode(null);
        await api.deleteRecipe(r.id);
        refreshRecipes();
      });
      els.recipesList.appendChild(card);
    }
  }

  let lastAutoVaultOrigin = '';

  async function refreshVault() {
    if (!api.listCredentials) return;
    const [creds, settings] = await Promise.all([
      api.listCredentials(null),
      api.getVaultSettings ? api.getVaultSettings() : Promise.resolve({ offerSave: true, autoFillSingle: false }),
    ]);

    els.chkOfferSave.checked = settings.offerSave !== false;
    els.chkAutofillSingle.checked = Boolean(settings.autoFillSingle);
    els.vaultCountBadge.textContent = String((creds || []).length);

    const activeOrigin = getHttpOrigin(shellState?.activeTab?.url);
    if (document.activeElement !== els.vaultOrigin) {
      const curVal = els.vaultOrigin.value.trim();
      if (!curVal || curVal === 'file://' || curVal.startsWith('file://') || curVal === lastAutoVaultOrigin) {
        els.vaultOrigin.value = activeOrigin;
        lastAutoVaultOrigin = activeOrigin;
      }
    }

    if (!creds || !creds.length) {
      els.vaultList.className = 'list-stack list-tall empty-state';
      els.vaultList.innerHTML = 'No saved logins yet. Sign into any portal or add credentials above.';
      return;
    }

    els.vaultList.className = 'list-stack list-tall';
    els.vaultList.innerHTML = '';
    for (const c of creds) {
      const isCurrentSite = activeOrigin && c.origin === activeOrigin;
      const card = document.createElement('div');
      card.className = `item-card ${isCurrentSite ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">${escapeHtml(c.username || c.label)}</span>
          <span class="type-tag ${isCurrentSite ? 'req' : ''}">${isCurrentSite ? 'This Site' : escapeHtml(c.label || c.origin)}</span>
        </div>
        <div class="item-sub">${escapeHtml(c.origin)}</div>
        <div class="item-meta-row" style="margin-top:6px;">
          <span class="item-meta pw-mask">••••••••</span>
          <div class="btn-row-tight">
            ${isCurrentSite ? '<button class="btn btn-xs btn-primary fill-btn" type="button">Fill</button>' : ''}
            <button class="btn btn-xs btn-secondary reveal-btn" type="button">Show</button>
            <button class="btn btn-xs btn-secondary copy-pw-btn" type="button">Copy</button>
            <button class="btn btn-xs btn-secondary del-pw-btn" type="button">Delete</button>
          </div>
        </div>
      `;
      let shown = false;
      const maskEl = card.querySelector('.pw-mask');
      const revealBtn = card.querySelector('.reveal-btn');
      revealBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        shown = !shown;
        maskEl.textContent = shown ? c.password : '••••••••';
        revealBtn.textContent = shown ? 'Hide' : 'Show';
      });
      card.querySelector('.copy-pw-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyText(c.password);
        showToast('Password copied');
      });
      card.querySelector('.del-pw-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.deleteCredential(c.id);
        await refreshVault();
        showToast('Deleted credential');
      });
      const fillBtn = card.querySelector('.fill-btn');
      if (fillBtn) {
        fillBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const res = await api.autofillCredential(c.id);
          if (res && res.filled) showToast(`Filled login for ${c.username}`);
          else showToast(res?.reason || 'No password fields found on page', true);
        });
      }
      els.vaultList.appendChild(card);
    }
  }

  function applyShellTheme(mode) {
    const clean = mode === 'amoled' || mode === 'dark' ? mode : 'off';
    if (clean === 'off') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', clean);
    }
    try {
      localStorage.setItem('autodom_app_theme', clean);
    } catch {
      // ignore storage errors
    }
  }

  function renderState(state) {
    shellState = state;
    applyShellTheme(state?.appTheme || 'off');
    renderTabs(state);
    els.drawer.classList.toggle('collapsed', !state.drawerOpen);
    if (state.drawerSnap) {
      applySheetSnapUi(state.drawerSnap);
    }
    if (state.drawerWidth && !isCompactMobile()) {
      els.drawer.style.width = `${state.drawerWidth}px`;
      els.drawer.style.height = '';
    }

    const tabSummary = (state.tabs || []).find((t) => t.id === state.activeTabId);
    const isLoading = Boolean(tabSummary?.isLoading);
    els.loadingBar.classList.toggle('hidden', !isLoading);
    if (els.iconReload && els.iconStopLoad) {
      els.iconReload.classList.toggle('hidden', isLoading);
      els.iconStopLoad.classList.toggle('hidden', !isLoading);
    }

    if (els.presetCard) {
      els.presetCard.classList.toggle('hidden', !state.e2eMode);
    }

    if (state.activeTab) {
      if (document.activeElement !== els.urlInput) {
        els.urlInput.value = isInternalStartPage(state.activeTab.url) ? '' : (state.activeTab.url || '');
      }
      syncUrlClearBtn();
      if (els.chromeHeader) {
        els.chromeHeader.classList.toggle('is-private', Boolean(state.activeTab.isPrivate));
      }
      updateOriginBadge(state.activeTab.url, state.activeTab);
      els.btnBack.disabled = !tabSummary?.canGoBack;
      els.btnForward.disabled = !tabSummary?.canGoForward;
      const isDesktop = Boolean(state.activeTab.desktopMode);
      els.btnDesktopMode.classList.toggle('is-active', isDesktop);
      if (els.btnFitMobile) {
        els.btnFitMobile.classList.toggle('is-active', !isDesktop);
      }
      const blockedCount = state.activeTab.blockedCount || 0;
      if (els.shieldsCountBadge) {
        els.shieldsCountBadge.textContent = String(blockedCount);
        els.shieldsCountBadge.classList.toggle('hidden', blockedCount <= 0);
      }
      if (els.btnShields) {
        els.btnShields.classList.toggle('is-off', state.activeTab.shieldsEnabled === false);
      }
      if (els.btnBookmarkStar) {
        const bm = Boolean(state.activeTab.isBookmarked);
        els.btnBookmarkStar.textContent = bm ? '★' : '☆';
        els.btnBookmarkStar.classList.toggle('is-bookmarked', bm);
      }
      if (els.btnMenuBookmark) {
        els.btnMenuBookmark.textContent = state.activeTab.isBookmarked ? 'Bookmarked ★' : 'Bookmark Page';
      }
      const hiddenCount = Number(state.activeTab.hiddenCount) || 0;
      if (els.hiddenElementsCount) els.hiddenElementsCount.textContent = String(hiddenCount);
      if (els.btnUnhideElements) els.btnUnhideElements.classList.toggle('hidden', hiddenCount <= 0);
      const appTheme = state.appTheme || state.activeTab.darkMode || 'off';
      if (els.btnMenuDarkMode) {
        els.btnMenuDarkMode.textContent = appTheme === 'amoled' ? 'Dark Mode: AMOLED' : appTheme === 'dark' ? 'Dark Mode: Dark' : 'Dark Mode: Off';
        els.btnMenuDarkMode.classList.toggle('is-active', appTheme !== 'off');
      }
      els.passwordsDot.classList.toggle(
        'hidden',
        !(state.activeTab.siteCredentialsCount > 0 || state.pendingSaveCredential)
      );
      if (cachedPageFilesTabId !== state.activeTab.id) {
        selectedPageFileUrls.clear();
        if (els.chkPfSelectAll) els.chkPfSelectAll.checked = false;
        resetPageFilesFilter();
      }
      cachedPageFilesTabId = state.activeTab.id;
      if (Array.isArray(state.activeTab.pageFiles)) {
        const list = setActivePageFiles(state.activeTab.id, state.activeTab.pageFiles);
        updatePageFilesBadges(list.length);
      } else {
        updatePageFilesBadges(state.activeTab.pageFilesCount || 0);
      }
      renderInspection(state.activeTab.lastInspection, state.activeTab.xrayVisible);
    }

    if (els.btnImmersive) els.btnImmersive.classList.toggle('is-active', Boolean(state.immersiveMode));
    if (els.btnMenuImmersive) els.btnMenuImmersive.classList.toggle('is-active', Boolean(state.immersiveMode));

    syncResponsiveToolbar();

    if (state.pendingSaveCredential) {
      els.savePasswordBar.classList.remove('hidden');
      els.savePwUser.textContent = state.pendingSaveCredential.username || '(account)';
      els.savePwOrigin.textContent = state.pendingSaveCredential.origin || '';
    } else {
      els.savePasswordBar.classList.add('hidden');
    }

    renderJob(state.activeJob);
    refreshVault();
    if (!els.browserHub.classList.contains('hidden')) {
      if (activeHubTab === 'shields') refreshShields();
      else if (activeHubTab === 'bookmarks') refreshBookmarks();
      else if (activeHubTab === 'history') refreshHistory();
      else if (activeHubTab === 'page-files') {
        if (Array.isArray(state.activeTab?.pageFiles)) {
          renderPageFilesList();
        } else {
          refreshPageFiles(false);
        }
      }
    }
  }

  // Draggable Drawer Resize
  if (els.resizeHandle) {
    let dragging = false;
    let raf = null;
    els.resizeHandle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      dragging = true;
      document.body.style.cursor = 'col-resize';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const newWidth = Math.max(340, Math.min(680, window.innerWidth - e.clientX));
      els.drawer.style.width = `${newWidth}px`;
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = null;
          api.setDrawerOpen(true, newWidth);
        });
      }
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      document.body.style.cursor = '';
    });
  }

  // Draggable Mobile Bottom Sheet (3 snap heights: peek 12%, half 45%, full 88%)
  if (els.sheetDragHandle) {
    let sheetDragging = false;
    let startY = 0;
    let startHeight = 0;
    let dragRaf = null;

    const getClientY = (e) => (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY);

    const startSheetDrag = (e) => {
      if (!isCompactMobile()) return;
      sheetDragging = true;
      startY = getClientY(e);
      startHeight = els.drawer.getBoundingClientRect().height;
      els.drawer.classList.add('dragging');
    };

    const moveSheetDrag = (e) => {
      if (!sheetDragging) return;
      const vh = window.innerHeight || 800;
      const dy = startY - getClientY(e);
      const nextH = Math.max(64, Math.min(Math.round(vh * 0.92), Math.round(startHeight + dy)));
      els.drawer.style.height = `${nextH}px`;
      if (!dragRaf && typeof window.__autodomForcePushInsets === 'function') {
        dragRaf = requestAnimationFrame(() => {
          dragRaf = null;
          window.__autodomForcePushInsets();
        });
      }
    };

    const endSheetDrag = () => {
      if (!sheetDragging) return;
      sheetDragging = false;
      els.drawer.classList.remove('dragging');
      const vh = window.innerHeight || 800;
      const currentH = els.drawer.getBoundingClientRect().height;
      els.drawer.style.height = '';

      if (currentH < vh * 0.07) {
        setDrawerSnap(currentSheetSnap, false);
        return;
      }

      const targets = [
        { snap: 'peek', px: vh * 0.12 },
        { snap: 'half', px: vh * 0.45 },
        { snap: 'full', px: vh * 0.88 },
      ];
      let best = targets[1];
      let bestDist = Infinity;
      for (const t of targets) {
        const d = Math.abs(currentH - t.px);
        if (d < bestDist) {
          bestDist = d;
          best = t;
        }
      }
      setDrawerSnap(best.snap, true);
    };

    els.sheetDragHandle.addEventListener('touchstart', startSheetDrag, { passive: true });
    els.sheetDragHandle.addEventListener('mousedown', startSheetDrag);
    window.addEventListener('touchmove', moveSheetDrag, { passive: true });
    window.addEventListener('mousemove', moveSheetDrag);
    window.addEventListener('touchend', endSheetDrag);
    window.addEventListener('mouseup', endSheetDrag);
  }

  for (const pill of els.snapPills) {
    pill.addEventListener('click', () => {
      setDrawerSnap(pill.dataset.snap || 'half', true);
    });
  }
  if (els.btnPeekStop) {
    els.btnPeekStop.addEventListener('click', () => api.stopAll());
  }
  if (els.btnSheetClose) {
    els.btnSheetClose.addEventListener('click', () => setDrawerSnap(currentSheetSnap, false));
  }

  window.addEventListener('resize', syncResponsiveToolbar);

  // Global Keyboard Shortcuts
  function openFindBar() {
    closeHub();
    if (els.chromeHeader) els.chromeHeader.classList.remove('chrome-hidden');
    els.findBar.classList.remove('hidden');
    syncResponsiveToolbar();
    els.findInput.focus();
    els.findInput.select();
  }

  function closeFindBar() {
    els.findBar.classList.add('hidden');
    if (api.stopFindInPage) api.stopFindInPage();
    els.findCount.textContent = '0 / 0';
    syncResponsiveToolbar();
  }

  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      if (els.chromeHeader) els.chromeHeader.classList.remove('chrome-hidden');
      syncResponsiveToolbar();
      els.urlInput.focus();
      els.urlInput.select();
    } else if (mod && e.key.toLowerCase() === 't' && !e.shiftKey) {
      e.preventDefault();
      api.newTab();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      api.newTab('', { isPrivate: true });
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 't') {
      e.preventDefault();
      if (api.reopenClosedTab) api.reopenClosedTab();
    } else if (mod && e.key.toLowerCase() === 'f') {
      e.preventDefault();
      openFindBar();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      els.btnInspect.click();
    } else if (e.key === 'Escape' && !els.findBar.classList.contains('hidden')) {
      closeFindBar();
    } else if (e.key === 'Escape' && !els.browserHub.classList.contains('hidden')) {
      closeHub();
    }
  });

  function extractUserScriptMeta(code) {
    const match = String(code || '').match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/);
    if (!match) return null;
    const meta = { name: '', description: '', match: '' };
    for (const line of match[1].split(/\r?\n/)) {
      const m = line.match(/^\s*\/\/\s*@(\S+)\s+(.+?)\s*$/);
      if (!m) continue;
      if (m[1] === 'name' && !meta.name) meta.name = m[2];
      else if (m[1] === 'description' && !meta.description) meta.description = m[2];
      else if (m[1] === 'match' && !meta.match) meta.match = m[2];
    }
    return meta;
  }

  els.btnLoadJs.addEventListener('click', () => els.scriptFileInput.click());
  els.scriptFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const content = await file.text();
      els.scriptInput.value = content;
      if (els.halfScriptInput) els.halfScriptInput.value = content;
      const meta = extractUserScriptMeta(content);
      if (meta) {
        if (!els.recipeName.value.trim() && meta.name) els.recipeName.value = meta.name;
        if (!els.recipeDesc.value.trim() && meta.description) els.recipeDesc.value = meta.description;
      }
      showToast(`Loaded ${file.name}`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.scriptFileInput.value = '';
    }
  });

  // Tab indentation in Script Editor
  els.scriptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = els.scriptInput.selectionStart;
      const end = els.scriptInput.selectionEnd;
      els.scriptInput.setRangeText('  ', start, end, 'end');
    }
  });

  els.selSnippet.addEventListener('change', () => {
    const key = els.selSnippet.value;
    if (!key || !SNIPPETS[key]) return;
    const snippet = SNIPPETS[key];
    const start = els.scriptInput.selectionStart ?? els.scriptInput.value.length;
    const prefix = els.scriptInput.value && !els.scriptInput.value.endsWith('\n') ? '\n' : '';
    els.scriptInput.setRangeText(prefix + snippet + '\n', start, start, 'end');
    els.selSnippet.value = '';
    els.scriptInput.focus();
  });

  // Navigation & Top Bar Events
  els.btnNewTab.addEventListener('click', () => {
    switchDrawerPanel('inspect');
    api.newTab();
  });
  if (els.btnNewPrivateTop) {
    els.btnNewPrivateTop.addEventListener('click', () => {
      switchDrawerPanel('inspect');
      api.newTab('', { isPrivate: true });
    });
  }
  if (els.btnReopenClosedTop) {
    els.btnReopenClosedTop.addEventListener('click', () => api.reopenClosedTab && api.reopenClosedTab());
  }
  els.btnBack.addEventListener('click', () => api.goBack());
  els.btnForward.addEventListener('click', () => api.goForward());
  els.btnReload.addEventListener('click', () => {
    const activeTabSummary = (shellState?.tabs || []).find((t) => t.id === shellState?.activeTabId);
    if (activeTabSummary?.isLoading && api.stopLoading) api.stopLoading();
    else api.reload();
  });
  let urlJustFocused = false;
  let urlFocusedAt = 0;
  function syncUrlClearBtn() {
    if (!els.btnUrlClear || !els.urlInput) return;
    const show = document.activeElement === els.urlInput && Boolean(els.urlInput.value);
    els.btnUrlClear.classList.toggle('hidden', !show);
  }
  function selectAllUrlInput() {
    if (!els.urlInput) return;
    try {
      els.urlInput.select();
      if (typeof els.urlInput.setSelectionRange === 'function') {
        els.urlInput.setSelectionRange(0, els.urlInput.value.length);
      }
    } catch {
      // ignore
    }
  }
  if (els.urlInput) {
    const armUrlFocusSelect = () => {
      if (document.activeElement !== els.urlInput) {
        urlJustFocused = true;
        urlFocusedAt = Date.now();
      }
    };
    els.urlInput.addEventListener('pointerdown', armUrlFocusSelect);
    els.urlInput.addEventListener('mousedown', armUrlFocusSelect);
    els.urlInput.addEventListener('focus', () => {
      urlJustFocused = true;
      urlFocusedAt = Date.now();
      syncUrlClearBtn();
      selectAllUrlInput();
      requestAnimationFrame(() => {
        if (document.activeElement === els.urlInput && urlJustFocused) {
          selectAllUrlInput();
        }
      });
      setTimeout(() => {
        if (document.activeElement === els.urlInput && urlJustFocused) {
          selectAllUrlInput();
        }
      }, 25);
    });
    els.urlInput.addEventListener('mouseup', (e) => {
      if (urlJustFocused || Date.now() - urlFocusedAt < 250) {
        e.preventDefault();
        selectAllUrlInput();
      }
    });
    els.urlInput.addEventListener('click', () => {
      if (urlJustFocused || Date.now() - urlFocusedAt < 250) {
        urlJustFocused = false;
        selectAllUrlInput();
      }
    });
    els.urlInput.addEventListener('input', () => {
      urlJustFocused = false;
      urlFocusedAt = 0;
      syncUrlClearBtn();
    });
    els.urlInput.addEventListener('blur', () => {
      urlJustFocused = false;
      urlFocusedAt = 0;
      syncUrlClearBtn();
    });
  }
  if (els.btnUrlClear) {
    els.btnUrlClear.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    els.btnUrlClear.addEventListener('click', () => {
      els.urlInput.value = '';
      urlJustFocused = false;
      syncUrlClearBtn();
      els.urlInput.focus();
    });
  }

  els.btnHome.addEventListener('click', () => api.navigate('autodom://home'));
  els.urlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    api.navigate(els.urlInput.value);
    els.urlInput.blur();
    syncUrlClearBtn();
  });

  if (els.btnShields) {
    els.btnShields.addEventListener('click', () => openHub('shields'));
  }
  if (els.btnTabSwitcher) {
    els.btnTabSwitcher.addEventListener('click', () => openHub('tabs'));
  }
  if (els.btnBrowserMenu) {
    els.btnBrowserMenu.addEventListener('click', () => openHub('menu'));
  }
  if (els.btnFindPage) {
    els.btnFindPage.addEventListener('click', openFindBar);
  }
  if (els.btnDownloads) {
    els.btnDownloads.addEventListener('click', () => openHub('downloads'));
  }
  const toggleImmersiveAction = async () => {
    if (!api.setImmersive) return;
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    if (els.findBar && !els.findBar.classList.contains('hidden')) {
      els.findBar.classList.add('hidden');
      if (api.stopFindInPage) api.stopFindInPage();
    }
    closeHub();
    const next = !shellState?.immersiveMode;
    await api.setImmersive(next);
  };
  if (els.btnImmersive) {
    els.btnImmersive.addEventListener('click', toggleImmersiveAction);
  }

  // Swipe-to-Switch Tabs on Top URL/Header Bar & Bottom Thumb Bar
  let suppressSwipeClickUntil = 0;
  function cycleActiveTabByDelta(delta) {
    const tabArr = shellState?.tabs || [];
    if (tabArr.length < 2) return false;
    const curIdx = tabArr.findIndex((t) => t.id === shellState.activeTabId);
    const start = curIdx >= 0 ? curIdx : 0;
    const nextIdx = (start + delta + tabArr.length) % tabArr.length;
    const nextTab = tabArr[nextIdx];
    if (!nextTab) return false;
    api.switchTab(nextTab.id);
    const title = isInternalStartPage(nextTab.url) ? 'Start Page' : (nextTab.title || formatCleanHost(nextTab.url) || 'Tab');
    showToast(`Tab ${nextIdx + 1}/${tabArr.length}: ${title}`);
    return true;
  }

  function bindHorizontalTabSwipe(el) {
    if (!el) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    el.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) return;
      if (e.target && e.target.closest && e.target.closest('#tabs-list')) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      tracking = true;
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (!tracking || !e.changedTouches || !e.changedTouches.length) return;
      tracking = false;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        if (cycleActiveTabByDelta(dx < 0 ? 1 : -1)) {
          suppressSwipeClickUntil = Date.now() + 320;
        }
      }
    }, { passive: true });
    el.addEventListener('click', (e) => {
      if (Date.now() < suppressSwipeClickUntil) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, true);
  }
  bindHorizontalTabSwipe(els.chromeHeader);
  bindHorizontalTabSwipe(els.mobileThumbBar);
  if (els.btnBookmarkStar) {
    els.btnBookmarkStar.addEventListener('click', async () => {
      if (!api.toggleBookmark || !shellState?.activeTab?.url) return;
      const res = await api.toggleBookmark({
        title: shellState.activeTab.title,
        url: shellState.activeTab.url,
        folder: 'General',
      });
      showToast(res.bookmarked ? 'Bookmarked page' : 'Removed bookmark');
    });
  }

  // Find Bar Listeners
  if (els.findInput) {
    els.findInput.addEventListener('input', () => {
      const q = els.findInput.value;
      if (!q) {
        if (api.stopFindInPage) api.stopFindInPage();
        els.findCount.textContent = '0 / 0';
      } else if (api.findInPage) {
        api.findInPage(q, { findNext: false, forward: true });
      }
    });
    els.findInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && els.findInput.value && api.findInPage) {
        e.preventDefault();
        api.findInPage(els.findInput.value, { findNext: true, forward: !e.shiftKey });
      }
    });
  }
  if (els.btnFindPrev) {
    els.btnFindPrev.addEventListener('click', () => {
      if (els.findInput.value && api.findInPage) api.findInPage(els.findInput.value, { findNext: true, forward: false });
    });
  }
  if (els.btnFindNext) {
    els.btnFindNext.addEventListener('click', () => {
      if (els.findInput.value && api.findInPage) api.findInPage(els.findInput.value, { findNext: true, forward: true });
    });
  }
  if (els.btnFindClose) {
    els.btnFindClose.addEventListener('click', closeFindBar);
  }

  els.btnInspect.addEventListener('click', async () => {
    await api.inspectPage({ showXRay: true });
    if (!shellState?.drawerOpen) {
      if (isCompactMobile()) {
        await setDrawerSnap('half', true);
      } else {
        await api.setDrawerOpen(true);
      }
    }
    switchDrawerPanel('inspect');
    showToast('Page schema extracted');
  });

  els.chkXray.addEventListener('change', () => {
    api.toggleXRay(els.chkXray.checked);
  });

  els.fieldSearch.addEventListener('input', renderFilteredFields);
  for (const chip of els.filterChips) {
    chip.addEventListener('click', () => {
      activeFieldFilter = chip.dataset.filter || 'all';
      for (const c of els.filterChips) c.classList.toggle('active', c === chip);
      renderFilteredFields();
    });
  }

  els.btnKillSwitch.addEventListener('click', () => api.stopAll());
  els.btnToggleDrawer.addEventListener('click', () => {
    const nextOpen = !shellState?.drawerOpen;
    if (isCompactMobile() && nextOpen) {
      setDrawerSnap(currentSheetSnap || 'half', true);
    } else {
      api.setDrawerOpen(nextOpen, undefined, currentSheetSnap);
    }
  });

  const applyViewportChoice = async (wantDesktop, forceFit = false) => {
    const payload = wantDesktop ? true : (forceFit ? { desktopMode: false, forceFit: true } : false);
    if (api.setDesktopMode) {
      const isDesktop = await api.setDesktopMode(payload);
      showToast(isDesktop ? 'Desktop Viewport mode enabled' : 'Fit Mobile mode enabled');
    } else if (api.toggleDesktopMode) {
      const isDesktop = await api.toggleDesktopMode();
      showToast(isDesktop ? 'Desktop Viewport mode enabled' : 'Fit Mobile mode enabled');
    }
  };

  if (els.btnFitMobile) {
    els.btnFitMobile.addEventListener('click', () => applyViewportChoice(false, true));
  }
  els.btnDesktopMode.addEventListener('click', () => applyViewportChoice(true, false));

  els.btnPasswords.addEventListener('click', async () => {
    if (!shellState?.drawerOpen || (isCompactMobile() && currentSheetSnap !== 'full')) {
      if (isCompactMobile()) {
        await setDrawerSnap('full', true);
      } else {
        await api.setDrawerOpen(true);
      }
    }
    switchDrawerPanel('logins');
    const httpOrigin = getHttpOrigin(shellState?.activeTab?.url);
    if (httpOrigin) {
      els.vaultOrigin.value = httpOrigin;
    } else if (els.vaultOrigin.value === 'file://') {
      els.vaultOrigin.value = '';
    }
    await refreshVault();
  });

  els.btnSavePwConfirm.addEventListener('click', async () => {
    const saved = await api.savePendingCredential();
    if (saved) {
      await refreshVault();
      showToast(`Saved login for ${saved.username || saved.origin}`);
    }
  });

  els.btnSavePwDismiss.addEventListener('click', () => api.dismissPendingCredential());

  els.chkOfferSave.addEventListener('change', () => {
    api.updateVaultSettings({ offerSave: els.chkOfferSave.checked });
  });

  els.chkAutofillSingle.addEventListener('change', () => {
    api.updateVaultSettings({ autoFillSingle: els.chkAutofillSingle.checked });
  });

  els.btnVaultSave.addEventListener('click', async () => {
    try {
      const origin = els.vaultOrigin.value.trim() || getHttpOrigin(shellState?.activeTab?.url) || '';
      const saved = await api.saveCredential({
        origin,
        username: els.vaultUsername.value.trim(),
        password: els.vaultPassword.value,
      });
      els.vaultUsername.value = '';
      els.vaultPassword.value = '';
      await refreshVault();
      showToast(`Saved credential for ${saved.origin}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  for (const btn of els.dtabs) {
    btn.addEventListener('click', () => switchDrawerPanel(btn.dataset.panel));
  }

  // Prompt Bridge Actions
  els.btnCopyPrompt.addEventListener('click', async () => {
    const res = await api.buildPrompt({
      userData: els.dataInput.value,
      submitGuard: els.chkSubmitGuard.checked,
      persistentMode: els.chkPersistent.checked,
    });
    await api.copyText(res.fullPrompt);
    const kb = (res.fullPrompt.length / 1024).toFixed(1);
    showToast(`Copied AI prompt (${kb} KB)`);
  });

  els.btnCopyJson.addEventListener('click', async () => {
    const res = await api.buildPrompt({ userData: '' });
    await api.copyText(res.blueprintJson);
    showToast('Copied Blueprint JSON');
  });

  // Script & Dry-Run Actions
  els.dataInput.addEventListener('input', updateDataPreview);
  els.scriptInput.addEventListener('input', () => {
    if (els.halfScriptInput && els.halfScriptInput.value !== els.scriptInput.value) {
      els.halfScriptInput.value = els.scriptInput.value;
    }
  });
  if (els.halfScriptInput) {
    els.halfScriptInput.addEventListener('input', () => {
      if (els.scriptInput.value !== els.halfScriptInput.value) {
        els.scriptInput.value = els.halfScriptInput.value;
      }
    });
  }

  if (els.btnHalfInspect) {
    els.btnHalfInspect.addEventListener('click', () => els.btnInspect.click());
  }
  if (els.btnHalfCopyBlueprint) {
    els.btnHalfCopyBlueprint.addEventListener('click', () => els.btnCopyPrompt.click());
  }
  if (els.btnHalfDryRun) {
    els.btnHalfDryRun.addEventListener('click', () => els.btnDryRun.click());
  }
  if (els.btnHalfRun) {
    els.btnHalfRun.addEventListener('click', async () => {
      els.btnRunJob.click();
      if (isCompactMobile() && els.scriptInput.value.trim()) {
        await setDrawerSnap('peek', true);
      }
    });
  }

  async function loadPreset(kind) {
    const preset = await api.getDemoPreset(kind);
    els.scriptInput.value = preset.script;
    if (els.halfScriptInput) els.halfScriptInput.value = preset.script;
    els.dataInput.value = preset.rawData;
    els.chkSubmitGuard.checked = preset.submitGuard;
    els.selScopeMode.value = preset.scopeMode;
    els.chkPersistent.checked = true;
    updateDataPreview();
    await api.navigate(preset.url);
    showToast(`Loaded ${preset.name}`);
  }

  els.btnPresetMarks.addEventListener('click', () => loadPreset('marks'));
  els.btnPresetSpa.addEventListener('click', () => loadPreset('spa'));
  els.btnClearOverlays.addEventListener('click', () => api.clearOverlays());

  els.btnDryRun.addEventListener('click', async () => {
    const script = els.scriptInput.value.trim();
    if (!script) {
      showToast('Paste a script first', true);
      return;
    }
    const res = await api.runDryRun({
      script,
      rawData: els.dataInput.value,
      submitGuard: els.chkSubmitGuard.checked,
    });
    const actions = res.actions || [];
    const sets = actions.filter((a) => a.kind === 'setValue' && a.valid).length;
    const submits = actions.filter((a) => a.kind === 'submit').length;
    const issues = actions.filter((a) => !a.valid);

    els.dryRunReport.classList.remove('hidden');
    els.dryRunReport.innerHTML = `
      <div><strong>Dry-Run Preview:</strong> ${sets} field write(s), ${submits} guarded submit(s), ${issues.length} warning(s)</div>
      ${
        res.error
          ? `<div style="color:#dc2626;margin-top:4px;">Error: ${escapeHtml(res.error)}</div>`
          : ''
      }
      ${issues
        .map((i) => `<div style="color:#dc2626;margin-top:3px;">${escapeHtml(i.label || i.selector)}: ${escapeHtml(i.warning || 'Invalid')}</div>`)
        .join('')}
    `;
    showToast(`Dry-Run highlighted ${sets} targets`);
  });

  els.btnRunJob.addEventListener('click', async () => {
    const script = els.scriptInput.value.trim();
    if (!script) {
      showToast('Paste a script first', true);
      return;
    }
    await api.startJob({
      script,
      rawData: els.dataInput.value,
      submitGuard: els.chkSubmitGuard.checked,
      persistent: els.chkPersistent.checked,
      scopeMode: els.selScopeMode.value,
      errorMode: els.selErrorMode.value,
    });
    switchDrawerPanel('job');
  });

  // Job Controls
  els.btnConfirmSubmit.addEventListener('click', async () => {
    els.btnConfirmSubmit.disabled = true;
    try {
      await api.confirmSubmitGuard();
    } finally {
      els.btnConfirmSubmit.disabled = false;
    }
  });
  els.btnPauseJob.addEventListener('click', () => api.pauseJob());
  els.btnResumeJob.addEventListener('click', () => api.resumeJob());
  els.btnStopJob.addEventListener('click', () => api.stopAll());

  // Saved Scripts
  if (els.btnCancelRecipeEdit) {
    els.btnCancelRecipeEdit.addEventListener('click', () => {
      setRecipeEditMode(null);
      els.recipeName.value = '';
      els.recipeDesc.value = '';
    });
  }
  els.btnSaveRecipe.addEventListener('click', async () => {
    try {
      const meta = extractUserScriptMeta(els.scriptInput.value);
      const saved = await api.saveRecipe({
        ...(editingRecipeId ? { id: editingRecipeId } : {}),
        name:
          els.recipeName.value.trim() ||
          (meta && meta.name) ||
          `Script (${new Date().toLocaleDateString()})`,
        description: els.recipeDesc.value.trim() || (meta && meta.description) || '',
        urlPattern: (meta && meta.match) || (isInternalStartPage(shellState?.activeTab?.url) ? '*' : shellState?.activeTab?.url) || '*',
        scopeMode: els.selScopeMode.value,
        submitGuard: els.chkSubmitGuard.checked,
        errorMode: els.selErrorMode.value,
        persistent: els.chkPersistent.checked,
        script: els.scriptInput.value,
        rawData: els.dataInput.value,
      });
      setRecipeEditMode(null);
      els.recipeName.value = '';
      els.recipeDesc.value = '';
      await refreshRecipes();
      showToast(`Saved "${saved.name}"`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.btnImportRecipe.addEventListener('click', async () => {
    if (api.importRecipeFile) {
      try {
        const res = await api.importRecipeFile();
        if (!res.canceled) {
          await refreshRecipes();
          showToast(`Imported "${res.recipe.name}"`);
        }
      } catch (err) {
        showToast(err.message, true);
      }
    } else {
      els.recipeFileInput.click();
    }
  });

  els.recipeFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await api.saveRecipe(parsed);
      await refreshRecipes();
      showToast(`Imported "${parsed.name}"`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.recipeFileInput.value = '';
    }
  });

  // Browser Hub Events (Menu, Tab Switcher, Bookmarks, History, Downloads, Shields)
  if (els.btnHubClose) {
    els.btnHubClose.addEventListener('click', closeHub);
  }
  for (const hbtn of els.htabs) {
    hbtn.addEventListener('click', () => openHub(hbtn.dataset.hub || 'menu'));
  }

  if (els.btnMenuHome) {
    els.btnMenuHome.addEventListener('click', () => {
      closeHub();
      api.navigate('autodom://home');
    });
  }
  if (els.btnMenuBookmark) {
    els.btnMenuBookmark.addEventListener('click', async () => {
      if (!api.toggleBookmark || !shellState?.activeTab?.url) return;
      const res = await api.toggleBookmark({
        title: shellState.activeTab.title,
        url: shellState.activeTab.url,
        folder: 'General',
      });
      showToast(res.bookmarked ? 'Bookmarked page' : 'Removed bookmark');
    });
  }
  if (els.btnMenuFind) {
    els.btnMenuFind.addEventListener('click', openFindBar);
  }
  if (els.btnMenuImmersive) {
    els.btnMenuImmersive.addEventListener('click', toggleImmersiveAction);
  }
  if (els.btnMenuDarkMode) {
    els.btnMenuDarkMode.addEventListener('click', async () => {
      const cur = shellState?.appTheme || 'off';
      const next = cur === 'off' ? 'dark' : cur === 'dark' ? 'amoled' : 'off';
      applyShellTheme(next);
      if (api.setDarkMode) await api.setDarkMode(next);
      showToast(next === 'amoled' ? 'AMOLED Dark Mode enabled' : next === 'dark' ? 'Dark Mode enabled' : 'Light Mode enabled');
    });
  }
  if (els.btnMenuNewTab) {
    els.btnMenuNewTab.addEventListener('click', () => {
      closeHub();
      switchDrawerPanel('inspect');
      api.newTab();
    });
  }
  if (els.btnMenuPrivateTab) {
    els.btnMenuPrivateTab.addEventListener('click', () => {
      closeHub();
      switchDrawerPanel('inspect');
      api.newTab('', { isPrivate: true });
    });
  }
  if (els.btnMenuReopenTab) {
    els.btnMenuReopenTab.addEventListener('click', () => {
      closeHub();
      if (api.reopenClosedTab) api.reopenClosedTab();
    });
  }
  if (els.btnMenuPasswords) {
    els.btnMenuPasswords.addEventListener('click', () => {
      closeHub();
      els.btnPasswords.click();
    });
  }
  if (els.btnMenuBookmarks) els.btnMenuBookmarks.addEventListener('click', () => openHub('bookmarks'));
  if (els.btnMenuHistory) els.btnMenuHistory.addEventListener('click', () => openHub('history'));
  if (els.btnMenuDownloads) els.btnMenuDownloads.addEventListener('click', () => openHub('downloads'));
  if (els.btnMenuPageFiles) els.btnMenuPageFiles.addEventListener('click', () => openHub('page-files'));
  if (els.btnMenuShields) els.btnMenuShields.addEventListener('click', () => openHub('shields'));

  if (els.btnHubNewTab) {
    els.btnHubNewTab.addEventListener('click', () => {
      closeHub();
      api.newTab();
    });
  }
  if (els.btnHubNewPrivate) {
    els.btnHubNewPrivate.addEventListener('click', () => {
      closeHub();
      api.newTab('', { isPrivate: true });
    });
  }
  if (els.btnHubReopenTab) {
    els.btnHubReopenTab.addEventListener('click', () => {
      closeHub();
      if (api.reopenClosedTab) api.reopenClosedTab();
    });
  }
  if (els.btnHubSleepTabs) {
    els.btnHubSleepTabs.addEventListener('click', async () => {
      if (!api.sleepIdleTabs) return;
      const slept = await api.sleepIdleTabs();
      const count = Array.isArray(slept) ? slept.length : Number(slept) || 0;
      showToast(count > 0 ? `Hibernated ${count} idle tab(s)` : 'No idle background tabs to sleep');
    });
  }

  for (const btn of els.appThemeBtns || []) {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.appTheme || 'off';
      applyShellTheme(mode);
      if (api.setDarkMode) {
        await api.setDarkMode(mode);
      }
      await refreshShields();
      showToast(mode === 'amoled' ? 'AMOLED Dark Mode enabled' : mode === 'dark' ? 'Dark Mode enabled' : 'Light Mode enabled');
    });
  }

  for (const btn of els.darkModeBtns) {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.darkMode || 'auto';
      if (api.setShields) {
        await api.setShields(shellState?.activeTab?.url || '', { darkMode: mode });
      } else if (api.setDarkMode && mode !== 'auto') {
        await api.setDarkMode(mode);
      }
      await refreshShields();
      showToast(
        mode === 'auto'
          ? 'Page dark mode set to Auto (follows app theme)'
          : mode === 'amoled'
            ? 'Site Force AMOLED enabled'
            : mode === 'dark'
              ? 'Site Force Dark enabled'
              : 'Site Force Dark disabled'
      );
    });
  }

  const startZapMode = async () => {
    closeHub();
    if (isCompactMobile()) {
      await setDrawerSnap(currentSheetSnap || 'half', false);
    }
    if (api.toggleDistractionPicker) {
      await api.toggleDistractionPicker(true);
      showToast('Tap any distracting banner to hide it');
    }
  };
  const restoreHiddenEls = async () => {
    if (!api.clearHiddenElements) return;
    await api.clearHiddenElements();
    showToast('Restored hidden page elements');
  };
  if (els.btnZapElement) els.btnZapElement.addEventListener('click', startZapMode);
  if (els.btnShieldZap) els.btnShieldZap.addEventListener('click', startZapMode);
  if (els.btnUnhideElements) els.btnUnhideElements.addEventListener('click', restoreHiddenEls);
  if (els.btnShieldUnhide) els.btnShieldUnhide.addEventListener('click', restoreHiddenEls);

  if (els.bmFolderSelect) {
    els.bmFolderSelect.addEventListener('change', () => {
      const isNew = els.bmFolderSelect.value === '__new__';
      if (els.bmFolder) {
        els.bmFolder.classList.toggle('hidden', !isNew);
        if (isNew) {
          els.bmFolder.focus();
        } else {
          els.bmFolder.value = '';
        }
      }
    });
  }
  if (els.btnBmSave) {
    els.btnBmSave.addEventListener('click', async () => {
      try {
        const url = els.bmUrl.value.trim() || shellState?.activeTab?.url || '';
        const title = els.bmTitle.value.trim() || shellState?.activeTab?.title || url;
        const selectedGroup = els.bmFolderSelect ? els.bmFolderSelect.value : '';
        const typedGroup = els.bmFolder ? els.bmFolder.value.trim() : '';
        const folder =
          selectedGroup === '__new__'
            ? typedGroup || 'General'
            : typedGroup || selectedGroup || 'General';
        const saved = await api.addBookmark({
          id: editingBookmarkId || undefined,
          url,
          title,
          folder,
        });
        editingBookmarkId = null;
        els.bmTitle.value = '';
        els.bmUrl.value = '';
        if (els.bmFolder) {
          els.bmFolder.value = '';
          els.bmFolder.classList.add('hidden');
        }
        const savedFolder = (saved && saved.folder) || folder;
        if (activeBookmarkFolder !== 'All' && activeBookmarkFolder.toLowerCase() !== savedFolder.toLowerCase()) {
          activeBookmarkFolder = savedFolder;
        }
        await refreshBookmarks();
        if (els.bmFolderSelect && savedFolder) {
          els.bmFolderSelect.value = savedFolder;
        }
        showToast(`Bookmark saved to "${savedFolder}"`);
      } catch (err) {
        showToast(err.message, true);
      }
    });
  }
  if (els.btnBmPin) {
    els.btnBmPin.addEventListener('click', async () => {
      const url = shellState?.activeTab?.url || '';
      if (!url || !api.pinPortal) return;
      await api.pinPortal({ title: shellState.activeTab.title || url, url });
      showToast('Pinned current portal to Start Page');
    });
  }
  if (els.bmSearch) els.bmSearch.addEventListener('input', refreshBookmarks);

  if (els.histSearch) els.histSearch.addEventListener('input', refreshHistory);
  if (els.btnHistClear) {
    els.btnHistClear.addEventListener('click', async () => {
      if (!api.clearHistory) return;
      await api.clearHistory(els.selHistClearRange.value || 'all');
      await refreshHistory();
      showToast('History cleared');
    });
  }
  if (els.btnDlPageFiles) {
    els.btnDlPageFiles.addEventListener('click', () => openHub('page-files'));
  }
  if (els.btnDlClear) {
    els.btnDlClear.addEventListener('click', async () => {
      if (!api.clearDownloads) return;
      await api.clearDownloads();
      await refreshDownloads();
    });
  }

  if (els.btnPfScan) {
    els.btnPfScan.addEventListener('click', () => refreshPageFiles(true));
  }
  for (const btn of els.pfFilterBtns) {
    btn.addEventListener('click', () => {
      activePfFilter = btn.dataset.pfFilter || 'all';
      for (const b of els.pfFilterBtns) b.classList.toggle('active', b === btn);
      renderPageFilesList();
    });
  }
  if (els.chkPfSelectAll) {
    els.chkPfSelectAll.addEventListener('change', (e) => {
      const filtered = filterPageFileItems(getActivePageFiles());
      if (e.target.checked) {
        filtered.forEach((f) => selectedPageFileUrls.add(pageFileKey(f)));
      } else {
        filtered.forEach((f) => selectedPageFileUrls.delete(pageFileKey(f)));
      }
      renderPageFilesList();
    });
  }
  const queueBatchPageFiles = async (targets) => {
    if (!api.startBatchDownload || !targets || !targets.length) return;
    await api.startBatchDownload(targets);
    selectedPageFileUrls.clear();
    if (els.chkPfSelectAll) els.chkPfSelectAll.checked = false;
    openHub('downloads');
  };
  if (els.btnPfDownloadSelected) {
    els.btnPfDownloadSelected.addEventListener('click', async () => {
      const filtered = filterPageFileItems(getActivePageFiles());
      const checked = filtered.filter((f) => selectedPageFileUrls.has(pageFileKey(f)));
      if (!checked.length) return;
      await queueBatchPageFiles(checked);
    });
  }
  if (els.btnPfDownloadAll) {
    els.btnPfDownloadAll.addEventListener('click', async () => {
      const filtered = filterPageFileItems(getActivePageFiles());
      const targets = filtered.length > 0 ? filtered : getActivePageFiles();
      await queueBatchPageFiles(targets);
    });
  }

  const updateSiteShields = () => {
    if (!api.setShields) return;
    api.setShields(shellState?.activeTab?.url || '', {
      shieldsEnabled: els.chkShieldEnabled.checked,
      blockAdsTrackers: els.chkShieldAds.checked,
      blockPopups: els.chkShieldPopups.checked,
      isolateThirdParty: els.chkShieldCookies.checked,
    });
  };
  for (const chk of [els.chkShieldEnabled, els.chkShieldAds, els.chkShieldPopups, els.chkShieldCookies]) {
    if (chk) chk.addEventListener('change', updateSiteShields);
  }
  if (els.chkDarkenPages) {
    els.chkDarkenPages.addEventListener('change', async () => {
      if (!api.setShields) return;
      await api.setShields(shellState?.activeTab?.url || '', {
        darkenPages: els.chkDarkenPages.checked,
      });
      await refreshShields();
      showToast(els.chkDarkenPages.checked ? 'Darken Pages enabled for bright sites' : 'Darken Pages disabled (chrome dark only)');
    });
  }
  if (els.btnShieldOpenPrivate) {
    els.btnShieldOpenPrivate.addEventListener('click', () => {
      const url = shellState?.activeTab?.url || '';
      closeHub();
      api.newTab(url, { isPrivate: true });
    });
  }

  // Events from Host
  api.onEvent((channel, data) => {
    if (channel === 'shell:state-updated') {
      renderState(data);
    } else if (channel === 'autodom:job-updated') {
      renderJob(data);
    } else if (channel === 'autodom:xray-selected') {
      if (!isCompactMobile() || (shellState?.drawerOpen && currentSheetSnap === 'full')) {
        switchDrawerPanel('inspect');
      }
      const cards = els.fieldsList.querySelectorAll('.item-card');
      cards.forEach((c) => {
        const match = c.dataset.selector === data.selector;
        c.classList.toggle('selected', match);
        if (match) c.scrollIntoView({ block: 'nearest' });
      });
    } else if (channel === 'autodom:toast') {
      showToast(data.message, data.type === 'warn');
    } else if (channel === 'browser:find-result') {
      if (els.findCount && data) {
        els.findCount.textContent = `${data.activeMatchOrdinal || 0} / ${data.matches || 0}`;
      }
    } else if (channel === 'browser:downloads-updated') {
      if (!els.browserHub.classList.contains('hidden') && activeHubTab === 'downloads') {
        refreshDownloads();
      }
    }
  });

  api.getState().then((state) => {
    renderState(state);
    refreshRecipes();
    refreshVault();
  });
})();
