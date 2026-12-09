'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('autodomShell', {
  getState: () => ipcRenderer.invoke('shell:get-state'),
  newTab: (url, opts) => ipcRenderer.invoke('shell:new-tab', url, opts),
  closeTab: (tabId) => ipcRenderer.invoke('shell:close-tab', tabId),
  switchTab: (tabId) => ipcRenderer.invoke('shell:switch-tab', tabId),
  reopenClosedTab: () => ipcRenderer.invoke('shell:reopen-closed-tab'),
  navigate: (url) => ipcRenderer.invoke('shell:navigate', url),
  goBack: () => ipcRenderer.invoke('shell:go-back'),
  goForward: () => ipcRenderer.invoke('shell:go-forward'),
  reload: () => ipcRenderer.invoke('shell:reload'),
  stopLoading: () => ipcRenderer.invoke('shell:stop-loading'),
  setDrawerOpen: (open, width, snap) => ipcRenderer.invoke('shell:set-drawer', { open, width, snap }),
  setChromeHeight: (height) => ipcRenderer.invoke('shell:set-chrome-height', height),
  setLayoutInsets: (insets) => ipcRenderer.invoke('shell:set-layout-insets', insets),
  toggleDesktopMode: () => ipcRenderer.invoke('shell:toggle-desktop-mode'),
  setDesktopMode: (desktop) => ipcRenderer.invoke('shell:set-desktop-mode', desktop),
  setImmersive: (immersive) => ipcRenderer.invoke('shell:set-immersive', immersive),
  revealChrome: () => ipcRenderer.invoke('shell:reveal-chrome'),

  findInPage: (query, opts) => ipcRenderer.invoke('browser:find-in-page', query, opts),
  stopFindInPage: () => ipcRenderer.invoke('browser:stop-find'),

  listBookmarks: (opts) => ipcRenderer.invoke('browser:bookmarks-list', opts),
  listFolders: () => ipcRenderer.invoke('browser:bookmarks-folders'),
  addBookmark: (bm) => ipcRenderer.invoke('browser:bookmarks-add', bm),
  toggleBookmark: (bm) => ipcRenderer.invoke('browser:bookmarks-toggle', bm),
  deleteBookmark: (id) => ipcRenderer.invoke('browser:bookmarks-delete', id),
  pinPortal: (item) => ipcRenderer.invoke('browser:pin-portal', item),
  unpinPortal: (url) => ipcRenderer.invoke('browser:unpin-portal', url),
  listPinned: () => ipcRenderer.invoke('browser:pinned-list'),

  searchHistory: (query) => ipcRenderer.invoke('browser:history-search', query),
  deleteHistoryEntry: (id) => ipcRenderer.invoke('browser:history-delete', id),
  clearHistory: (range) => ipcRenderer.invoke('browser:history-clear', range),

  listDownloads: () => ipcRenderer.invoke('browser:downloads-list'),
  startDownload: (item) => ipcRenderer.invoke('browser:downloads-start', item),
  startBatchDownload: (items) => ipcRenderer.invoke('browser:downloads-batch', items),
  pauseDownload: (id) => ipcRenderer.invoke('browser:downloads-pause', id),
  resumeDownload: (id) => ipcRenderer.invoke('browser:downloads-resume', id),
  retryDownload: (id) => ipcRenderer.invoke('browser:downloads-retry', id),
  openDownload: (id) => ipcRenderer.invoke('browser:downloads-open', id),
  shareDownload: (id) => ipcRenderer.invoke('browser:downloads-share', id),
  showDownloadInFolder: (id) => ipcRenderer.invoke('browser:downloads-folder', id),
  deleteDownload: (id) => ipcRenderer.invoke('browser:downloads-delete', id),
  deleteDownloadFile: (id) => ipcRenderer.invoke('browser:downloads-delete-file', id),
  clearDownloads: () => ipcRenderer.invoke('browser:downloads-clear'),

  listPageFiles: () => ipcRenderer.invoke('browser:page-files-list'),
  scanPageFiles: () => ipcRenderer.invoke('browser:page-files-scan'),

  getShields: (url) => ipcRenderer.invoke('browser:shields-get', url),
  setShields: (url, patch) => ipcRenderer.invoke('browser:shields-set', url, patch),
  setDarkMode: (mode) => ipcRenderer.invoke('browser:set-dark-mode', mode),
  sleepIdleTabs: () => ipcRenderer.invoke('shell:sleep-idle-tabs'),

  inspectPage: (opts) => ipcRenderer.invoke('autodom:inspect', opts),
  toggleXRay: (show) => ipcRenderer.invoke('autodom:toggle-xray', show),
  toggleDistractionPicker: (enable) => ipcRenderer.invoke('autodom:toggle-distraction-picker', enable),
  clearHiddenElements: () => ipcRenderer.invoke('autodom:clear-hidden-elements'),
  flashField: (selector, frameIndex) => ipcRenderer.invoke('autodom:flash-field', { selector, frameIndex }),
  buildPrompt: (opts) => ipcRenderer.invoke('autodom:build-prompt', opts),
  copyText: (text) => ipcRenderer.invoke('autodom:copy-text', text),

  runDryRun: (payload) => ipcRenderer.invoke('autodom:dry-run', payload),
  clearOverlays: () => ipcRenderer.invoke('autodom:clear-overlays'),
  startJob: (payload) => ipcRenderer.invoke('autodom:start-job', payload),
  pauseJob: () => ipcRenderer.invoke('autodom:pause-job'),
  resumeJob: () => ipcRenderer.invoke('autodom:resume-job'),
  confirmSubmitGuard: () => ipcRenderer.invoke('autodom:confirm-submit'),
  stopAll: () => ipcRenderer.invoke('autodom:stop-all'),
  clearJobHistory: (jobId) => ipcRenderer.invoke('autodom:clear-job', jobId),

  listRecipes: () => ipcRenderer.invoke('recipes:list'),
  saveRecipe: (recipe) => ipcRenderer.invoke('recipes:save', recipe),
  deleteRecipe: (id) => ipcRenderer.invoke('recipes:delete', id),
  exportRecipeFile: (recipe) => ipcRenderer.invoke('recipes:export-file', recipe),
  importRecipeFile: () => ipcRenderer.invoke('recipes:import-file'),

  listCredentials: (origin) => ipcRenderer.invoke('vault:list', origin),
  saveCredential: (cred) => ipcRenderer.invoke('vault:save', cred),
  deleteCredential: (id) => ipcRenderer.invoke('vault:delete', id),
  getVaultSettings: () => ipcRenderer.invoke('vault:get-settings'),
  updateVaultSettings: (patch) => ipcRenderer.invoke('vault:update-settings', patch),
  autofillCredential: (id) => ipcRenderer.invoke('vault:autofill', id),
  savePendingCredential: () => ipcRenderer.invoke('vault:save-pending'),
  dismissPendingCredential: () => ipcRenderer.invoke('vault:dismiss-pending'),

  getDemoPreset: (kind) => ipcRenderer.invoke('autodom:demo-preset', kind),

  onEvent: (callback) => {
    const channels = [
      'shell:state-updated',
      'autodom:job-updated',
      'autodom:xray-selected',
      'autodom:toast',
      'browser:find-result',
      'browser:downloads-updated',
    ];
    const listeners = channels.map((ch) => {
      const fn = (_evt, data) => callback(ch, data);
      ipcRenderer.on(ch, fn);
      return [ch, fn];
    });
    return () => {
      for (const [ch, fn] of listeners) {
        ipcRenderer.removeListener(ch, fn);
      }
    };
  },
});
