(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomStorage = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function generateId() {
    if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    if (typeof require === 'function') {
      try {
        return require('crypto').randomUUID();
      } catch {
        // fallback below
      }
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function createFileAdapter(filePath) {
    if (!filePath || typeof require !== 'function') {
      return createMemoryAdapter();
    }
    const fs = require('fs');
    const path = require('path');
    return {
      read() {
        if (!fs.existsSync(filePath)) return null;
        try {
          return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } catch {
          return null;
        }
      },
      write(data) {
        const dir = path.dirname(filePath);
        fs.mkdirSync(dir, { recursive: true });
        const tmpPath = `${filePath}.${process.pid}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
        fs.renameSync(tmpPath, filePath);
      },
    };
  }

  function createLocalStorageAdapter(storageKey) {
    return {
      read() {
        try {
          const raw = globalThis.localStorage && globalThis.localStorage.getItem(storageKey);
          return raw ? JSON.parse(raw) : null;
        } catch {
          return null;
        }
      },
      write(data) {
        if (globalThis.localStorage) {
          globalThis.localStorage.setItem(storageKey, JSON.stringify(data));
        }
      },
    };
  }

  function createMemoryAdapter() {
    let snapshot = null;
    return {
      read: () => snapshot,
      write: (data) => {
        snapshot = JSON.parse(JSON.stringify(data));
      },
    };
  }

  function resolveAdapter(targetOrAdapter, defaultKey) {
    if (!targetOrAdapter) return createMemoryAdapter();
    if (typeof targetOrAdapter === 'object' && typeof targetOrAdapter.read === 'function' && typeof targetOrAdapter.write === 'function') {
      return targetOrAdapter;
    }
    if (typeof targetOrAdapter === 'string') {
      if (typeof require === 'function' && typeof process !== 'undefined' && process.versions && process.versions.node) {
        return createFileAdapter(targetOrAdapter);
      }
      return createLocalStorageAdapter(targetOrAdapter || defaultKey);
    }
    return createMemoryAdapter();
  }

  return {
    generateId,
    createFileAdapter,
    createLocalStorageAdapter,
    createMemoryAdapter,
    resolveAdapter,
  };
});
