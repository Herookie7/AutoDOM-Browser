(function (root, factory) {
  const storage =
    typeof module === 'object' && module.exports
      ? require('./storage-adapter')
      : root.__AutoDomStorage;
  const api = factory(storage);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomVaultStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (storage) {
  'use strict';

  function normalizeOrigin(urlString) {
    if (!urlString) return '';
    try {
      return new URL(urlString).origin;
    } catch {
      return String(urlString).trim();
    }
  }

  class VaultStore {
    constructor(filePathOrAdapter, codec = null) {
      this.adapter = storage.resolveAdapter(filePathOrAdapter, 'autodom_vault_v1');
      this.codec = codec; // Optional { encrypt(str), decrypt(str) }
      this.entries = new Map();
      this.settings = {
        offerSave: true,
        autoFillSingle: false,
      };
      this.load();
    }

    decodeSecret(raw) {
      if (!raw) return '';
      if (this.codec && typeof this.codec.decrypt === 'function') {
        try {
          return this.codec.decrypt(raw);
        } catch {
          return '';
        }
      }
      return String(raw);
    }

    encodeSecret(plain) {
      const str = String(plain ?? '');
      if (this.codec && typeof this.codec.encrypt === 'function') {
        try {
          return this.codec.encrypt(str);
        } catch {
          return str;
        }
      }
      return str;
    }

    load() {
      const parsed = this.adapter.read();
      if (!parsed || typeof parsed !== 'object') return;
      if (parsed.settings && typeof parsed.settings === 'object') {
        this.settings = {
          offerSave: parsed.settings.offerSave !== false,
          autoFillSingle: Boolean(parsed.settings.autoFillSingle),
        };
      }
      if (Array.isArray(parsed.entries)) {
        for (const e of parsed.entries) {
          if (e && e.id && e.origin) {
            this.entries.set(e.id, {
              ...e,
              password: this.decodeSecret(e.passwordEnc !== undefined ? e.passwordEnc : e.password),
            });
          }
        }
      }
    }

    save() {
      const serializedEntries = Array.from(this.entries.values()).map((e) => {
        const copy = { ...e };
        copy.passwordEnc = this.encodeSecret(copy.password);
        delete copy.password;
        return copy;
      });
      this.adapter.write({
        version: 1,
        settings: this.settings,
        entries: serializedEntries,
      });
    }

    getSettings() {
      return { ...this.settings };
    }

    updateSettings(patch) {
      if (!patch || typeof patch !== 'object') return this.getSettings();
      if (patch.offerSave !== undefined) this.settings.offerSave = Boolean(patch.offerSave);
      if (patch.autoFillSingle !== undefined) this.settings.autoFillSingle = Boolean(patch.autoFillSingle);
      this.save();
      return this.getSettings();
    }

    listCredentials(originFilter = null) {
      const filterOrigin = originFilter ? normalizeOrigin(originFilter) : null;
      return Array.from(this.entries.values())
        .filter((e) => !filterOrigin || e.origin === filterOrigin)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .map((e) => ({ ...e }));
    }

    findForOrigin(urlOrOrigin) {
      return this.listCredentials(urlOrOrigin);
    }

    hasMatchingCredential(urlOrOrigin, username, password) {
      const origin = normalizeOrigin(urlOrOrigin);
      const u = String(username || '').trim();
      const p = String(password || '');
      return Array.from(this.entries.values()).some(
        (e) => e.origin === origin && e.username === u && e.password === p
      );
    }

    saveCredential({
      id,
      url,
      origin,
      label = '',
      username = '',
      password = '',
      usernameSelector = '',
      passwordSelector = '',
    }) {
      const normOrigin = normalizeOrigin(origin || url);
      if (!normOrigin || normOrigin === 'null') {
        throw new Error('Valid site origin is required to save login');
      }
      const cleanUser = String(username ?? '').trim();
      const cleanPass = String(password ?? '');
      if (!cleanPass) {
        throw new Error('Password cannot be empty');
      }

      // Update existing entry if same id OR same (origin + username)
      let target = id ? this.entries.get(id) : null;
      if (!target) {
        target = Array.from(this.entries.values()).find(
          (e) => e.origin === normOrigin && e.username === cleanUser
        );
      }

      const now = Date.now();
      const record = {
        id: target ? target.id : storage.generateId(),
        origin: normOrigin,
        label: String(label || '').trim() || normOrigin.replace(/^https?:\/\//, ''),
        username: cleanUser,
        password: cleanPass,
        usernameSelector: String(usernameSelector || target?.usernameSelector || ''),
        passwordSelector: String(passwordSelector || target?.passwordSelector || ''),
        createdAt: target ? target.createdAt : now,
        updatedAt: now,
      };

      this.entries.set(record.id, record);
      this.save();
      return { ...record };
    }

    deleteCredential(id) {
      const removed = this.entries.delete(id);
      if (removed) this.save();
      return removed;
    }
  }

  return {
    VaultStore,
    normalizeOrigin,
  };
});
