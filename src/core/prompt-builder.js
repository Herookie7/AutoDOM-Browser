(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomPromptBuilder = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function stripRects(field) {
    const { rect, ...rest } = field;
    return rest;
  }

  function buildCompactBlueprint(frameResults) {
    const frames = Array.isArray(frameResults) ? frameResults : [frameResults];
    const main = frames.find((f) => f.isMainFrame) || frames[0] || {
      url: '',
      title: '',
      fields: [],
      tables: [],
      paginationControls: [],
      stats: {},
    };

    const standaloneFields = [];
    const actions = [];
    const tables = [];
    const paginationControls = [];
    const iframes = [];

    for (const frame of frames) {
      const frameTag = frame.isMainFrame
        ? undefined
        : {
            frameIndex: frame.frameIndex,
            frameName: frame.frameName || undefined,
            frameUrl: frame.frameUrl || frame.url || undefined,
          };

      if (!frame.isMainFrame) {
        iframes.push({
          frameIndex: frame.frameIndex,
          frameName: frame.frameName || undefined,
          frameUrl: frame.frameUrl || frame.url || undefined,
          inputsCount: (frame.fields || []).filter((f) => f.kind === 'input').length,
          tablesCount: (frame.tables || []).length,
        });
      }

      for (const f of frame.fields || []) {
        const cleaned = stripRects(f);
        if (frameTag) cleaned.frame = frameTag;
        if (f.tableContext) continue;

        if (f.kind === 'action') {
          actions.push(cleaned);
        } else {
          standaloneFields.push(cleaned);
        }
      }

      for (const t of frame.tables || []) {
        const tableEntry = { ...t };
        if (frameTag) tableEntry.frame = frameTag;
        tables.push(tableEntry);
      }

      for (const p of frame.paginationControls || []) {
        const pagEntry = { ...p };
        if (frameTag) pagEntry.frame = frameTag;
        paginationControls.push(pagEntry);
      }
    }

    return {
      url: main.url || '',
      title: main.title || '',
      iframes: iframes.length ? iframes : undefined,
      standaloneFields,
      tables,
      actions,
      paginationControls: paginationControls.length ? paginationControls : undefined,
    };
  }

  function removeUndefined(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function buildAiPrompt(frameResults, options = {}) {
    const {
      userData = '',
      submitGuard = true,
      persistentMode = true,
    } = options;

    const blueprint = removeUndefined(buildCompactBlueprint(frameResults));
    const blueprintJson = JSON.stringify(blueprint, null, 2);

    const lines = [
      'You are writing a browser automation JavaScript snippet for **ArianFlow** (`ArianFlow: Browser Automator`).',
      'Generate a clean, self-contained **async** JavaScript script (top-level `await` is supported) that maps my data onto the distilled Page Blueprint below.',
      '',
      '### ArianFlow Runtime API (`window.autodom` — already injected on the page)',
      '- `await autodom.setValue(target, value)` — Framework-safe setter (dispatches native setters + `input`/`change`/`blur` for React, Angular, Vue, checkboxes, radios, `<select>`, and `contenteditable`). `target` can be a CSS selector string, DOM `Element`, or `{ selector, frame: frameIndex }` for iframes.',
      '- `await autodom.click(target)` — Scrolls into view and clicks a button/link.',
      '- `autodom.findRowByKey(tableSelector, keyValue, keyColumnIndex?)` — Finds a `<tr>` by matching its unique row key text (survives table re-sorting across page reloads).',
      '- Inside a matched row: `await autodom.setValue(row.querySelector(relativeSelector), value)`',
      '- `await autodom.waitForSelector(selector, timeoutMs?)` — Waits for dynamic DOM elements.',
      '- `autodom.data` — Contains the parsed records if I loaded CSV/JSON in the ArianFlow Dataset panel (or embed parsed data directly in the script if not).',
      '- `autodom.log(message)` — Writes status updates to the ArianFlow Drawer & HUD.',
    ];

    if (persistentMode) {
      lines.push(
        '',
        '### Reload-Persistent Checkpoint API (Survives page reloads & pagination)',
        '- `await autodom.setTotal(n)` — Sets total records for progress HUD.',
        '- `await autodom.isCompleted(uniqueKey)` — Returns `true` if already saved on an earlier page/reload.',
        '- `await autodom.markCompleted(uniqueKey, meta?)` — Saves checkpoint IMMEDIATELY **before** clicking Save/Submit/Next Page.',
        '- `await autodom.markFailed(uniqueKey, reason)` — Logs failed/missing rows cleanly without crashing the whole run.',
        '- `await autodom.getState()` / `await autodom.saveCheckpoint(patch)` — Stores custom step metadata across reloads.'
      );
    }

    lines.push(
      '',
      '### Safety & Execution Rules',
      '1. Output ONLY executable JavaScript inside a single ```javascript code block (no bundler imports).',
      '2. For multi-row tables, ALWAYS match rows by `uniqueKey` via `autodom.findRowByKey(...)` instead of hardcoding `tr:nth-child(...)`, because tables may re-sort after reload.',
      '3. Wrap each record in `try { ... } catch (err) { await autodom.markFailed(key, err.message); }` so one invalid row does not abort the entire batch.',
      submitGuard
        ? '4. Use `await autodom.submitOrPause(submitSelector)` for final Submit/Save buttons so the browser can pause for human confirmation when Submit Guard is enabled.'
        : '4. Use `await autodom.submitOrPause(submitSelector)` (or `autodom.click(submitSelector)`) for Submit/Save buttons.',
      '5. If a record belongs to a later page and is not visible on the current page, click the next-page pagination control (if present) after completing visible rows on the current page.',
      '',
      '### Distilled Page Blueprint (JSON)',
      '```json',
      blueprintJson,
      '```'
    );

    if (userData && userData.trim()) {
      lines.push(
        '',
        '### My Data / Records to Enter',
        '```',
        userData.trim(),
        '```'
      );
    } else {
      lines.push(
        '',
        '### My Data / Records to Enter',
        '<!-- Paste your CSV, Excel rows, or list of records below -->'
      );
    }

    return {
      blueprint,
      blueprintJson,
      fullPrompt: lines.join('\n'),
    };
  }

  return {
    buildCompactBlueprint,
    buildAiPrompt,
  };
});
