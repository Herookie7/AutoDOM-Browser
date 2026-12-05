(function () {
  'use strict';

  function measureShellInsets() {
    const hdr = document.querySelector('.chrome-header');
    const drawer = document.getElementById('automation-drawer');
    const thumbBar = document.getElementById('mobile-thumb-bar');
    const isMobile = window.innerWidth < 768;

    const top = hdr ? Math.ceil(hdr.getBoundingClientRect().height) : 86;
    let bottom = 0;

    if (isMobile) {
      const drawerVisible = drawer && !drawer.classList.contains('collapsed');
      const thumbVisible = thumbBar && !thumbBar.classList.contains('hidden');
      if (drawerVisible) {
        bottom = Math.ceil(drawer.getBoundingClientRect().height);
      } else if (thumbVisible) {
        bottom = Math.ceil(thumbBar.getBoundingClientRect().height);
      }
    }

    return {
      top: Math.max(0, top),
      bottom: Math.max(0, bottom),
      isMobile,
    };
  }

  function bindLayoutObserver(reportFn) {
    const install = () => {
      const hdr = document.querySelector('.chrome-header');
      const drawer = document.getElementById('automation-drawer');
      const thumbBar = document.getElementById('mobile-thumb-bar');
      let lastKey = '';

      const push = () => {
        const insets = measureShellInsets();
        const key = `${insets.top}:${insets.bottom}:${insets.isMobile}`;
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
        if (drawer) mo.observe(drawer, { attributes: true, attributeFilter: ['class', 'style', 'data-snap'] });
        if (thumbBar) mo.observe(thumbBar, { attributes: true, attributeFilter: ['class'] });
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

  /**
   * Platform Bridge for AutoDOM Shell UI.
   * Resolves Electron preload (`window.autodomShell`) or Android WebView host
   * (`window.__autodomAndroidHost`) behind a single async contract.
   */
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
      if (typeof host.updateViewportInsets === 'function') {
        host.updateViewportInsets(insets.top, insets.bottom);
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
      newTab: (url) => invoke('shell:new-tab', url),
      closeTab: (tabId) => invoke('shell:close-tab', tabId),
      switchTab: (tabId) => invoke('shell:switch-tab', tabId),
      navigate: async (url) => {
        await invoke('shell:navigate', url);
        if (window.innerWidth < 768) {
          await invoke('shell:set-drawer', { open: false });
        }
      },
      goBack: () => invoke('shell:go-back'),
      goForward: () => invoke('shell:go-forward'),
      reload: () => invoke('shell:reload'),
      toggleDesktopMode: () => invoke('shell:toggle-desktop-mode'),
      setDesktopMode: (desktop) => invoke('shell:set-desktop-mode', Boolean(desktop)),
      setDrawerOpen: (open, width, snap) => invoke('shell:set-drawer', { open, width, snap }),
      setLayoutInsets: (insets) => {
        reportInsets(insets);
        return Promise.resolve(true);
      },

      inspectPage: (opts) => invoke('autodom:inspect', opts),
      toggleXRay: (show) => invoke('autodom:toggle-xray', show),
      flashField: async (selector, frameIndex) => {
        if (window.innerWidth < 768) {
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
        if (window.innerWidth < 768 && res && res.ok) {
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
        if (window.innerWidth < 768 && res && res.filled) {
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
