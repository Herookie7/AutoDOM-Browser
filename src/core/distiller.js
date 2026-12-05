(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomDistiller = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function cleanText(str, maxLen = 140) {
    if (!str) return '';
    const collapsed = String(str).replace(/\s+/g, ' ').trim();
    if (collapsed.length <= maxLen) return collapsed;
    return collapsed.slice(0, maxLen - 1) + '…';
  }

  function cssEscape(str, doc) {
    const win = doc && doc.defaultView;
    if (win && win.CSS && typeof win.CSS.escape === 'function') {
      return win.CSS.escape(String(str));
    }
    return String(str).replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, '\\$1');
  }

  function isAutoDomUi(el) {
    if (!el || !el.closest) return false;
    return Boolean(el.closest('#__autodom-host, [data-autodom-ui="true"]'));
  }

  function isElementVisible(el, doc) {
    if (!el || el.nodeType !== 1) return false;
    if (isAutoDomUi(el)) return false;
    if (el.closest('[hidden]')) return false;
    const win = doc && doc.defaultView;
    if (win && typeof win.getComputedStyle === 'function') {
      const style = win.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    return true;
  }

  function isUniqueSelector(selector, doc) {
    if (!selector) return false;
    try {
      return doc.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  }

  function isLikelyEphemeralId(id) {
    if (!id) return false;
    // React useId (:r0:) or long random hex/hash suffixes
    return /^:r[0-9a-z]+:$/i.test(id) || /^[a-z]+-[0-9a-f]{8,}$/i.test(id);
  }

  function quoteCssAttr(str) {
    return String(str).replace(/([\\"])/g, '\\$1');
  }

  function buildUniqueSelector(el, doc) {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();

    const id = el.getAttribute('id');
    if (id && !isLikelyEphemeralId(id)) {
      const sel = '#' + cssEscape(id, doc);
      if (isUniqueSelector(sel, doc)) return sel;
    }

    const name = el.getAttribute('name');
    if (name) {
      if (tag === 'input' && (el.type === 'radio' || el.type === 'checkbox') && el.hasAttribute('value')) {
        const valSel = `${tag}[name="${quoteCssAttr(name)}"][value="${quoteCssAttr(el.getAttribute('value'))}"]`;
        if (isUniqueSelector(valSel, doc)) return valSel;
      }
      const nameSel = `${tag}[name="${quoteCssAttr(name)}"]`;
      if (isUniqueSelector(nameSel, doc)) return nameSel;
    }

    for (const attr of ['data-testid', 'data-test', 'data-cy', 'data-field', 'data-original-title', 'data-bs-original-title']) {
      const val = el.getAttribute(attr);
      if (val) {
        const attrSel = `${tag}[${attr}="${quoteCssAttr(val)}"]`;
        if (isUniqueSelector(attrSel, doc)) return attrSel;
      }
    }

    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.length <= 80) {
      const ariaSel = `${tag}[aria-label="${quoteCssAttr(ariaLabel)}"]`;
      if (isUniqueSelector(ariaSel, doc)) return ariaSel;
    }

    if (id) {
      const sel = '#' + cssEscape(id, doc);
      if (isUniqueSelector(sel, doc)) return sel;
    }

    // Minimal structural CSS path anchored at nearest unique ancestor or body
    const segments = [];
    let current = el;
    while (current && current.nodeType === 1 && current !== doc.documentElement) {
      const curTag = current.tagName.toLowerCase();
      if (current !== el && current.id && !isLikelyEphemeralId(current.id)) {
        const anchor = '#' + cssEscape(current.id, doc);
        const candidate = anchor + ' > ' + segments.join(' > ');
        if (isUniqueSelector(candidate, doc)) return candidate;
      }

      let part = curTag;
      if (current.parentElement) {
        const siblings = Array.from(current.parentElement.children).filter(
          (c) => c.tagName === current.tagName
        );
        if (siblings.length > 1) {
          const idx = siblings.indexOf(current) + 1;
          part += `:nth-of-type(${idx})`;
        }
      }
      segments.unshift(part);

      const pathCandidate = segments.join(' > ');
      if (isUniqueSelector(pathCandidate, doc)) return pathCandidate;
      if (current === doc.body) break;
      current = current.parentElement;
    }

    return segments.join(' > ');
  }

  function extractLabelTextExcludingControls(node) {
    if (!node) return '';
    const parts = [];
    const walk = (cur) => {
      for (const child of cur.childNodes) {
        if (child.nodeType === 3) {
          const t = child.textContent.trim();
          if (t) parts.push(t);
        } else if (child.nodeType === 1) {
          const tag = child.tagName.toLowerCase();
          if (['input', 'select', 'textarea', 'button', 'script', 'style', 'svg'].includes(tag)) {
            continue;
          }
          if (isAutoDomUi(child)) continue;
          walk(child);
        }
      }
    };
    walk(node);
    return cleanText(parts.join(' '), 100);
  }

  function humanizeName(raw) {
    if (!raw) return '';
    return cleanText(
      String(raw)
        .replace(/[\[\]]/g, ' ')
        .replace(/[_-]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2'),
      80
    );
  }

  function getCellColumnIndex(cell) {
    const row = cell.parentElement;
    if (!row) return -1;
    let col = 0;
    for (const sibling of row.children) {
      if (sibling === cell) return col;
      const span = parseInt(sibling.getAttribute('colspan') || '1', 10) || 1;
      col += span;
    }
    return col;
  }

  function extractTableHeaders(table) {
    let headerRows = Array.from(table.querySelectorAll(':scope > thead > tr'));
    if (headerRows.length === 0) {
      const firstRow = table.querySelector(':scope > tbody > tr, :scope > tr');
      if (firstRow && firstRow.querySelector('th')) {
        headerRows = [firstRow];
      }
    }
    if (headerRows.length === 0) return [];
    const targetRow = headerRows[headerRows.length - 1];
    const headers = [];
    for (const cell of targetRow.children) {
      if (cell.tagName !== 'TH' && cell.tagName !== 'TD') continue;
      const span = parseInt(cell.getAttribute('colspan') || '1', 10) || 1;
      const text = extractLabelTextExcludingControls(cell) || cleanText(cell.textContent, 80);
      for (let i = 0; i < span; i++) {
        headers.push(text || `Column ${headers.length + 1}`);
      }
    }
    return headers;
  }

  function getTableBodyRows(table) {
    const theadRows = new Set(Array.from(table.querySelectorAll(':scope > thead > tr')));
    const tfootRows = new Set(Array.from(table.querySelectorAll(':scope > tfoot > tr')));
    let rows = Array.from(table.querySelectorAll(':scope > tbody > tr'));
    if (rows.length === 0) {
      rows = Array.from(table.querySelectorAll(':scope > tr'));
    }
    return rows.filter((tr, idx) => {
      if (theadRows.has(tr) || tfootRows.has(tr)) return false;
      if (idx === 0 && theadRows.size === 0 && tr.querySelector('th') && !tr.querySelector('input, select, textarea')) {
        return false;
      }
      return true;
    });
  }

  function getCellValueText(cell) {
    const text = extractLabelTextExcludingControls(cell);
    if (text) return text;
    const roInput = cell.querySelector('input[readonly], input[disabled]');
    if (roInput && roInput.value) return cleanText(roInput.value, 80);
    return '';
  }

  function detectRowKeyColumn(headers, parsedRows) {
    if (!parsedRows.length) return null;
    const colCount = Math.max(
      headers.length,
      ...parsedRows.map((r) => r.cellValues.length)
    );
    let best = null;
    for (let c = 0; c < colCount; c++) {
      const vals = parsedRows.map((r) => (r.cellValues[c] || '').trim());
      const nonEmpty = vals.filter(Boolean);
      if (nonEmpty.length === 0) continue;
      const unique = new Set(nonEmpty);
      const uniqueRatio = unique.size / parsedRows.length;
      if (uniqueRatio < 0.9 || nonEmpty.length < parsedRows.length) continue;

      const header = headers[c] || `Column ${c + 1}`;
      let score = uniqueRatio * 100;
      if (/\b(id|roll|reg|code|emp|sku|no|number|email|acct|invoice|ref|uid|student)\b/i.test(header)) {
        score += 50;
      }
      if (/^(action|actions|select|status|remarks|edit|delete)$/i.test(header)) {
        score -= 40;
      }
      const idLikeRatio =
        nonEmpty.filter((v) => /^[A-Za-z0-9._@/-]{2,36}$/.test(v)).length / nonEmpty.length;
      score += idLikeRatio * 20;

      if (!best || score > best.score) {
        best = { index: c, header, score };
      }
    }
    return best ? { index: best.index, header: best.header } : null;
  }

  function buildRelativeCellSelector(cellIndex, control) {
    const tag = control.tagName.toLowerCase();
    const type = tag === 'input' ? (control.getAttribute('type') || 'text').toLowerCase() : null;
    const tdSel = `td:nth-child(${cellIndex + 1})`;
    if (type) return `${tdSel} input[type="${type}"]`;
    return `${tdSel} ${tag}`;
  }

  function isAdOrTrackerNoise(el) {
    if (!el || !el.closest) return false;
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.__AutoDomContentBlocker &&
      typeof globalThis.__AutoDomContentBlocker.isAdOrTrackerElement === 'function'
    ) {
      if (globalThis.__AutoDomContentBlocker.isAdOrTrackerElement(el)) return true;
    }
    if (
      el.closest(
        'ins.adsbygoogle, [id^="google_ads_"], [id^="div-gpt-ad"], [data-ad-slot], [data-ad-client], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"]'
      )
    ) {
      return true;
    }
    return false;
  }

  function extractTables(doc, stripAdsTrackers = true) {
    const tables = Array.from(doc.querySelectorAll('table')).filter((t) => {
      if (!isElementVisible(t, doc)) return false;
      if (stripAdsTrackers && isAdOrTrackerNoise(t)) return false;
      // Skip pure layout wrappers that enclose another table
      if (t.querySelector('table')) return false;
      const rows = t.querySelectorAll('tr').length;
      const hasControls = Boolean(t.querySelector('input, select, textarea, button'));
      return rows >= 2 || hasControls;
    });

    const tableMetaByElement = new Map();
    const summaries = [];

    tables.forEach((table, tableIndex) => {
      const tableSelector = buildUniqueSelector(table, doc);
      const headers = extractTableHeaders(table);
      const bodyRows = getTableBodyRows(table);
      const captionEl = table.querySelector(':scope > caption');
      const caption = captionEl ? cleanText(captionEl.textContent, 100) : '';

      const parsedRows = bodyRows.map((tr, rowIndex) => {
        const cellValues = [];
        const cells = Array.from(tr.children).filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
        let colCursor = 0;
        for (const cell of cells) {
          const span = parseInt(cell.getAttribute('colspan') || '1', 10) || 1;
          const val = getCellValueText(cell);
          for (let s = 0; s < span; s++) {
            cellValues[colCursor++] = val;
          }
        }
        return { tr, rowIndex, cells, cellValues };
      });

      const rowKeyColumn = detectRowKeyColumn(headers, parsedRows);

      const cellControlPatternsMap = new Map();
      const allRowKeys = [];
      const rowKeyByTr = new Map();

      parsedRows.forEach((row) => {
        const rowKey = rowKeyColumn ? row.cellValues[rowKeyColumn.index] || '' : '';
        if (rowKey) allRowKeys.push(rowKey);
        rowKeyByTr.set(row.tr, { rowIndex: row.rowIndex, rowKey });

        row.cells.forEach((cell) => {
          const colIdx = getCellColumnIndex(cell);
          const header = headers[colIdx] || `Column ${colIdx + 1}`;
          const controls = cell.querySelectorAll('input:not([type="hidden"]), select, textarea, button');
          controls.forEach((ctrl) => {
            if (!isElementVisible(ctrl, doc)) return;
            const relSel = buildRelativeCellSelector(colIdx, ctrl);
            if (!cellControlPatternsMap.has(relSel)) {
              cellControlPatternsMap.set(relSel, {
                columnIndex: colIdx,
                columnHeader: header,
                relativeSelector: relSel,
                tag: ctrl.tagName.toLowerCase(),
                type:
                  ctrl.tagName.toLowerCase() === 'input'
                    ? (ctrl.getAttribute('type') || 'text').toLowerCase()
                    : ctrl.tagName.toLowerCase(),
              });
            }
          });
        });
      });

      const sampleRows = parsedRows.slice(0, 4).map((row) => {
        const mapped = {};
        row.cellValues.forEach((val, idx) => {
          const key = headers[idx] || `col_${idx + 1}`;
          if (val) mapped[key] = val;
        });
        return {
          rowIndex: row.rowIndex,
          rowKey: rowKeyColumn ? row.cellValues[rowKeyColumn.index] || null : null,
          cells: mapped,
        };
      });

      const rowSelector = table.querySelector(':scope > tbody > tr')
        ? `${tableSelector} > tbody > tr`
        : `${tableSelector} > tr`;

      const summary = {
        tableIndex,
        selector: tableSelector,
        caption: caption || undefined,
        headers,
        rowCount: parsedRows.length,
        rowSelector,
        rowKeyColumn,
        cellControlPatterns: Array.from(cellControlPatternsMap.values()),
        sampleRows,
        allRowKeys: allRowKeys.slice(0, 150),
      };

      summaries.push(summary);
      tableMetaByElement.set(table, {
        summary,
        headers,
        rowKeyByTr,
      });
    });

    return { summaries, tableMetaByElement };
  }

  function resolveLabel(el, doc, tableMetaByElement) {
    // 1. Explicit or wrapping <label>
    if (el.labels && el.labels.length > 0) {
      const txt = Array.from(el.labels)
        .map((l) => extractLabelTextExcludingControls(l))
        .filter(Boolean)
        .join(' ');
      if (txt) return txt;
    }
    const parentLabel = el.closest && el.closest('label');
    if (parentLabel) {
      const txt = extractLabelTextExcludingControls(parentLabel);
      if (txt) return txt;
    }

    // 2. aria-labelledby
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const txt = labelledBy
        .split(/\s+/)
        .map((id) => doc.getElementById(id))
        .filter(Boolean)
        .map((n) => cleanText(n.textContent, 80))
        .filter(Boolean)
        .join(' ');
      if (txt) return txt;
    }

    // 3. aria-label
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return cleanText(ariaLabel, 100);

    // 4. Button / action link intrinsic label (before table column header so icon buttons keep tooltip titles)
    const tag = el.tagName.toLowerCase();
    const isActionTag =
      tag === 'button' ||
      el.getAttribute('role') === 'button' ||
      tag === 'a' ||
      (tag === 'input' && ['submit', 'button', 'reset'].includes((el.type || '').toLowerCase()));

    if (isActionTag) {
      if (tag === 'input' && el.value) return cleanText(el.value, 80);
      const txt = cleanText(el.textContent, 80);
      if (txt) return txt;
      for (const attr of ['data-original-title', 'data-bs-original-title', 'title']) {
        const val = el.getAttribute(attr);
        if (val) return cleanText(val, 100);
      }
    }

    // 5. Table cell column header
    const cell = el.closest && el.closest('td, th');
    if (cell) {
      const table = cell.closest('table');
      const meta = table && tableMetaByElement.get(table);
      if (meta) {
        const colIdx = getCellColumnIndex(cell);
        const colHeader = meta.headers[colIdx];
        if (colHeader) return colHeader;
      }
    }

    // 6. placeholder / title / tooltip / data-label
    for (const attr of ['placeholder', 'title', 'data-original-title', 'data-bs-original-title', 'data-label', 'data-field']) {
      const val = el.getAttribute(attr);
      if (val) return cleanText(val, 100);
    }

    // 7. Nearby sibling / form group label
    const prev = el.previousElementSibling;
    if (prev && ['LABEL', 'SPAN', 'STRONG', 'B', 'DT', 'TH'].includes(prev.tagName)) {
      const txt = cleanText(prev.textContent, 80);
      if (txt) return txt;
    }

    const row = el.closest && el.closest('tr');
    if (row) {
      const firstHeader = row.querySelector('th');
      if (firstHeader && !firstHeader.contains(el)) {
        const txt = cleanText(firstHeader.textContent, 80);
        if (txt) return txt;
      }
    }

    const container = el.closest && el.closest('.form-group, .field, .input-group, fieldset, li, dd');
    if (container) {
      if (container.tagName === 'DD' && container.previousElementSibling?.tagName === 'DT') {
        const dtTxt = cleanText(container.previousElementSibling.textContent, 80);
        if (dtTxt) return dtTxt;
      }
      const lbl = container.querySelector('label, .label, legend');
      if (lbl && !lbl.contains(el)) {
        const txt = extractLabelTextExcludingControls(lbl);
        if (txt) return txt;
      }
    }

    // 8. Fallback to name/id
    return humanizeName(el.getAttribute('name') || el.getAttribute('id') || '');
  }

  function isActionableLink(a) {
    const role = (a.getAttribute('role') || '').toLowerCase();
    if (role === 'button') return true;
    const cls = (a.className || '').toString().toLowerCase();
    if (/\b(btn|button|page-link|next|prev)\b/.test(cls)) return true;
    const txt = cleanText(a.textContent, 40);
    if (a.closest('nav, .pagination, [aria-label*="pagination" i]')) {
      return /^(next|prev|previous|first|last|»|›|«|‹|>|<|\d+)$/i.test(txt);
    }
    if (a.closest('table') && /^(edit|open|view|select|next|prev)/i.test(txt)) {
      return true;
    }
    return false;
  }

  function isPaginationElement(el, label) {
    const text = (label || cleanText(el.textContent, 40) || '').trim();
    if (el.closest('.pagination, [aria-label*="pagination" i]')) return true;
    return /^(next|prev|previous|next page|prev page|load more|»|›|«|‹)$/i.test(text);
  }

  function distillDocument(doc, options = {}) {
    const targetDoc = doc || (typeof document !== 'undefined' ? document : null);
    if (!targetDoc) throw new Error('No document available to distill');
    const stripAdsTrackers = options.stripAdsTrackers !== false;

    const { summaries: tables, tableMetaByElement } = extractTables(targetDoc, stripAdsTrackers);

    const hiddenInputCount = targetDoc.querySelectorAll('input[type="hidden"]').length;
    const rawCandidates = Array.from(
      targetDoc.querySelectorAll(
        'input:not([type="hidden"]), select, textarea, button, [contenteditable="true"], [contenteditable=""], [role="button"], [role="textbox"], [role="combobox"], [role="checkbox"], [role="radio"], [role="switch"], a[href]'
      )
    );

    const fields = [];
    const paginationControls = [];
    const seen = new Set();

    for (const el of rawCandidates) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (stripAdsTrackers && isAdOrTrackerNoise(el)) continue;
      if (!isElementVisible(el, targetDoc)) continue;

      const tag = el.tagName.toLowerCase();
      if (tag === 'a' && !isActionableLink(el)) continue;

      const type =
        tag === 'input'
          ? (el.getAttribute('type') || 'text').toLowerCase()
          : tag === 'select'
            ? el.multiple
              ? 'select-multiple'
              : 'select-one'
            : el.hasAttribute('contenteditable')
              ? 'contenteditable'
              : tag;

      const label = resolveLabel(el, targetDoc, tableMetaByElement);
      const selector = buildUniqueSelector(el, targetDoc);
      const name = el.getAttribute('name') || undefined;
      const id = el.getAttribute('id') || undefined;
      const placeholder = el.getAttribute('placeholder') || undefined;

      // Table association
      let tableContext;
      const cell = el.closest && el.closest('td, th');
      if (cell) {
        const table = cell.closest('table');
        const meta = table && tableMetaByElement.get(table);
        if (meta) {
          const tr = cell.closest('tr');
          const rowInfo = tr && meta.rowKeyByTr.get(tr);
          const colIdx = getCellColumnIndex(cell);
          tableContext = {
            tableIndex: meta.summary.tableIndex,
            tableSelector: meta.summary.selector,
            columnHeader: meta.headers[colIdx] || `Column ${colIdx + 1}`,
            colIndex: colIdx,
            rowIndex: rowInfo ? rowInfo.rowIndex : undefined,
            rowKey: rowInfo && rowInfo.rowKey ? rowInfo.rowKey : undefined,
            relativeCellSelector: buildRelativeCellSelector(colIdx, el),
          };
        }
      }

      let rect;
      if (typeof el.getBoundingClientRect === 'function') {
        const r = el.getBoundingClientRect();
        if (r && (r.width > 0 || r.height > 0)) {
          rect = {
            x: Math.round(r.left),
            y: Math.round(r.top),
            width: Math.round(r.width),
            height: Math.round(r.height),
          };
        }
      }

      const entry = {
        index: fields.length + 1,
        tag,
        type,
        label: label || selector,
        selector,
        name,
        id,
        placeholder,
        required: Boolean(el.required || el.getAttribute('aria-required') === 'true') || undefined,
        disabled: Boolean(el.disabled) || undefined,
        readOnly: Boolean(el.readOnly) || undefined,
        maxLength: el.maxLength > 0 && el.maxLength < 524288 ? el.maxLength : undefined,
        min: el.getAttribute('min') || undefined,
        max: el.getAttribute('max') || undefined,
        pattern: el.getAttribute('pattern') || undefined,
        tableContext,
        rect,
      };

      if (type === 'password') {
        entry.value = el.value ? '***' : '';
      } else if (type === 'checkbox' || type === 'radio') {
        entry.checked = Boolean(el.checked);
        if (el.hasAttribute('value')) entry.value = el.getAttribute('value');
      } else if (tag === 'input' || tag === 'textarea') {
        if (el.value) entry.value = cleanText(el.value, 80);
      } else if (type === 'contenteditable') {
        const t = cleanText(el.textContent, 80);
        if (t) entry.value = t;
      } else if (tag === 'select') {
        entry.value = el.value || '';
        const allOpts = Array.from(el.options || []);
        entry.options = allOpts.slice(0, 40).map((o) => ({
          value: o.value,
          text: cleanText(o.text, 60),
        }));
        if (allOpts.length > 40) {
          entry.totalOptions = allOpts.length;
        }
      }

      const isButtonLike =
        tag === 'button' ||
        tag === 'a' ||
        ['submit', 'button', 'reset'].includes(type) ||
        el.getAttribute('role') === 'button';

      if (isButtonLike) {
        entry.kind = 'action';
        if (
          type === 'submit' ||
          (/\b(submit|save|confirm|send|apply|register|finish|update)\b/i.test(entry.label) &&
            !isPaginationElement(el, entry.label))
        ) {
          entry.isSubmitCandidate = true;
        }
        if (isPaginationElement(el, entry.label)) {
          entry.isPagination = true;
          paginationControls.push({
            label: entry.label,
            selector: entry.selector,
            disabled: Boolean(entry.disabled),
          });
        }
      } else {
        entry.kind = 'input';
      }

      fields.push(entry);
    }

    // Remove undefined keys to keep serialized blueprints lean
    const compactFields = fields.map((f) => {
      const clean = {};
      for (const [k, v] of Object.entries(f)) {
        if (v !== undefined) clean[k] = v;
      }
      return clean;
    });

    const loc = targetDoc.location;
    return {
      url: loc ? loc.href : options.url || '',
      title: cleanText(targetDoc.title, 120),
      extractedAt: new Date().toISOString(),
      stats: {
        totalFields: compactFields.length,
        inputsCount: compactFields.filter((f) => f.kind === 'input').length,
        actionsCount: compactFields.filter((f) => f.kind === 'action').length,
        tablesCount: tables.length,
        hiddenInputsCount: hiddenInputCount,
      },
      fields: compactFields,
      tables,
      paginationControls,
    };
  }

  return {
    distillDocument,
    buildUniqueSelector,
    resolveLabel,
    cleanText,
  };
});
