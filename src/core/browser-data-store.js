(function (root, factory) {
  const storage =
    typeof module === 'object' && module.exports
      ? require('./storage-adapter')
      : root.__AutoDomStorage;
  const api = factory(storage);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomBrowserDataStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (storage) {
  'use strict';

  function normalizeUrl(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    try {
      const u = new URL(str);
      return u.href;
    } catch {
      return str;
    }
  }

  function normalizeOrigin(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    try {
      const u = new URL(str);
      return u.origin === 'null' ? '' : u.origin;
    } catch {
      return '';
    }
  }

  function isHistoryExcludedUrl(raw) {
    const u = String(raw || '').trim();
    if (!u) return true;
    if (/^(about|chrome|chrome-extension|devtools|autodom|javascript|data|blob|view-source|file):/i.test(u)) {
      return true;
    }
    if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(u)) {
      return true;
    }
    return false;
  }

  class BrowserDataStore {
    constructor(filePathOrAdapter) {
      this.adapter = storage.resolveAdapter(filePathOrAdapter, 'autodom_browser_data_v1');
      this.bookmarks = new Map();
      this.history = [];
      this.pinned = new Map();
      this.downloads = [];
      this.defaultShields = {
        shieldsEnabled: true,
        blockAdsTrackers: true,
        blockPopups: true,
        isolateThirdParty: true,
        darkenPages: true,
        darkMode: 'off',
      };
      this.appTheme = 'off';
      this.originShields = {};
      this.load();
    }

    load() {
      const parsed = this.adapter.read();
      if (!parsed || typeof parsed !== 'object') return;
      if (Array.isArray(parsed.bookmarks)) {
        for (const b of parsed.bookmarks) {
          if (b && b.id && b.url) this.bookmarks.set(b.id, b);
        }
      }
      if (Array.isArray(parsed.history)) {
        this.history = parsed.history.filter((h) => h && h.url && !isHistoryExcludedUrl(h.url)).slice(0, 500);
      }
      if (Array.isArray(parsed.pinned)) {
        for (const p of parsed.pinned) {
          if (p && p.url) this.pinned.set(p.url, p);
        }
      }
      if (Array.isArray(parsed.downloads)) {
        this.downloads = parsed.downloads.filter((d) => d && d.id).slice(0, 100);
      }
      if (parsed.defaultShields && typeof parsed.defaultShields === 'object') {
        const dm = ['off', 'dark', 'amoled'].includes(parsed.defaultShields.darkMode)
          ? parsed.defaultShields.darkMode
          : 'off';
        this.defaultShields = {
          shieldsEnabled: parsed.defaultShields.shieldsEnabled !== false,
          blockAdsTrackers: parsed.defaultShields.blockAdsTrackers !== false,
          blockPopups: parsed.defaultShields.blockPopups !== false,
          isolateThirdParty: parsed.defaultShields.isolateThirdParty !== false,
          darkenPages: parsed.defaultShields.darkenPages !== false,
          darkMode: dm,
        };
      }
      if (['off', 'dark', 'amoled'].includes(parsed.appTheme)) {
        this.appTheme = parsed.appTheme;
      } else {
        this.appTheme = ['off', 'dark', 'amoled'].includes(this.defaultShields.darkMode)
          ? this.defaultShields.darkMode
          : 'off';
      }
      this.defaultShields.darkMode = this.appTheme;
      if (parsed.originShields && typeof parsed.originShields === 'object') {
        this.originShields = { ...parsed.originShields };
      }
    }

    save() {
      this.adapter.write({
        version: 1,
        bookmarks: Array.from(this.bookmarks.values()),
        history: this.history.slice(0, 500),
        pinned: Array.from(this.pinned.values()),
        downloads: this.downloads.slice(0, 100),
        appTheme: this.appTheme,
        defaultShields: this.defaultShields,
        originShields: this.originShields,
      });
    }

    // Bookmarks
    resolveCanonicalFolder(rawFolder) {
      const clean = String(rawFolder || 'General').trim() || 'General';
      const targetLower = clean.toLowerCase();
      for (const existing of this.listFolders()) {
        if (existing.toLowerCase() === targetLower) return existing;
      }
      return clean;
    }

    listFolders() {
      const seenLower = new Map();
      for (const base of ['General', 'Portals']) {
        seenLower.set(base.toLowerCase(), base);
      }
      for (const b of this.bookmarks.values()) {
        const clean = String(b.folder || '').trim();
        if (clean && !seenLower.has(clean.toLowerCase())) {
          seenLower.set(clean.toLowerCase(), clean);
        }
      }
      return Array.from(seenLower.values()).sort((a, b) => a.localeCompare(b));
    }

    listBookmarks({ folder = null, query = '' } = {}) {
      const q = String(query || '').trim().toLowerCase();
      const targetFolder = folder && folder !== 'All' ? String(folder).trim().toLowerCase() : null;
      return Array.from(this.bookmarks.values())
        .filter((b) => {
          const itemFolder = String(b.folder || 'General').trim() || 'General';
          if (targetFolder && itemFolder.toLowerCase() !== targetFolder) return false;
          if (q) {
            const hay = `${b.title || ''} ${b.url || ''} ${itemFolder}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .map((b) => ({ ...b, folder: String(b.folder || 'General').trim() || 'General' }));
    }

    findBookmarkByUrl(rawUrl) {
      const norm = normalizeUrl(rawUrl);
      if (!norm) return null;
      const found = Array.from(this.bookmarks.values()).find((b) => b.url === norm);
      return found ? { ...found } : null;
    }

    addBookmark({ id, title = '', url, folder = 'General' }) {
      const normUrl = normalizeUrl(url);
      if (!normUrl) throw new Error('Valid bookmark URL is required');
      let target = id ? this.bookmarks.get(id) : null;
      if (!target) {
        target = Array.from(this.bookmarks.values()).find((b) => b.url === normUrl);
      }
      const now = Date.now();
      const resolvedFolder = this.resolveCanonicalFolder(folder);
      const record = {
        id: target ? target.id : storage.generateId(),
        url: normUrl,
        title: String(title || '').trim() || normUrl,
        folder: resolvedFolder,
        createdAt: target ? target.createdAt : now,
        updatedAt: now,
      };
      this.bookmarks.set(record.id, record);
      this.save();
      return { ...record };
    }

    toggleBookmark({ title = '', url, folder = 'General' }) {
      const existing = this.findBookmarkByUrl(url);
      if (existing) {
        this.deleteBookmark(existing.id);
        return { bookmarked: false, item: null };
      }
      const item = this.addBookmark({ title, url, folder });
      return { bookmarked: true, item };
    }

    deleteBookmark(id) {
      const removed = this.bookmarks.delete(id);
      if (removed) this.save();
      return removed;
    }

    // History (strictly skips Private / Incognito visits)
    recordVisit({ url, title = '', isPrivate = false }) {
      if (isPrivate) return null;
      const normUrl = normalizeUrl(url);
      if (isHistoryExcludedUrl(normUrl)) return null;
      const cleanTitle = String(title || '').trim() || normUrl;
      const now = Date.now();

      // Deduplicate consecutive identical visit within 2 minutes
      if (this.history.length > 0 && this.history[0].url === normUrl && now - this.history[0].visitedAt < 120000) {
        this.history[0].title = cleanTitle;
        this.history[0].visitedAt = now;
        this.save();
        return { ...this.history[0] };
      }

      const entry = {
        id: storage.generateId(),
        url: normUrl,
        title: cleanTitle,
        visitedAt: now,
      };
      this.history.unshift(entry);
      if (this.history.length > 500) this.history = this.history.slice(0, 500);
      this.save();
      return { ...entry };
    }

    searchHistory(query = '', limit = 120) {
      const q = String(query || '').trim().toLowerCase();
      return this.history
        .filter((h) => !q || `${h.title || ''} ${h.url || ''}`.toLowerCase().includes(q))
        .slice(0, limit)
        .map((h) => ({ ...h }));
    }

    deleteHistoryEntry(id) {
      const prevLen = this.history.length;
      this.history = this.history.filter((h) => h.id !== id);
      const changed = this.history.length !== prevLen;
      if (changed) this.save();
      return changed;
    }

    clearHistory(range = 'all') {
      const now = Date.now();
      if (range === 'hour') {
        const cutoff = now - 3600 * 1000;
        this.history = this.history.filter((h) => h.visitedAt < cutoff);
      } else if (range === 'day') {
        const cutoff = now - 24 * 3600 * 1000;
        this.history = this.history.filter((h) => h.visitedAt < cutoff);
      } else {
        this.history = [];
      }
      this.save();
      return this.history.length;
    }

    // Pinned Portals
    listPinned() {
      return Array.from(this.pinned.values()).sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
    }

    pinPortal({ title = '', url }) {
      const norm = normalizeUrl(url);
      if (!norm) throw new Error('Valid URL is required');
      const item = {
        url: norm,
        title: String(title || '').trim() || norm,
        addedAt: Date.now(),
      };
      this.pinned.set(norm, item);
      this.save();
      return { ...item };
    }

    unpinPortal(url) {
      const norm = normalizeUrl(url);
      const removed = this.pinned.delete(norm);
      if (removed) this.save();
      return removed;
    }

    // Downloads
    normalizeInterruptedDownloadsOnBoot() {
      let changed = false;
      for (const dl of this.downloads) {
        if (dl && (dl.state === 'in_progress' || dl.state === 'queued')) {
          dl.state = 'paused';
          dl.speedBps = 0;
          dl.updatedAt = Date.now();
          changed = true;
        }
      }
      if (changed) this.save();
      return changed;
    }

    addDownload({
      id,
      filename = 'download',
      url = '',
      referer = '',
      origin = '',
      mimeType = '',
      totalBytes = 0,
      receivedBytes = 0,
      savePath = '',
      state = 'in_progress',
      acceptRanges = false,
      partsCount = 1,
      parts = [],
      speedBps = 0,
      error = '',
      isPrivate = false,
    }) {
      const record = {
        id: id || storage.generateId(),
        filename: String(filename || 'download'),
        url: String(url || ''),
        referer: String(referer || ''),
        origin: String(origin || normalizeOrigin(url || referer)),
        mimeType: String(mimeType || ''),
        totalBytes: Number(totalBytes) || 0,
        receivedBytes: Number(receivedBytes) || 0,
        savePath: String(savePath || ''),
        state: String(state || 'in_progress'),
        acceptRanges: Boolean(acceptRanges),
        partsCount: Math.max(1, Number(partsCount) || (Array.isArray(parts) && parts.length) || 1),
        parts: Array.isArray(parts) ? parts.map((p) => ({ ...p })) : [],
        speedBps: Number(speedBps) || 0,
        error: String(error || ''),
        isPrivate: Boolean(isPrivate),
        startedAt: Date.now(),
        updatedAt: Date.now(),
      };
      this.downloads.unshift(record);
      if (this.downloads.length > 100) this.downloads = this.downloads.slice(0, 100);
      this.save();
      return { ...record };
    }

    getDownload(id) {
      const target = this.downloads.find((d) => d.id === id);
      return target ? { ...target, parts: Array.isArray(target.parts) ? target.parts.map((p) => ({ ...p })) : [] } : null;
    }

    updateDownload(id, patch = {}) {
      const target = this.downloads.find((d) => d.id === id);
      if (!target) return null;
      if (patch.filename !== undefined) target.filename = String(patch.filename);
      if (patch.mimeType !== undefined) target.mimeType = String(patch.mimeType);
      if (patch.totalBytes !== undefined) target.totalBytes = Number(patch.totalBytes) || 0;
      if (patch.receivedBytes !== undefined) target.receivedBytes = Number(patch.receivedBytes) || 0;
      if (patch.savePath !== undefined) target.savePath = String(patch.savePath);
      if (patch.state !== undefined) target.state = String(patch.state);
      if (patch.acceptRanges !== undefined) target.acceptRanges = Boolean(patch.acceptRanges);
      if (patch.partsCount !== undefined) target.partsCount = Math.max(1, Number(patch.partsCount) || 1);
      if (patch.parts !== undefined && Array.isArray(patch.parts)) {
        target.parts = patch.parts.map((p) => ({ ...p }));
      }
      if (patch.speedBps !== undefined) target.speedBps = Number(patch.speedBps) || 0;
      if (patch.error !== undefined) target.error = String(patch.error || '');
      if (patch.referer !== undefined) target.referer = String(patch.referer || '');
      target.updatedAt = Date.now();
      this.save();
      return { ...target, parts: Array.isArray(target.parts) ? target.parts.map((p) => ({ ...p })) : [] };
    }

    listDownloads() {
      return this.downloads.map((d) => ({
        ...d,
        parts: Array.isArray(d.parts) ? d.parts.map((p) => ({ ...p })) : [],
      }));
    }

    deleteDownload(id) {
      const prevLen = this.downloads.length;
      this.downloads = this.downloads.filter((d) => d.id !== id);
      if (this.downloads.length !== prevLen) {
        this.save();
        return true;
      }
      return false;
    }

    clearDownloads() {
      this.downloads = [];
      this.save();
      return true;
    }

    // Theme & Shields / Privacy Settings
    getAppTheme() {
      return ['off', 'dark', 'amoled'].includes(this.appTheme) ? this.appTheme : 'off';
    }

    setAppTheme(mode) {
      const next = ['off', 'dark', 'amoled'].includes(mode) ? mode : 'off';
      this.appTheme = next;
      this.defaultShields.darkMode = next;
      this.save();
      return next;
    }

    getDefaultShields() {
      return { ...this.defaultShields };
    }

    updateDefaultShields(patch = {}) {
      for (const k of ['shieldsEnabled', 'blockAdsTrackers', 'blockPopups', 'isolateThirdParty', 'darkenPages']) {
        if (patch[k] !== undefined) this.defaultShields[k] = Boolean(patch[k]);
      }
      if (patch.darkMode !== undefined && ['off', 'dark', 'amoled'].includes(patch.darkMode)) {
        this.appTheme = patch.darkMode;
        this.defaultShields.darkMode = patch.darkMode;
      }
      this.save();
      return this.getDefaultShields();
    }

    getShieldsForOrigin(urlOrOrigin) {
      const origin = normalizeOrigin(urlOrOrigin);
      const override = origin && this.originShields[origin] ? this.originShields[origin] : {};
      const siteDarkMode = ['off', 'dark', 'amoled'].includes(override.darkMode) ? override.darkMode : 'auto';
      const darkenPages = this.defaultShields.darkenPages !== false;
      const defaultPageDark = darkenPages ? this.getAppTheme() : 'off';
      const dm = siteDarkMode !== 'auto' ? siteDarkMode : defaultPageDark;
      return {
        origin,
        shieldsEnabled: override.shieldsEnabled !== undefined ? override.shieldsEnabled : this.defaultShields.shieldsEnabled,
        blockAdsTrackers: override.blockAdsTrackers !== undefined ? override.blockAdsTrackers : this.defaultShields.blockAdsTrackers,
        blockPopups: override.blockPopups !== undefined ? override.blockPopups : this.defaultShields.blockPopups,
        isolateThirdParty: override.isolateThirdParty !== undefined ? override.isolateThirdParty : this.defaultShields.isolateThirdParty,
        darkenPages,
        darkMode: dm,
        siteDarkMode,
        hasOverride: Boolean(origin && this.originShields[origin]),
      };
    }

    setShieldsForOrigin(urlOrOrigin, patch = {}) {
      if (patch.darkenPages !== undefined) {
        this.defaultShields.darkenPages = Boolean(patch.darkenPages);
      }
      const origin = normalizeOrigin(urlOrOrigin);
      if (!origin) {
        if (patch.darkenPages !== undefined) this.save();
        return { ...this.getDefaultShields(), siteDarkMode: 'auto' };
      }
      const prev = this.originShields[origin] || {};
      const next = { ...prev };
      for (const k of ['shieldsEnabled', 'blockAdsTrackers', 'blockPopups', 'isolateThirdParty']) {
        if (patch[k] !== undefined) next[k] = Boolean(patch[k]);
      }
      if (patch.darkMode === 'auto' || patch.darkMode === null || patch.darkMode === '') {
        delete next.darkMode;
      } else if (patch.darkMode !== undefined && ['off', 'dark', 'amoled'].includes(patch.darkMode)) {
        next.darkMode = patch.darkMode;
      }
      this.originShields[origin] = next;
      this.save();
      return this.getShieldsForOrigin(origin);
    }
  }

  return {
    BrowserDataStore,
    normalizeUrl,
    normalizeOrigin,
    isHistoryExcludedUrl,
  };
});
