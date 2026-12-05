(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomRuntime = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  class AutoDomAbortError extends Error {
    constructor(message = 'Execution stopped by AutoDOM Kill Switch') {
      super(message);
      this.name = 'AutoDomAbortError';
      this.isAutoDomAbort = true;
    }
  }

  function stripMarkdownCodeFences(code) {
    if (!code) return '';
    let trimmed = String(code).trim();
    const fenceMatch = trimmed.match(/^```(?:javascript|js|ts|typescript)?\s*\n([\s\S]*?)\n```\s*$/i);
    if (fenceMatch) {
      return fenceMatch[1].trim();
    }
    return trimmed;
  }

  function parseDelimitedLine(line, delimiter) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  function parseDataset(raw) {
    if (!raw || !String(raw).trim()) return [];
    const text = String(raw).trim();
    if (text.startsWith('[') || text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text);
        return Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        // Fall through to CSV/TSV parser
      }
    }

    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return [];

    const firstLine = lines[0];
    const tabCount = (firstLine.match(/\t/g) || []).length;
    const commaCount = (firstLine.match(/,/g) || []).length;
    const delimiter = tabCount >= commaCount && tabCount > 0 ? '\t' : ',';

    const headers = parseDelimitedLine(firstLine, delimiter);
    if (lines.length === 1) {
      return [{ values: headers }];
    }

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseDelimitedLine(lines[i], delimiter);
      const obj = {};
      headers.forEach((h, idx) => {
        const key = h || `col_${idx + 1}`;
        obj[key] = cols[idx] !== undefined ? cols[idx] : '';
      });
      rows.push(obj);
    }
    return rows;
  }

  function normalizeText(str) {
    return String(str || '').replace(/\s+/g, ' ').trim();
  }

  function coerceBool(val) {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') return val !== 0;
    const s = String(val || '').trim().toLowerCase();
    if (['true', '1', 'yes', 'y', 'on', 'checked'].includes(s)) return true;
    if (['false', '0', 'no', 'n', 'off', '', 'unchecked'].includes(s)) return false;
    return Boolean(val);
  }

  function getElementRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return null;
    const r = el.getBoundingClientRect();
    if (!r) return null;
    return {
      x: Math.round(r.left),
      y: Math.round(r.top),
      width: Math.round(r.width),
      height: Math.round(r.height),
    };
  }

  function getTableRowRect(el) {
    const tr = el && el.closest ? el.closest('tr') : null;
    return tr ? getElementRect(tr) : null;
  }

  function inferLabel(el, doc) {
    if (!el) return '';
    if (el.labels && el.labels.length > 0) {
      const t = normalizeText(el.labels[0].textContent);
      if (t) return t;
    }
    const aria = el.getAttribute && el.getAttribute('aria-label');
    if (aria) return normalizeText(aria);
    if (el.getAttribute) {
      for (const attr of ['data-original-title', 'data-bs-original-title', 'title', 'placeholder']) {
        const val = el.getAttribute(attr);
        if (val) return normalizeText(val);
      }
    }
    const name = el.getAttribute && el.getAttribute('name');
    if (name) return name;
    const id = el.getAttribute && el.getAttribute('id');
    if (id) return '#' + id;
    const txt = normalizeText(el.textContent);
    if (txt) return txt.slice(0, 60);
    return el.tagName ? el.tagName.toLowerCase() : 'element';
  }

  function parseUserScriptMetadata(code) {
    const text = String(code || '');
    const blockMatch = text.match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/);
    if (!blockMatch) return null;
    const meta = { name: '', description: '', matches: [] };
    for (const line of blockMatch[1].split(/\r?\n/)) {
      const m = line.match(/^\s*\/\/\s*@(\S+)\s+(.+?)\s*$/);
      if (!m) continue;
      const [, key, val] = m;
      if (key === 'name' && !meta.name) meta.name = val;
      else if (key === 'description' && !meta.description) meta.description = val;
      else if (key === 'match') meta.matches.push(val);
    }
    return meta;
  }

  function resolveElement(target, doc) {
    if (!target) return null;
    if (typeof target === 'object' && target.nodeType === 1) {
      return target;
    }
    if (typeof target === 'string') {
      try {
        return doc.querySelector(target);
      } catch {
        return null;
      }
    }
    if (typeof target === 'object' && target.selector) {
      try {
        return doc.querySelector(target.selector);
      } catch {
        return null;
      }
    }
    return null;
  }

  function findRowByKey(tableOrSelector, keyValue, keyColumnIndex, doc = document) {
    const table =
      typeof tableOrSelector === 'string'
        ? doc.querySelector(tableOrSelector)
        : tableOrSelector;
    if (!table) return null;

    const target = normalizeText(keyValue);
    const targetLower = target.toLowerCase();
    const theadRows = new Set(Array.from(table.querySelectorAll('thead tr')));
    const rows = Array.from(table.querySelectorAll('tbody tr, tr')).filter((tr) => !theadRows.has(tr));

    for (const tr of rows) {
      const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
      const inspectCells =
        typeof keyColumnIndex === 'number' && keyColumnIndex >= 0
          ? cells[keyColumnIndex]
            ? [cells[keyColumnIndex]]
            : []
          : cells;

      for (const cell of inspectCells) {
        let cellText = normalizeText(cell.textContent);
        if (!cellText) {
          const ro = cell.querySelector('input[readonly], input[disabled]');
          if (ro) cellText = normalizeText(ro.value);
        }
        if (cellText === target || (targetLower && cellText.toLowerCase() === targetLower)) {
          return tr;
        }
      }
    }
    return null;
  }

  function validatePlannedWrite(el, value) {
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : tag;

    if (el.disabled) {
      return { valid: false, warning: 'Element is disabled' };
    }
    if (el.readOnly) {
      return { valid: false, warning: 'Element is read-only' };
    }

    if (tag === 'select') {
      const str = String(value ?? '');
      const opts = Array.from(el.options || []);
      const match =
        opts.find((o) => o.value === str) ||
        opts.find((o) => normalizeText(o.text).toLowerCase() === normalizeText(str).toLowerCase());
      if (!match) {
        return { valid: false, warning: `Option "${str}" not found in <select>` };
      }
      return { valid: true, normalizedValue: match.text || match.value };
    }

    if (type === 'number') {
      const num = Number(value);
      if (value !== '' && Number.isNaN(num)) {
        return { valid: false, warning: `"${value}" is not a valid number` };
      }
      const min = el.getAttribute('min');
      const max = el.getAttribute('max');
      if (min !== null && min !== '' && num < Number(min)) {
        return { valid: false, warning: `Value ${num} < min (${min})` };
      }
      if (max !== null && max !== '' && num > Number(max)) {
        return { valid: false, warning: `Value ${num} > max (${max})` };
      }
    }

    if (el.maxLength > 0 && el.maxLength < 524288) {
      const str = String(value ?? '');
      if (str.length > el.maxLength) {
        return { valid: false, warning: `Length ${str.length} exceeds maxLength (${el.maxLength})` };
      }
    }

    return { valid: true };
  }

  function applyFrameworkSafeValue(el, value, doc) {
    const win = doc.defaultView || window;
    const tag = el.tagName.toLowerCase();
    const type = tag === 'input' ? (el.getAttribute('type') || 'text').toLowerCase() : tag;

    if (typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ block: 'center', behavior: 'instant' });
      } catch {
        el.scrollIntoView();
      }
    }
    if (typeof el.focus === 'function') {
      el.focus({ preventScroll: true });
    }

    if (type === 'checkbox') {
      const desired = coerceBool(value);
      if (Boolean(el.checked) !== desired) {
        el.click();
        if (Boolean(el.checked) !== desired) {
          const desc = Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'checked');
          if (desc && desc.set) desc.set.call(el, desired);
          else el.checked = desired;
          el.dispatchEvent(new win.Event('input', { bubbles: true }));
          el.dispatchEvent(new win.Event('change', { bubbles: true }));
        }
      }
      return desired;
    }

    if (type === 'radio') {
      const str = String(value ?? '');
      // If radio value matches or caller passed truthy to select this radio directly
      if (value === true || el.value === str) {
        if (!el.checked) el.click();
        return el.value;
      }
      // Try finding matching radio in same named group
      if (el.name) {
        const group = Array.from(doc.querySelectorAll(`input[type="radio"][name="${el.name}"]`));
        const targetRadio = group.find((r) => r.value === str);
        if (targetRadio) {
          if (!targetRadio.checked) targetRadio.click();
          return targetRadio.value;
        }
      }
      if (!el.checked) el.click();
      return el.value;
    }

    if (tag === 'select') {
      const str = String(value ?? '');
      const opts = Array.from(el.options || []);
      const match =
        opts.find((o) => o.value === str) ||
        opts.find((o) => normalizeText(o.text).toLowerCase() === normalizeText(str).toLowerCase());
      if (!match) {
        throw new Error(`Select option "${str}" not found`);
      }
      const prev = el.value;
      const desc = Object.getOwnPropertyDescriptor(win.HTMLSelectElement.prototype, 'value');
      if (desc && desc.set) desc.set.call(el, match.value);
      else el.value = match.value;
      if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
        el._valueTracker.setValue(prev);
      }
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
      el.dispatchEvent(new win.Event('blur', { bubbles: true }));
      return match.value;
    }

    if (el.hasAttribute('contenteditable')) {
      const str = String(value ?? '');
      el.textContent = str;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
      el.dispatchEvent(new win.Event('blur', { bubbles: true }));
      return str;
    }

    const str = String(value ?? '');
    const proto = tag === 'textarea' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    const prev = el.value;
    if (desc && desc.set) {
      desc.set.call(el, str);
    } else {
      el.value = str;
    }
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      el._valueTracker.setValue(prev);
    }
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    el.dispatchEvent(new win.Event('blur', { bubbles: true }));
    return str;
  }

  function createVirtualStorage(getRealStorage) {
    const store = new Map();
    try {
      const realStorage = typeof getRealStorage === 'function' ? getRealStorage() : getRealStorage;
      if (realStorage) {
        for (let i = 0; i < realStorage.length; i++) {
          const k = realStorage.key(i);
          if (k !== null) store.set(k, realStorage.getItem(k));
        }
      }
    } catch {
      // ignore opaque origin / sandboxed storage restrictions
    }
    return {
      getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
      setItem: (k, v) => store.set(String(k), String(v)),
      removeItem: (k) => store.delete(String(k)),
      clear: () => store.clear(),
      key: (i) => Array.from(store.keys())[i] ?? null,
      get length() {
        return store.size;
      },
    };
  }

  function installDryRunDomInterceptor(doc, onRecord) {
    const win = doc.defaultView || window;
    const virtualValues = new WeakMap();
    const virtualChecked = new WeakMap();
    const restorers = [];
    const dryTimerQueue = [];
    let timerSeq = 1;

    function isAutoDomEl(el) {
      return Boolean(el && el.closest && el.closest('#__autodom-host, [data-autodom-ui="true"]'));
    }

    function patchProp(proto, propName, customDescriptor) {
      if (!proto) return;
      const orig = Object.getOwnPropertyDescriptor(proto, propName);
      if (!orig) return;
      Object.defineProperty(proto, propName, {
        configurable: true,
        enumerable: orig.enumerable,
        get: customDescriptor.get(orig),
        set: customDescriptor.set(orig),
      });
      restorers.push(() => Object.defineProperty(proto, propName, orig));
    }

    patchProp(win.HTMLInputElement.prototype, 'value', {
      get: (orig) => function () {
        if (virtualValues.has(this)) return virtualValues.get(this);
        return orig.get.call(this);
      },
      set: (orig) => function (val) {
        if (isAutoDomEl(this)) return orig.set.call(this, val);
        virtualValues.set(this, String(val ?? ''));
        const check = validatePlannedWrite(this, val);
        onRecord({
          kind: 'setValue',
          selector: this.id ? `#${this.id}` : this.name ? `[name="${this.name}"]` : this.tagName.toLowerCase(),
          label: inferLabel(this, doc),
          plannedValue: String(val ?? ''),
          valid: check.valid,
          warning: check.warning,
          rect: getElementRect(this),
          rowRect: getTableRowRect(this),
        });
      },
    });

    patchProp(win.HTMLTextAreaElement.prototype, 'value', {
      get: (orig) => function () {
        if (virtualValues.has(this)) return virtualValues.get(this);
        return orig.get.call(this);
      },
      set: (orig) => function (val) {
        if (isAutoDomEl(this)) return orig.set.call(this, val);
        virtualValues.set(this, String(val ?? ''));
        const check = validatePlannedWrite(this, val);
        onRecord({
          kind: 'setValue',
          selector: this.id ? `#${this.id}` : this.name ? `[name="${this.name}"]` : 'textarea',
          label: inferLabel(this, doc),
          plannedValue: String(val ?? ''),
          valid: check.valid,
          warning: check.warning,
          rect: getElementRect(this),
          rowRect: getTableRowRect(this),
        });
      },
    });

    patchProp(win.HTMLSelectElement.prototype, 'value', {
      get: (orig) => function () {
        if (virtualValues.has(this)) return virtualValues.get(this);
        return orig.get.call(this);
      },
      set: (orig) => function (val) {
        if (isAutoDomEl(this)) return orig.set.call(this, val);
        virtualValues.set(this, String(val ?? ''));
        const check = validatePlannedWrite(this, val);
        onRecord({
          kind: 'setValue',
          selector: this.id ? `#${this.id}` : this.name ? `[name="${this.name}"]` : 'select',
          label: inferLabel(this, doc),
          plannedValue: String(val ?? ''),
          valid: check.valid,
          warning: check.warning,
          rect: getElementRect(this),
          rowRect: getTableRowRect(this),
        });
      },
    });

    patchProp(win.HTMLInputElement.prototype, 'checked', {
      get: (orig) => function () {
        if (virtualChecked.has(this)) return virtualChecked.get(this);
        return orig.get.call(this);
      },
      set: (orig) => function (val) {
        if (isAutoDomEl(this)) return orig.set.call(this, val);
        const boolVal = Boolean(val);
        virtualChecked.set(this, boolVal);
        onRecord({
          kind: 'setValue',
          selector: this.id ? `#${this.id}` : this.name ? `[name="${this.name}"]` : 'input',
          label: inferLabel(this, doc),
          plannedValue: boolVal ? 'checked' : 'unchecked',
          valid: !this.disabled,
          warning: this.disabled ? 'Element is disabled' : undefined,
          rect: getElementRect(this),
          rowRect: getTableRowRect(this),
        });
      },
    });

    // Intercept click & form.submit
    const origClick = win.HTMLElement.prototype.click;
    win.HTMLElement.prototype.click = function () {
      if (isAutoDomEl(this)) return origClick.call(this);
      const isSubmit =
        this.type === 'submit' ||
        (this.tagName === 'BUTTON' && /\b(submit|save|confirm|send|finish)\b/i.test(this.textContent || ''));
      onRecord({
        kind: isSubmit ? 'submit' : 'click',
        selector: this.id ? `#${this.id}` : this.tagName.toLowerCase(),
        label: inferLabel(this, doc),
        valid: !this.disabled,
        warning: this.disabled ? 'Button is disabled' : undefined,
        rect: getElementRect(this),
        rowRect: getTableRowRect(this),
      });
    };
    restorers.push(() => {
      win.HTMLElement.prototype.click = origClick;
    });

    const origSubmit = win.HTMLFormElement.prototype.submit;
    win.HTMLFormElement.prototype.submit = function () {
      onRecord({
        kind: 'submit',
        selector: this.id ? `#${this.id}` : 'form',
        label: 'Form Submit',
        valid: true,
        rect: getElementRect(this),
      });
    };
    restorers.push(() => {
      win.HTMLFormElement.prototype.submit = origSubmit;
    });

    const origRequestSubmit = win.HTMLFormElement.prototype.requestSubmit;
    if (origRequestSubmit) {
      win.HTMLFormElement.prototype.requestSubmit = function () {
        onRecord({
          kind: 'submit',
          selector: this.id ? `#${this.id}` : 'form',
          label: 'Form requestSubmit',
          valid: true,
          rect: getElementRect(this),
        });
      };
      restorers.push(() => {
        win.HTMLFormElement.prototype.requestSubmit = origRequestSubmit;
      });
    }

    const origAlert = win.alert;
    const origConfirm = win.confirm;
    win.alert = (msg) => onRecord({ kind: 'log', label: `alert("${msg}")`, valid: true });
    win.confirm = (msg) => {
      onRecord({ kind: 'log', label: `confirm("${msg}") -> true`, valid: true });
      return true;
    };
    restorers.push(() => {
      win.alert = origAlert;
      win.confirm = origConfirm;
    });

    // Track focus and virtualize document.execCommand for contenteditable/rich-text scripts (e.g. WhatsApp Web)
    let virtualFocusedEl = doc.activeElement || null;
    let activeInsertEl = null;
    let activeInsertEntry = null;

    const origFocus = win.HTMLElement.prototype.focus;
    win.HTMLElement.prototype.focus = function (...args) {
      if (isAutoDomEl(this)) return origFocus.apply(this, args);
      virtualFocusedEl = this;
    };
    restorers.push(() => {
      win.HTMLElement.prototype.focus = origFocus;
    });

    const origExecCommand = doc.execCommand;
    doc.execCommand = function (commandId, _showUI, value) {
      const cmd = String(commandId || '').toLowerCase();
      const targetEl = virtualFocusedEl || doc.activeElement;
      if (cmd === 'selectall') {
        return true;
      }
      if (cmd === 'delete' || cmd === 'forwarddelete') {
        activeInsertEl = null;
        activeInsertEntry = null;
        return true;
      }
      if (cmd === 'inserttext' || cmd === 'inserthtml') {
        const text = String(value ?? '');
        if (targetEl && activeInsertEl === targetEl && activeInsertEntry) {
          activeInsertEntry.plannedValue += text;
        } else {
          activeInsertEl = targetEl;
          activeInsertEntry = {
            kind: 'setValue',
            selector: targetEl
              ? targetEl.id
                ? `#${targetEl.id}`
                : targetEl.getAttribute('role')
                  ? `${targetEl.tagName.toLowerCase()}[role="${targetEl.getAttribute('role')}"]`
                  : targetEl.tagName.toLowerCase()
              : 'activeElement',
            label: targetEl ? inferLabel(targetEl, doc) : 'Rich Text Input',
            plannedValue: text,
            valid: true,
            rect: targetEl ? getElementRect(targetEl) : null,
            rowRect: targetEl ? getTableRowRect(targetEl) : null,
          };
          onRecord(activeInsertEntry);
        }
        return true;
      }
      return true;
    };
    restorers.push(() => {
      if (origExecCommand) doc.execCommand = origExecCommand;
      else delete doc.execCommand;
    });

    const origDispatch = win.EventTarget && win.EventTarget.prototype && win.EventTarget.prototype.dispatchEvent;
    if (origDispatch) {
      win.EventTarget.prototype.dispatchEvent = function (evt) {
        if (isAutoDomEl(this)) return origDispatch.call(this, evt);
        // Prevent synthetic change/input events from triggering ASP.NET AutoPostBack or SPA auto-saves during Dry-Run
        return true;
      };
      restorers.push(() => {
        win.EventTarget.prototype.dispatchEvent = origDispatch;
      });
    }

    const virtualSessionStorage = createVirtualStorage(() => win.sessionStorage);
    const virtualLocalStorage = createVirtualStorage(() => win.localStorage);

    const virtualSetTimeout = (fn, delay = 0, ...args) => {
      const id = timerSeq++;
      dryTimerQueue.push({ id, fn, delay: Number(delay) || 0, args, cancelled: false });
      return id;
    };
    const virtualClearTimeout = (id) => {
      const item = dryTimerQueue.find((t) => t.id === id);
      if (item) item.cancelled = true;
    };

    const origSetTimeout = win.setTimeout;
    const origClearTimeout = win.clearTimeout;
    win.setTimeout = virtualSetTimeout;
    win.clearTimeout = virtualClearTimeout;
    restorers.push(() => {
      win.setTimeout = origSetTimeout;
      win.clearTimeout = origClearTimeout;
    });

    const realLoc = doc.location || win.location;
    const virtualLocation = {
      get href() {
        return realLoc ? realLoc.href : '';
      },
      set href(nextUrl) {
        onRecord({ kind: 'click', label: `Redirect → ${nextUrl}`, valid: true });
      },
      assign(nextUrl) {
        onRecord({ kind: 'click', label: `Navigate → ${nextUrl}`, valid: true });
      },
      replace(nextUrl) {
        onRecord({ kind: 'click', label: `Replace → ${nextUrl}`, valid: true });
      },
      reload() {
        onRecord({ kind: 'click', label: 'Reload page', valid: true });
      },
      get pathname() {
        return realLoc ? realLoc.pathname : '/';
      },
      get origin() {
        return realLoc ? realLoc.origin : '';
      },
      get search() {
        return realLoc ? realLoc.search : '';
      },
      get hash() {
        return realLoc ? realLoc.hash : '';
      },
      toString() {
        return realLoc ? realLoc.href : '';
      },
    };

    const virtualWindow = new Proxy(win, {
      get(target, prop) {
        if (prop === 'location') return virtualLocation;
        if (prop === 'sessionStorage') return virtualSessionStorage;
        if (prop === 'localStorage') return virtualLocalStorage;
        if (prop === 'setTimeout') return virtualSetTimeout;
        if (prop === 'clearTimeout') return virtualClearTimeout;
        const val = Reflect.get(target, prop);
        return typeof val === 'function' ? val.bind(target) : val;
      },
      set(target, prop, value) {
        if (prop === 'location') {
          virtualLocation.href = value;
          return true;
        }
        return Reflect.set(target, prop, value);
      },
    });

    async function drainTimers(maxTicks = 1500) {
      let ticks = 0;
      // Allow any un-awaited async function startup microtasks to enqueue initial timers
      await Promise.resolve();
      await new Promise((r) => origSetTimeout.call(win, r, 0));
      while (dryTimerQueue.length > 0 && ticks < maxTicks) {
        dryTimerQueue.sort((a, b) => a.delay - b.delay || a.id - b.id);
        const item = dryTimerQueue.shift();
        if (!item || item.cancelled) continue;
        ticks++;
        if (typeof item.fn === 'function') {
          await item.fn(...item.args);
        }
        // Flush microtask continuations so async/await loops schedule their next timer
        await Promise.resolve();
        await new Promise((r) => origSetTimeout.call(win, r, 0));
      }
      if (ticks >= maxTicks) {
        onRecord({
          kind: 'log',
          label: `Dry-Run reached ${maxTicks} timer step limit`,
          valid: true,
        });
      }
    }

    return {
      virtualWindow,
      virtualLocation,
      virtualSessionStorage,
      virtualLocalStorage,
      virtualSetTimeout,
      virtualClearTimeout,
      drainTimers,
      restore: () => {
        for (let i = restorers.length - 1; i >= 0; i--) {
          try {
            restorers[i]();
          } catch {
            // ignore restore failure
          }
        }
      },
    };
  }

  function createAutoDomContext(options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const isDryRun = Boolean(options.isDryRun);
    const submitGuard = options.submitGuard !== false;
    const rawData = options.rawData || '';
    const parsedData = Array.isArray(options.parsedData) ? options.parsedData : parseDataset(rawData);
    const hostRpc = options.hostRpc || null;

    let aborted = Boolean(options.aborted);
    let paused = false;
    const dryRunActions = [];
    const logs = [];
    let localState = {
      currentStep: (options.initialState && options.initialState.currentStep) || '',
      totalCount: (options.initialState && options.initialState.totalCount) || parsedData.length || 0,
      completedKeys: [...((options.initialState && options.initialState.completedKeys) || [])],
      failedKeys: [...((options.initialState && options.initialState.failedKeys) || [])],
      custom: { ...((options.initialState && options.initialState.custom) || {}) },
    };

    function checkAborted() {
      if (aborted || (typeof globalThis !== 'undefined' && globalThis.__autodomAbortSignal)) {
        throw new AutoDomAbortError();
      }
    }

    async function waitIfPaused() {
      checkAborted();
      while (paused || (typeof globalThis !== 'undefined' && globalThis.__autodomPauseSignal)) {
        await sleep(150);
        checkAborted();
      }
    }

    function sleep(ms) {
      checkAborted();
      if (isDryRun) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          try {
            checkAborted();
            resolve();
          } catch (err) {
            reject(err);
          }
        }, ms);
        if (typeof globalThis !== 'undefined') {
          globalThis.__autodomActiveTimers = globalThis.__autodomActiveTimers || new Set();
          globalThis.__autodomActiveTimers.add(timer);
        }
      });
    }

    async function callHost(action, payload) {
      if (!hostRpc) return null;
      return hostRpc(action, payload);
    }

    function recordDryRun(entry) {
      dryRunActions.push(entry);
    }

    async function setValue(target, value) {
      await waitIfPaused();

      if (target && typeof target === 'object' && typeof target.frame === 'number' && target.frame > 0) {
        if (isDryRun) {
          recordDryRun({
            kind: 'setValue',
            selector: `[iframe:${target.frame}] ${target.selector}`,
            label: target.selector,
            plannedValue: String(value ?? ''),
            valid: true,
          });
          return true;
        }
        return callHost('frameSetValue', { frameIndex: target.frame, selector: target.selector, value });
      }

      const el = resolveElement(target, doc);
      if (!el) {
        const selDesc = typeof target === 'string' ? target : target?.selector || '(unknown)';
        if (isDryRun) {
          recordDryRun({
            kind: 'missing',
            selector: selDesc,
            label: selDesc,
            plannedValue: String(value ?? ''),
            valid: false,
            warning: `Target not found: ${selDesc}`,
          });
          return false;
        }
        throw new Error(`AutoDOM setValue: Element not found (${selDesc})`);
      }

      if (isDryRun) {
        const check = validatePlannedWrite(el, value);
        recordDryRun({
          kind: 'setValue',
          selector: typeof target === 'string' ? target : inferLabel(el, doc),
          label: inferLabel(el, doc),
          plannedValue: check.normalizedValue !== undefined ? check.normalizedValue : String(value ?? ''),
          valid: check.valid,
          warning: check.warning,
          rect: getElementRect(el),
          rowRect: getTableRowRect(el),
        });
        return check.valid;
      }

      return applyFrameworkSafeValue(el, value, doc);
    }

    async function click(target, opts = {}) {
      await waitIfPaused();

      if (target && typeof target === 'object' && typeof target.frame === 'number' && target.frame > 0) {
        if (isDryRun) {
          recordDryRun({
            kind: 'click',
            selector: `[iframe:${target.frame}] ${target.selector}`,
            label: target.selector,
            valid: true,
          });
          return true;
        }
        return callHost('frameClick', { frameIndex: target.frame, selector: target.selector });
      }

      const el = resolveElement(target, doc);
      if (!el) {
        const selDesc = typeof target === 'string' ? target : target?.selector || '(unknown)';
        if (isDryRun) {
          recordDryRun({
            kind: 'missing',
            selector: selDesc,
            label: selDesc,
            valid: false,
            warning: `Button/element not found: ${selDesc}`,
          });
          return false;
        }
        throw new Error(`AutoDOM click: Element not found (${selDesc})`);
      }

      const isSubmit =
        el.type === 'submit' ||
        (el.tagName === 'BUTTON' &&
          el.type !== 'button' &&
          Boolean(el.form) &&
          !/next|prev|previous/i.test(el.textContent || ''));

      if (isDryRun) {
        recordDryRun({
          kind: isSubmit || opts.isSubmit ? 'submit' : 'click',
          selector: typeof target === 'string' ? target : inferLabel(el, doc),
          label: inferLabel(el, doc),
          valid: !el.disabled,
          warning: el.disabled ? 'Button is disabled' : undefined,
          rect: getElementRect(el),
          rowRect: getTableRowRect(el),
        });
        return true;
      }

      if ((isSubmit || opts.isSubmit) && submitGuard && opts.bypassGuard !== true) {
        return submitOrPause(el);
      }

      if (typeof el.scrollIntoView === 'function') {
        try {
          el.scrollIntoView({ block: 'center', behavior: 'instant' });
        } catch {
          el.scrollIntoView();
        }
      }
      el.click();
      return true;
    }

    async function submitOrPause(target) {
      await waitIfPaused();
      const el = resolveElement(target, doc);
      if (!el) {
        const selDesc = typeof target === 'string' ? target : target?.selector || '(unknown)';
        if (isDryRun) {
          recordDryRun({
            kind: 'missing',
            selector: selDesc,
            label: selDesc,
            valid: false,
            warning: `Submit button not found: ${selDesc}`,
          });
          return false;
        }
        throw new Error(`AutoDOM submitOrPause: Submit target not found (${selDesc})`);
      }

      if (isDryRun) {
        recordDryRun({
          kind: 'submit',
          selector: typeof target === 'string' ? target : inferLabel(el, doc),
          label: inferLabel(el, doc),
          valid: !el.disabled,
          warning: el.disabled ? 'Submit button is disabled' : undefined,
          rect: getElementRect(el),
        });
        return true;
      }

      if (submitGuard) {
        if (typeof el.scrollIntoView === 'function') {
          try {
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
          } catch {
            el.scrollIntoView();
          }
        }
        const decision = await callHost('pauseSubmitGuard', {
          selector: typeof target === 'string' ? target : inferLabel(el, doc),
          label: inferLabel(el, doc),
          rect: getElementRect(el),
        });
        checkAborted();
        if (decision === 'abort') {
          throw new AutoDomAbortError('Aborted at Submit Guard');
        }
      }

      el.click();
      return true;
    }

    async function waitForSelector(selector, timeoutMs = 8000) {
      checkAborted();
      const foundNow = doc.querySelector(selector);
      if (foundNow) return foundNow;
      if (isDryRun) return null;

      const start = Date.now();
      while (Date.now() - start < timeoutMs) {
        checkAborted();
        const el = doc.querySelector(selector);
        if (el) return el;
        await sleep(120);
      }
      throw new Error(`Timed out waiting for selector: ${selector}`);
    }

    async function log(message) {
      const msg = String(message ?? '');
      logs.push({ ts: Date.now(), message: msg });
      if (isDryRun) {
        recordDryRun({ kind: 'log', label: msg, valid: true });
        return;
      }
      await callHost('log', { message: msg });
    }

    async function setTotal(totalCount) {
      localState.totalCount = Number(totalCount) || 0;
      if (!isDryRun) await callHost('setTotal', { totalCount: localState.totalCount });
    }

    async function getState() {
      if (!isDryRun && hostRpc) {
        const remote = await callHost('getState', {});
        if (remote) localState = remote;
      }
      return { ...localState };
    }

    async function isCompleted(key) {
      const k = String(key);
      if (isDryRun) return localState.completedKeys.includes(k);
      const state = await getState();
      return state.completedKeys.includes(k);
    }

    async function markCompleted(key, meta) {
      const k = String(key);
      if (!localState.completedKeys.includes(k)) {
        localState.completedKeys.push(k);
      }
      localState.failedKeys = localState.failedKeys.filter((f) => f.key !== k);
      if (!isDryRun) {
        await callHost('markCompleted', { key: k, meta });
      }
    }

    async function markFailed(key, reason) {
      const k = String(key);
      const entry = { key: k, reason: String(reason || 'Unknown error'), ts: Date.now() };
      localState.failedKeys = localState.failedKeys.filter((f) => f.key !== k);
      localState.failedKeys.push(entry);
      if (isDryRun) {
        recordDryRun({
          kind: 'error',
          label: `${k}: ${entry.reason}`,
          valid: false,
          warning: entry.reason,
        });
        return;
      }
      await callHost('markFailed', entry);
    }

    async function setStep(stepName) {
      localState.currentStep = String(stepName || '');
      if (!isDryRun) await callHost('setStep', { currentStep: localState.currentStep });
    }

    async function saveCheckpoint(patch) {
      Object.assign(localState.custom, patch || {});
      if (!isDryRun) await callHost('saveCheckpoint', { patch: patch || {} });
    }

    return {
      autodom: {
        isDryRun,
        data: parsedData,
        setValue,
        click,
        submitOrPause,
        findRowByKey: (tableOrSel, keyVal, colIdx) => findRowByKey(tableOrSel, keyVal, colIdx, doc),
        waitForSelector,
        sleep,
        log,
        setTotal,
        getState,
        isCompleted,
        markCompleted,
        markFailed,
        setStep,
        saveCheckpoint,
        isAborted: () => aborted || Boolean(globalThis.__autodomAbortSignal),
      },
      abort: () => {
        aborted = true;
      },
      setPaused: (v) => {
        paused = Boolean(v);
      },
      getDryRunActions: () => dryRunActions.slice(),
      getLogs: () => logs.slice(),
      getLocalState: () => ({ ...localState }),
    };
  }

  function installLiveExecutionHooks(doc, ctx, options = {}) {
    const win = doc && doc.defaultView ? doc.defaultView : globalThis;
    const origSetTimeout = win.setTimeout;
    const origClearTimeout = win.clearTimeout;
    const origAlert = win.alert;
    const origConsoleLog = console.log;
    const origConsoleWarn = console.warn;
    const origConsoleError = console.error;

    const pendingTimers = new Set();
    const asyncErrors = [];
    let usedUserTimers = false;

    const trackedSetTimeout = (fn, delay, ...args) => {
      if (ctx.autodom.isAborted()) return 0;
      usedUserTimers = true;
      const wrapped = (...cbArgs) => {
        pendingTimers.delete(timerId);
        if (typeof globalThis !== 'undefined' && globalThis.__autodomActiveTimers) {
          globalThis.__autodomActiveTimers.delete(timerId);
        }
        if (ctx.autodom.isAborted()) return;
        try {
          if (typeof fn === 'function') {
            const out = fn(...cbArgs);
            if (out && typeof out.catch === 'function') {
              out.catch((err) => asyncErrors.push(err));
            }
          }
        } catch (err) {
          asyncErrors.push(err);
        }
      };
      const timerId = origSetTimeout.call(win, wrapped, delay, ...args);
      pendingTimers.add(timerId);
      if (typeof globalThis !== 'undefined') {
        globalThis.__autodomActiveTimers = globalThis.__autodomActiveTimers || new Set();
        globalThis.__autodomActiveTimers.add(timerId);
      }
      return timerId;
    };

    const trackedClearTimeout = (timerId) => {
      pendingTimers.delete(timerId);
      if (typeof globalThis !== 'undefined' && globalThis.__autodomActiveTimers) {
        globalThis.__autodomActiveTimers.delete(timerId);
      }
      return origClearTimeout.call(win, timerId);
    };

    win.setTimeout = trackedSetTimeout;
    win.clearTimeout = trackedClearTimeout;

    const formatArgs = (args) =>
      args
        .map((a) => {
          if (typeof a === 'string') return a;
          try {
            return JSON.stringify(a);
          } catch {
            return String(a);
          }
        })
        .join(' ');

    console.log = (...args) => {
      origConsoleLog.apply(console, args);
      ctx.autodom.log(formatArgs(args)).catch(() => {});
    };
    console.warn = (...args) => {
      origConsoleWarn.apply(console, args);
      ctx.autodom.log('[Warn] ' + formatArgs(args)).catch(() => {});
    };
    console.error = (...args) => {
      origConsoleError.apply(console, args);
      ctx.autodom.log('[Error] ' + formatArgs(args)).catch(() => {});
    };

    if (options.hostRpc) {
      win.alert = (msg) => {
        ctx.autodom.log('[Alert] ' + String(msg ?? '')).catch(() => {});
        options.hostRpc('toast', { message: String(msg ?? '') }).catch(() => {});
      };
    }

    async function waitForPendingTimers() {
      if (!usedUserTimers) {
        if (asyncErrors.length > 0) throw asyncErrors[0];
        return;
      }
      while (true) {
        if (ctx.autodom.isAborted()) {
          throw new AutoDomAbortError();
        }
        if (pendingTimers.size > 0) {
          await new Promise((r) => origSetTimeout.call(win, r, 40));
          continue;
        }
        // Yield once so microtask continuations in un-awaited async functions can enqueue the next timer
        await new Promise((r) => origSetTimeout.call(win, r, 55));
        if (ctx.autodom.isAborted()) {
          throw new AutoDomAbortError();
        }
        if (pendingTimers.size === 0) break;
      }
      if (asyncErrors.length > 0) {
        throw asyncErrors[0];
      }
    }

    return {
      trackedSetTimeout,
      trackedClearTimeout,
      waitForPendingTimers,
      restore: () => {
        for (const id of Array.from(pendingTimers)) {
          origClearTimeout.call(win, id);
        }
        pendingTimers.clear();
        win.setTimeout = origSetTimeout;
        win.clearTimeout = origClearTimeout;
        win.alert = origAlert;
        console.log = origConsoleLog;
        console.warn = origConsoleWarn;
        console.error = origConsoleError;
      },
    };
  }

  async function executeScript(scriptSource, options = {}) {
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const cleanedCode = stripMarkdownCodeFences(scriptSource);
    if (!cleanedCode) {
      throw new Error('Script is empty');
    }

    const ctx = createAutoDomContext(options);
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const recordedFromInterceptor = [];
    let dryHooks = null;
    let liveHooks = null;

    if (options.isDryRun) {
      dryHooks = installDryRunDomInterceptor(doc, (entry) => {
        recordedFromInterceptor.push(entry);
      });
    } else {
      liveHooks = installLiveExecutionHooks(doc, ctx, options);
    }

    try {
      const win = doc && doc.defaultView ? doc.defaultView : globalThis;
      if (options.isDryRun && dryHooks) {
        const fn = new AsyncFunction(
          'autodom',
          'RECORDS',
          'DATA',
          'document',
          'window',
          'location',
          'sessionStorage',
          'localStorage',
          'setTimeout',
          'clearTimeout',
          'Event',
          'KeyboardEvent',
          'MouseEvent',
          'InputEvent',
          'alert',
          'confirm',
          cleanedCode
        );
        const result = await fn(
          ctx.autodom,
          ctx.autodom.data,
          ctx.autodom.data,
          doc,
          dryHooks.virtualWindow,
          dryHooks.virtualLocation,
          dryHooks.virtualSessionStorage,
          dryHooks.virtualLocalStorage,
          dryHooks.virtualSetTimeout,
          dryHooks.virtualClearTimeout,
          win.Event || globalThis.Event,
          win.KeyboardEvent || win.Event || globalThis.Event,
          win.MouseEvent || win.Event || globalThis.Event,
          win.InputEvent || win.Event || globalThis.Event,
          dryHooks.virtualWindow.alert,
          dryHooks.virtualWindow.confirm
        );
        await dryHooks.drainTimers();
        const actions = [...ctx.getDryRunActions(), ...recordedFromInterceptor];
        return {
          ok: true,
          result,
          actions,
          logs: ctx.getLogs(),
          state: ctx.getLocalState(),
        };
      }

      const fn = new AsyncFunction(
        'autodom',
        'RECORDS',
        'DATA',
        'document',
        'window',
        'setTimeout',
        'clearTimeout',
        'Event',
        'KeyboardEvent',
        'MouseEvent',
        'InputEvent',
        'alert',
        'confirm',
        cleanedCode
      );
      const result = await fn(
        ctx.autodom,
        ctx.autodom.data,
        ctx.autodom.data,
        doc,
        win,
        liveHooks.trackedSetTimeout,
        liveHooks.trackedClearTimeout,
        win.Event || globalThis.Event,
        win.KeyboardEvent || win.Event || globalThis.Event,
        win.MouseEvent || win.Event || globalThis.Event,
        win.InputEvent || win.Event || globalThis.Event,
        win.alert,
        win.confirm
      );
      await liveHooks.waitForPendingTimers();

      return {
        ok: true,
        result,
        actions: ctx.getDryRunActions(),
        logs: ctx.getLogs(),
        state: ctx.getLocalState(),
      };
    } catch (err) {
      if (err && err.isAutoDomAbort) {
        return {
          ok: false,
          aborted: true,
          error: err.message,
          actions: [...ctx.getDryRunActions(), ...recordedFromInterceptor],
          logs: ctx.getLogs(),
          state: ctx.getLocalState(),
        };
      }
      return {
        ok: false,
        aborted: false,
        error: err && err.message ? err.message : String(err),
        stack: err && err.stack ? err.stack : undefined,
        actions: [...ctx.getDryRunActions(), ...recordedFromInterceptor],
        logs: ctx.getLogs(),
        state: ctx.getLocalState(),
      };
    } finally {
      if (dryHooks) dryHooks.restore();
      if (liveHooks) liveHooks.restore();
    }
  }

  return {
    AutoDomAbortError,
    stripMarkdownCodeFences,
    parseUserScriptMetadata,
    parseDataset,
    findRowByKey,
    validatePlannedWrite,
    applyFrameworkSafeValue,
    createAutoDomContext,
    executeScript,
  };
});
