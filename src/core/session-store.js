(function (root, factory) {
  const storage =
    typeof module === 'object' && module.exports
      ? require('./storage-adapter')
      : root.__AutoDomStorage;
  const api = factory(storage);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomSessionStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (storage) {
  'use strict';

  function sanitizeTabEntry(t) {
    if (!t || typeof t !== 'object' || t.isPrivate) return null;
    const url = String(t.url || '').trim();
    if (!url || /^about:blank$/i.test(url)) return null;
    return {
      id: String(t.id || '').trim() || storage.generateId(),
      url,
      title: String(t.title || 'New Tab').slice(0, 180),
      desktopMode: Boolean(t.desktopMode),
      scrollX: Math.max(0, Math.round(Number(t.scrollX) || 0)),
      scrollY: Math.max(0, Math.round(Number(t.scrollY) || 0)),
      activeJobId: t.activeJobId ? String(t.activeJobId) : null,
    };
  }

  class SessionStore {
    constructor(filePathOrAdapter) {
      this.adapter = storage.resolveAdapter(filePathOrAdapter, 'autodom_session_v1');
    }

    load() {
      const parsed = this.adapter.read();
      if (!parsed || typeof parsed !== 'object') {
        return { tabs: [], activeTabId: null, closedTabs: [], updatedAt: 0 };
      }
      const tabs = Array.isArray(parsed.tabs)
        ? parsed.tabs.map(sanitizeTabEntry).filter(Boolean).slice(0, 32)
        : [];
      const activeTabId = parsed.activeTabId ? String(parsed.activeTabId) : null;
      const closedTabs = Array.isArray(parsed.closedTabs)
        ? parsed.closedTabs
            .map((c) => {
              if (!c || typeof c !== 'object' || c.isPrivate || !c.url) return null;
              return {
                url: String(c.url),
                title: String(c.title || ''),
                desktopMode: Boolean(c.desktopMode),
              };
            })
            .filter(Boolean)
            .slice(0, 15)
        : [];
      return {
        tabs,
        activeTabId: tabs.some((t) => t.id === activeTabId)
          ? activeTabId
          : tabs.length
          ? tabs[tabs.length - 1].id
          : null,
        closedTabs,
        updatedAt: Number(parsed.updatedAt) || 0,
      };
    }

    save({ tabs = [], activeTabId = null, closedTabs = [] } = {}) {
      const cleanTabs = Array.isArray(tabs)
        ? tabs.map(sanitizeTabEntry).filter(Boolean).slice(0, 32)
        : [];
      const effActiveId = cleanTabs.some((t) => t.id === activeTabId)
        ? activeTabId
        : cleanTabs.length
        ? cleanTabs[cleanTabs.length - 1].id
        : null;
      const cleanClosed = Array.isArray(closedTabs)
        ? closedTabs
            .filter((c) => c && c.url && !c.isPrivate)
            .slice(0, 15)
            .map((c) => ({
              url: String(c.url),
              title: String(c.title || ''),
              desktopMode: Boolean(c.desktopMode),
            }))
        : [];
      const payload = {
        version: 1,
        tabs: cleanTabs,
        activeTabId: effActiveId,
        closedTabs: cleanClosed,
        updatedAt: Date.now(),
      };
      this.adapter.write(payload);
      return payload;
    }

    clear() {
      return this.save({ tabs: [], activeTabId: null, closedTabs: [] });
    }
  }

  return {
    SessionStore,
    sanitizeTabEntry,
  };
});
