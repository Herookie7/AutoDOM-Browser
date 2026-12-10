(function () {
  'use strict';

  function isCompactMobileViewport() {
    if (typeof window.__autodomAndroidHost !== 'undefined') return true;
    if (window.innerWidth < 768) return true;
    const coarse =
      typeof window.matchMedia === 'function' &&
      (window.matchMedia('(pointer: coarse)').matches ||
        window.matchMedia('(any-pointer: coarse)').matches ||
        window.matchMedia('(hover: none)').matches);
    if (coarse && window.innerWidth <= 1280) return true;
    return window.innerHeight <= 540 && window.innerWidth <= 1024;
  }

  window.__AutoDomPlatformBridge = {
    isCompactViewport: isCompactMobileViewport,
  };

  function measureShellInsets() {
    const hdr = document.getElementById('chrome-header');
    const drawer = document.getElementById('automation-drawer');
    const thumbBar = document.getElementById('mobile-thumb-bar');
    const hub = document.getElementById('browser-hub');
    const isMobile = isCompactMobileViewport();

    const overlayOpen = Boolean(hub && !hub.classList.contains('hidden'));
    const chromeHidden = Boolean(hdr && hdr.classList.contains('chrome-hidden'));
    const top = chromeHidden ? 0 : (hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 0);
    let bottom = 0;

    if (isMobile) {
      const drawerVisible = drawer && !drawer.classList.contains('collapsed');
      const thumbVisible = thumbBar && !thumbBar.classList.contains('hidden') && !thumbBar.classList.contains('chrome-hidden');
      if (drawerVisible) {
        bottom = Math.ceil(drawer.getBoundingClientRect().height);
      } else if (!chromeHidden && thumbVisible) {
        bottom = Math.ceil(thumbBar.getBoundingClientRect().height);
      }
    }

    return {
      top: Math.max(0, top),
      bottom: Math.max(0, bottom),
      width: window.innerWidth,
      height: window.innerHeight,
      isMobile,
      overlayOpen,
    };
  }

  function bindLayoutObserver(reportFn) {
    const install = () => {
      const hdr = document.getElementById('chrome-header');
      const drawer = document.getElementById('automation-drawer');
      const thumbBar = document.getElementById('mobile-thumb-bar');
      const hub = document.getElementById('browser-hub');
      let lastKey = '';

      const push = () => {
        const insets = measureShellInsets();
        const key = `${insets.top}:${insets.bottom}:${insets.width}x${insets.height}:${insets.isMobile}:${insets.overlayOpen}`;
        if (key !== lastKey) {
          lastKey = key;
          reportFn(insets);
        }
      };

      push();
      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(push);
        if (hdr) ro.observe(hdr);
        if (drawer) ro.observe(drawer);
        if (thumbBar) ro.observe(thumbBar);
      }
      if (typeof MutationObserver === 'function') {
        const mo = new MutationObserver(push);
        if (hdr) mo.observe(hdr, { attributes: true, attributeFilter: ['class', 'style'] });
        if (drawer) mo.observe(drawer, { attributes: true, attributeFilter: ['class', 'style', 'data-snap'] });
        if (thumbBar) mo.observe(thumbBar, { attributes: true, attributeFilter: ['class'] });
        if (hub) mo.observe(hub, { attributes: true, attributeFilter: ['class'] });
      }
      window.addEventListener('resize', push);
      window.__autodomForcePushInsets = () => {
        lastKey = '';
        push();
      };
    };
    if (document.readyState === 'loading') {
      window.addEventListener('DOMContentLoaded', install);
    } else {
      install();
    }
  }

  function createAndroidBridgeAdapter(host) {
    const pending = new Map();
    const listeners = new Set();
    let seq = 1;
    let lastShellState = null;

    window.__autodomOnHostResponse = (id, error, result) => {
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (error) entry.reject(new Error(error));
      else entry.resolve(result);
    };

    window.__autodomOnHostEvent = (channel, data) => {
      if (channel === 'shell:state-updated') {
        lastShellState = data;
      }
      for (const fn of listeners) {
        try {
          fn(channel, data);
        } catch {
          // ignore subscriber error
        }
      }
    };

    function invoke(method, payload) {
      return new Promise((resolve, reject) => {
        const id = seq++;
        pending.set(id, { resolve, reject });
        try {
          host.invoke(id, method, JSON.stringify(payload === undefined ? null : payload));
        } catch (err) {
          pending.delete(id);
          reject(err);
        }
      });
    }

    const reportInsets = (insets) => {
      if (typeof host.updateViewportInsetsFull === 'function') {
        host.updateViewportInsetsFull(insets.top, insets.bottom, Boolean(insets.overlayOpen));
      } else if (typeof host.updateViewportInsets === 'function') {
        host.updateViewportInsets(insets.top, insets.overlayOpen ? 9999 : insets.bottom);
      } else if (typeof host.updateChromeHeight === 'function') {
        host.updateChromeHeight(insets.top);
      }
    };
    bindLayoutObserver(reportInsets);

    return {
      platform: 'android',
      supportsNativeFilePicker: false,
      getState: async () => {
        const state = await invoke('shell:get-state');
        lastShellState = state;
        reportInsets(measureShellInsets());
        return state;
      },
      newTab: (url, opts) => invoke('shell:new-tab', { url: url || '', ...(opts || {}) }),
      closeTab: (tabId) => invoke('shell:close-tab', tabId),
      switchTab: (tabId) => invoke('shell:switch-tab', tabId),
      reopenClosedTab: () => invoke('shell:reopen-closed-tab'),
      navigate: async (url) => {
        await invoke('shell:navigate', url);
        if (isCompactMobileViewport()) {
          await invoke('shell:set-drawer', { open: false });
        }
      },
      goBack: () => invoke('shell:go-back'),
      goForward: () => invoke('shell:go-forward'),
      reload: () => invoke('shell:reload'),
      stopLoading: () => invoke('shell:stop-loading'),
      toggleDesktopMode: () => invoke('shell:toggle-desktop-mode'),
      setDesktopMode: (desktop) => invoke('shell:set-desktop-mode', Boolean(desktop)),
      setImmersive: (immersive) => invoke('shell:set-immersive', Boolean(immersive)),
      revealChrome: () => invoke('shell:reveal-chrome'),
      setDrawerOpen: (open, width, snap) => invoke('shell:set-drawer', { open, width, snap }),
      setLayoutInsets: (insets) => {
        reportInsets(insets);
        return Promise.resolve(true);
      },

      findInPage: (query, opts) => invoke('browser:find-in-page', { query: query || '', ...(opts || {}) }),
      stopFindInPage: () => invoke('browser:stop-find'),

      listBookmarks: (opts) => invoke('browser:bookmarks-list', opts || {}),
      listFolders: () => invoke('browser:bookmarks-folders'),
      addBookmark: (bm) => invoke('browser:bookmarks-add', bm),
      toggleBookmark: (bm) => invoke('browser:bookmarks-toggle', bm),
      deleteBookmark: (id) => invoke('browser:bookmarks-delete', id),
      pinPortal: (item) => invoke('browser:pin-portal', item),
      unpinPortal: (url) => invoke('browser:unpin-portal', url),
      listPinned: () => invoke('browser:pinned-list'),

      searchHistory: (query) => invoke('browser:history-search', query || ''),
      deleteHistoryEntry: (id) => invoke('browser:history-delete', id),
      clearHistory: (range) => invoke('browser:history-clear', range || 'all'),

      listDownloads: () => invoke('browser:downloads-list'),
      startDownload: (item) => invoke('browser:downloads-start', item),
      startBatchDownload: (items) => invoke('browser:downloads-batch', items),
      pauseDownload: (id) => invoke('browser:downloads-pause', id),
      resumeDownload: (id) => invoke('browser:downloads-resume', id),
      retryDownload: (id) => invoke('browser:downloads-retry', id),
      openDownload: (id) => invoke('browser:downloads-open', id),
      shareDownload: (id) => invoke('browser:downloads-share', id),
      showDownloadInFolder: null,
      deleteDownload: (id) => invoke('browser:downloads-delete', id),
      deleteDownloadFile: (id) => invoke('browser:downloads-delete-file', id),
      clearDownloads: () => invoke('browser:downloads-clear'),

      listPageFiles: () => invoke('browser:page-files-list'),
      scanPageFiles: () => invoke('browser:page-files-scan'),

      getShields: (url) => invoke('browser:shields-get', url || ''),
      setShields: (url, patch) => invoke('browser:shields-set', { url: url || '', patch: patch || {} }),
      setDarkMode: (mode) => invoke('browser:set-dark-mode', mode || 'off'),
      sleepIdleTabs: () => invoke('shell:sleep-idle-tabs'),

      inspectPage: (opts) => invoke('autodom:inspect', opts),
      toggleXRay: (show) => invoke('autodom:toggle-xray', show),
      toggleDistractionPicker: async (enable) => {
        if (isCompactMobileViewport() && enable) {
          await invoke('shell:set-drawer', { open: false });
        }
        return invoke('autodom:toggle-distraction-picker', Boolean(enable));
      },
      clearHiddenElements: () => invoke('autodom:clear-hidden-elements'),
      flashField: async (selector, frameIndex) => {
        if (isCompactMobileViewport()) {
          const curSnap = lastShellState && lastShellState.drawerSnap;
          if (!curSnap || curSnap === 'full') {
            await invoke('shell:set-drawer', { open: true, snap: 'half' });
          }
        }
        return invoke('autodom:flash-field', { selector, frameIndex });
      },
      buildPrompt: async (opts = {}) => {
        const inspection =
          (lastShellState && lastShellState.activeTab && lastShellState.activeTab.lastInspection) ||
          (await invoke('autodom:inspect', { showXRay: false }));
        if (!window.__AutoDomPromptBuilder) {
          throw new Error('PromptBuilder module not loaded');
        }
        return window.__AutoDomPromptBuilder.buildAiPrompt(inspection.frames || [], opts);
      },
      copyText: async (text) => invoke('autodom:copy-text', text),

      runDryRun: async (payload) => {
        const res = await invoke('autodom:dry-run', payload);
        if (isCompactMobileViewport() && res && res.ok) {
          setTimeout(() => invoke('shell:set-drawer', { open: true, snap: 'peek' }), 220);
        }
        return res;
      },
      clearOverlays: () => invoke('autodom:clear-overlays'),
      startJob: (payload) => invoke('autodom:start-job', payload),
      pauseJob: () => invoke('autodom:pause-job'),
      resumeJob: () => invoke('autodom:resume-job'),
      confirmSubmitGuard: () => invoke('autodom:confirm-submit'),
      stopAll: () => invoke('autodom:stop-all'),
      clearJobHistory: (jobId) => invoke('autodom:clear-job', jobId),

      listRecipes: () => invoke('recipes:list'),
      saveRecipe: (recipe) => invoke('recipes:save', recipe),
      deleteRecipe: (id) => invoke('recipes:delete', id),
      exportRecipeFile: (recipe) => invoke('recipes:export-file', recipe),
      importRecipeFile: null,

      listCredentials: (origin) => invoke('vault:list', origin || null),
      saveCredential: (cred) => invoke('vault:save', cred),
      deleteCredential: (id) => invoke('vault:delete', id),
      getVaultSettings: () => invoke('vault:get-settings'),
      updateVaultSettings: (patch) => invoke('vault:update-settings', patch),
      autofillCredential: async (id) => {
        const res = await invoke('vault:autofill', id);
        if (isCompactMobileViewport() && res && res.filled) {
          await invoke('shell:set-drawer', { open: false });
        }
        return res;
      },
      savePendingCredential: () => invoke('vault:save-pending'),
      dismissPendingCredential: () => invoke('vault:dismiss-pending'),

      getDemoPreset: async (kind) => {
        const state = lastShellState || (await invoke('shell:get-state'));
        const baseUrl = (state && state.homeUrl) || '';
        return window.__AutoDomPresets.getDemoPreset(kind, baseUrl);
      },

      onEvent: (cb) => {
        listeners.add(cb);
        return () => listeners.delete(cb);
      },
    };
  }

  function resolveBridge() {
    if (window.autodomShell) {
      bindLayoutObserver((insets) => {
        if (typeof window.autodomShell.setLayoutInsets === 'function') {
          window.autodomShell.setLayoutInsets(insets);
        } else if (typeof window.autodomShell.setChromeHeight === 'function') {
          window.autodomShell.setChromeHeight(insets.top);
        }
      });
      return {
        platform: 'electron',
        supportsNativeFilePicker: true,
        ...window.autodomShell,
      };
    }
    if (window.__autodomAndroidHost) {
      return createAndroidBridgeAdapter(window.__autodomAndroidHost);
    }
    throw new Error('No AutoDOM host bridge available');
  }

  window.AutoDomBridge = resolveBridge();
})();
