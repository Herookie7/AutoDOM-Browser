'use strict';

(function () {
  const api = window.AutoDomBridge;

  const els = {
    tabsList: document.getElementById('tabs-list'),
    btnNewTab: document.getElementById('btn-new-tab'),
    btnBack: document.getElementById('btn-back'),
    btnForward: document.getElementById('btn-forward'),
    btnReload: document.getElementById('btn-reload'),
    btnHome: document.getElementById('btn-home'),
    urlForm: document.getElementById('url-form'),
    urlInput: document.getElementById('url-input'),
    urlOriginBadge: document.getElementById('url-origin-badge'),
    loadingBar: document.getElementById('loading-bar'),
    chromeNavControls: document.querySelector('.nav-controls'),
    chromeToolbarActions: document.querySelector('.toolbar-actions'),
    mobileThumbBar: document.getElementById('mobile-thumb-bar'),
    btnFitMobile: document.getElementById('btn-fit-mobile'),
    btnDesktopMode: document.getElementById('btn-desktop-mode'),
    btnPasswords: document.getElementById('btn-passwords'),
    passwordsDot: document.getElementById('passwords-dot'),
    btnInspect: document.getElementById('btn-inspect'),
    btnKillSwitch: document.getElementById('btn-kill-switch'),
    btnToggleDrawer: document.getElementById('btn-toggle-drawer'),
    drawer: document.getElementById('automation-drawer'),
    resizeHandle: document.getElementById('drawer-resize-handle'),
    sheetDragHandle: document.getElementById('sheet-drag-handle'),
    peekJobStatus: document.getElementById('peek-job-status'),
    peekJobProgress: document.getElementById('peek-job-progress'),
    btnPeekStop: document.getElementById('btn-peek-stop'),
    btnSheetClose: document.getElementById('btn-sheet-close'),
    snapPills: Array.from(document.querySelectorAll('.snap-pill')),

    halfStatInputs: document.getElementById('half-stat-inputs'),
    halfStatTables: document.getElementById('half-stat-tables'),
    halfStatActions: document.getElementById('half-stat-actions'),
    btnHalfInspect: document.getElementById('btn-half-inspect'),
    btnHalfCopyBlueprint: document.getElementById('btn-half-copy-blueprint'),
    halfScriptInput: document.getElementById('half-script-input'),
    halfDataBadge: document.getElementById('half-data-badge'),
    btnHalfDryRun: document.getElementById('btn-half-dry-run'),
    btnHalfRun: document.getElementById('btn-half-run'),

    savePasswordBar: document.getElementById('save-password-bar'),
    savePwUser: document.getElementById('save-pw-user'),
    savePwOrigin: document.getElementById('save-pw-origin'),
    btnSavePwConfirm: document.getElementById('btn-save-pw-confirm'),
    btnSavePwDismiss: document.getElementById('btn-save-pw-dismiss'),

    dtabs: Array.from(document.querySelectorAll('.dtab')),
    panels: {
      inspect: document.getElementById('panel-inspect'),
      script: document.getElementById('panel-script'),
      job: document.getElementById('panel-job'),
      recipes: document.getElementById('panel-recipes'),
      logins: document.getElementById('panel-logins'),
    },

    chkXray: document.getElementById('chk-xray'),
    inspectUrlSub: document.getElementById('inspect-url-sub'),
    statInputs: document.getElementById('stat-inputs'),
    statTables: document.getElementById('stat-tables'),
    statActions: document.getElementById('stat-actions'),
    statFrames: document.getElementById('stat-frames'),
    btnCopyPrompt: document.getElementById('btn-copy-prompt'),
    btnCopyJson: document.getElementById('btn-copy-json'),
    tablesList: document.getElementById('tables-list'),
    fieldsList: document.getElementById('fields-list'),
    fieldsCountBadge: document.getElementById('fields-count-badge'),
    fieldSearch: document.getElementById('field-search'),
    filterChips: Array.from(document.querySelectorAll('.filter-chip')),
    blueprintPreview: document.getElementById('blueprint-json-preview'),

    btnPresetMarks: document.getElementById('btn-preset-marks'),
    btnPresetSpa: document.getElementById('btn-preset-spa'),
    dataInput: document.getElementById('data-input'),
    dataRowsBadge: document.getElementById('data-rows-badge'),
    dataColumnsBar: document.getElementById('data-columns-bar'),
    btnLoadJs: document.getElementById('btn-load-js'),
    scriptFileInput: document.getElementById('script-file-input'),
    selSnippet: document.getElementById('sel-snippet'),
    scriptInput: document.getElementById('script-input'),
    chkSubmitGuard: document.getElementById('chk-submit-guard'),
    chkPersistent: document.getElementById('chk-persistent'),
    selScopeMode: document.getElementById('sel-scope-mode'),
    selErrorMode: document.getElementById('sel-error-mode'),
    btnDryRun: document.getElementById('btn-dry-run'),
    btnRunJob: document.getElementById('btn-run-job'),
    btnClearOverlays: document.getElementById('btn-clear-overlays'),
    dryRunReport: document.getElementById('dry-run-report'),

    jobTabBadge: document.getElementById('job-tab-badge'),
    jobStatusPill: document.getElementById('job-status-pill'),
    jobMeta: document.getElementById('job-meta'),
    jobProgressFill: document.getElementById('job-progress-fill'),
    jobProgressText: document.getElementById('job-progress-text'),
    jobProgressPct: document.getElementById('job-progress-pct'),
    submitGuardBanner: document.getElementById('submit-guard-banner'),
    btnConfirmSubmit: document.getElementById('btn-confirm-submit'),
    btnPauseJob: document.getElementById('btn-pause-job'),
    btnResumeJob: document.getElementById('btn-resume-job'),
    btnStopJob: document.getElementById('btn-stop-job'),
    completedKeysCount: document.getElementById('completed-keys-count'),
    failedKeysCount: document.getElementById('failed-keys-count'),
    completedKeysList: document.getElementById('completed-keys-list'),
    failedKeysList: document.getElementById('failed-keys-list'),
    jobLogsList: document.getElementById('job-logs-list'),

    recipeName: document.getElementById('recipe-name'),
    recipeDesc: document.getElementById('recipe-desc'),
    btnSaveRecipe: document.getElementById('btn-save-recipe'),
    btnImportRecipe: document.getElementById('btn-import-recipe'),
    recipeFileInput: document.getElementById('recipe-file-input'),
    recipesList: document.getElementById('recipes-list'),

    chkOfferSave: document.getElementById('chk-offer-save'),
    chkAutofillSingle: document.getElementById('chk-autofill-single'),
    vaultOrigin: document.getElementById('vault-origin'),
    vaultUsername: document.getElementById('vault-username'),
    vaultPassword: document.getElementById('vault-password'),
    btnVaultSave: document.getElementById('btn-vault-save'),
    vaultCountBadge: document.getElementById('vault-count-badge'),
    vaultList: document.getElementById('vault-list'),

    toastBar: document.getElementById('toast-bar'),
  };

  let shellState = null;
  let toastTimer = null;
  let activeFieldFilter = 'all';
  let currentAllFields = [];
  let currentSheetSnap = 'half';
  let activePanelName = 'inspect';
  let lastViewportIsMobile = null;

  const SNIPPETS = {
    setValue: `await autodom.setValue('#field-selector', 'value');`,
    tableLoop: `await autodom.setTotal(autodom.data.length);
for (const row of autodom.data) {
  if (await autodom.isCompleted(row.id)) continue;
  const tr = autodom.findRowByKey('table', row.id, 0);
  if (!tr) continue;
  await autodom.setValue(tr.querySelector('td:nth-child(2) input'), row.value);
  await autodom.markCompleted(row.id);
}`,
    iframeSet: `await autodom.setValue({ frame: 1, selector: '#iframe-input' }, 'value');`,
    submitGuard: `await autodom.submitOrPause('button[type="submit"]');`,
  };

  function showToast(msg, isWarn = false) {
    els.toastBar.textContent = msg;
    els.toastBar.className = isWarn ? 'toast warn' : 'toast';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      els.toastBar.classList.add('hidden');
    }, 2800);
  }

  function updateHalfTabMode() {
    const showFullTabInHalf = ['job', 'recipes', 'logins'].includes(activePanelName);
    els.drawer.classList.toggle('half-tab-override', showFullTabInHalf);
  }

  function applySheetSnapUi(snap) {
    currentSheetSnap = snap || 'half';
    els.drawer.dataset.snap = currentSheetSnap;
    els.drawer.style.height = '';
    for (const pill of els.snapPills) {
      pill.classList.toggle('active', pill.dataset.snap === currentSheetSnap);
    }
    updateHalfTabMode();
    if (typeof window.__autodomForcePushInsets === 'function') {
      requestAnimationFrame(window.__autodomForcePushInsets);
    }
  }

  function setDrawerSnap(snap, open = true) {
    applySheetSnapUi(snap);
    return api.setDrawerOpen(open, undefined, currentSheetSnap);
  }

  function syncResponsiveToolbar() {
    const isMobile = window.innerWidth < 768;
    if (isMobile && els.mobileThumbBar) {
      if (lastViewportIsMobile !== true) {
        els.mobileThumbBar.append(
          els.btnBack,
          els.btnForward,
          els.btnInspect,
          els.btnKillSwitch,
          els.btnToggleDrawer
        );
      }
      const hideBar = Boolean(shellState?.drawerOpen);
      els.mobileThumbBar.classList.toggle('hidden', hideBar);
      if (lastViewportIsMobile !== true) {
        applySheetSnapUi(currentSheetSnap);
      }
    } else {
      if (lastViewportIsMobile === true) {
        if (els.chromeNavControls) {
          els.chromeNavControls.prepend(els.btnBack, els.btnForward);
        }
        if (els.chromeToolbarActions) {
          els.chromeToolbarActions.append(els.btnInspect, els.btnKillSwitch, els.btnToggleDrawer);
        }
        els.drawer.style.height = '';
      }
      if (els.mobileThumbBar) els.mobileThumbBar.classList.add('hidden');
    }
    lastViewportIsMobile = isMobile;
    if (typeof window.__autodomForcePushInsets === 'function') {
      requestAnimationFrame(window.__autodomForcePushInsets);
    }
  }

  function switchDrawerPanel(panelName) {
    activePanelName = panelName || 'inspect';
    for (const btn of els.dtabs) {
      btn.classList.toggle('active', btn.dataset.panel === activePanelName);
    }
    for (const [name, panel] of Object.entries(els.panels)) {
      panel.classList.toggle('active', name === activePanelName);
    }
    updateHalfTabMode();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function updateDataPreview() {
    const raw = els.dataInput.value.trim();
    if (!raw) {
      els.dataRowsBadge.textContent = '0 rows';
      els.dataColumnsBar.classList.add('hidden');
      els.dataColumnsBar.innerHTML = '';
      return;
    }

    let cols = [];
    let rowCount = 0;

    if (raw.startsWith('[') || raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        const arr = Array.isArray(parsed) ? parsed : [parsed];
        rowCount = arr.length;
        if (arr[0] && typeof arr[0] === 'object') {
          cols = Object.keys(arr[0]);
        }
      } catch {
        // fallback below
      }
    }

    if (cols.length === 0) {
      const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
      rowCount = Math.max(0, lines.length - 1);
      if (lines[0]) {
        const delim = lines[0].includes('\t') ? '\t' : ',';
        cols = lines[0]
          .split(delim)
          .map((c) => c.replace(/^"|"$/g, '').trim())
          .filter(Boolean);
      }
    }

    els.dataRowsBadge.textContent = `${rowCount} rows`;
    if (els.halfDataBadge) els.halfDataBadge.textContent = `${rowCount} rows`;
    if (cols.length > 0) {
      els.dataColumnsBar.classList.remove('hidden');
      els.dataColumnsBar.innerHTML = cols
        .slice(0, 10)
        .map((c) => `<span class="col-chip">${escapeHtml(c)}</span>`)
        .join('') + (cols.length > 10 ? `<span class="col-chip">+${cols.length - 10}</span>` : '');
    } else {
      els.dataColumnsBar.classList.add('hidden');
    }
  }

  function updateOriginBadge(url) {
    try {
      const u = new URL(url);
      if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
        els.urlOriginBadge.textContent = 'LOCAL';
        els.urlOriginBadge.className = 'omnibox-badge';
      } else if (u.protocol === 'https:') {
        els.urlOriginBadge.textContent = 'HTTPS';
        els.urlOriginBadge.className = 'omnibox-badge secure';
      } else {
        els.urlOriginBadge.textContent = u.protocol.replace(':', '').toUpperCase();
        els.urlOriginBadge.className = 'omnibox-badge';
      }
    } catch {
      els.urlOriginBadge.textContent = 'URL';
      els.urlOriginBadge.className = 'omnibox-badge';
    }
  }

  function renderTabs(state) {
    els.tabsList.innerHTML = '';
    for (const t of state.tabs || []) {
      const div = document.createElement('div');
      div.className = `tab-item ${t.id === state.activeTabId ? 'active' : ''}`;
      div.innerHTML = `
        ${t.hasActiveJob ? '<span class="tab-dot" title="Active job"></span>' : ''}
        <span class="tab-title">${escapeHtml(t.title || t.url || 'New Tab')}</span>
        <button class="tab-close" title="Close Tab">×</button>
      `;
      div.addEventListener('click', (e) => {
        if (e.target.classList.contains('tab-close')) {
          e.stopPropagation();
          api.closeTab(t.id);
        } else {
          api.switchTab(t.id);
        }
      });
      els.tabsList.appendChild(div);
    }
  }

  function renderFilteredFields() {
    const query = (els.fieldSearch.value || '').trim().toLowerCase();
    const filtered = currentAllFields.filter((f) => {
      if (activeFieldFilter === 'input' && f.kind !== 'input') return false;
      if (activeFieldFilter === 'action' && f.kind !== 'action') return false;
      if (activeFieldFilter === 'required' && !f.required) return false;
      if (query) {
        const hay = `${f.label} ${f.selector} ${f.type}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    els.fieldsCountBadge.textContent =
      filtered.length === currentAllFields.length
        ? String(currentAllFields.length)
        : `${filtered.length} / ${currentAllFields.length}`;

    els.fieldsList.innerHTML = '';
    if (!currentAllFields.length) {
      els.fieldsList.innerHTML = '<div class="empty-hint">No controls scanned yet.</div>';
      return;
    }
    if (!filtered.length) {
      els.fieldsList.innerHTML = '<div class="empty-hint">No controls match the current filter.</div>';
      return;
    }

    for (const f of filtered.slice(0, 120)) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.dataset.selector = f.selector;
      const metaTags = [
        f.required ? 'required' : '',
        f.maxLength ? `max ${f.maxLength}` : '',
        f.frameIndex > 0 ? `iframe #${f.frameIndex}` : '',
        f.tableContext ? `row ${f.tableContext.rowKey || f.tableContext.rowIndex}` : '',
      ]
        .filter(Boolean)
        .join(' · ');

      const badgeCls = f.isSubmitCandidate ? 'submit' : f.required ? 'req' : '';
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">#${f.index} ${escapeHtml(f.label)}</span>
          <span class="type-tag ${badgeCls}">${escapeHtml(f.type)}</span>
        </div>
        <div class="item-sub">${escapeHtml(f.selector)}</div>
        <div class="item-meta-row">
          <span class="item-meta">${escapeHtml(metaTags || f.kind)}</span>
          <button class="mini-copy-btn" type="button" title="Copy selector">Copy</button>
        </div>
      `;
      card.querySelector('.mini-copy-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyText(f.selector);
        showToast(`Copied ${f.selector}`);
      });
      card.addEventListener('click', () => api.flashField(f.selector, f.frameIndex));
      els.fieldsList.appendChild(card);
    }
  }

  function renderInspection(inspection, xrayVisible) {
    els.chkXray.checked = Boolean(xrayVisible);
    if (!inspection) {
      currentAllFields = [];
      els.inspectUrlSub.textContent = 'Scan the live page to extract inputs and tables';
      els.statInputs.textContent = '0';
      els.statTables.textContent = '0';
      els.statActions.textContent = '0';
      els.statFrames.textContent = '1';
      if (els.halfStatInputs) els.halfStatInputs.textContent = '0';
      if (els.halfStatTables) els.halfStatTables.textContent = '0';
      if (els.halfStatActions) els.halfStatActions.textContent = '0';
      els.tablesList.innerHTML =
        'Click <strong>Inspect</strong> in the toolbar to map form fields, labels, and table columns.';
      els.tablesList.className = 'list-stack empty-state';
      renderFilteredFields();
      els.blueprintPreview.textContent = 'Not inspected yet.';
      return;
    }

    const frames = inspection.frames || [];
    currentAllFields = frames.flatMap((f) =>
      (f.fields || []).map((fld) => ({ ...fld, frameIndex: f.frameIndex || 0 }))
    );
    const allTables = frames.flatMap((f) =>
      (f.tables || []).map((t) => ({ ...t, frameIndex: f.frameIndex || 0 }))
    );

    const inputsCount = currentAllFields.filter((f) => f.kind === 'input').length;
    const actionsCount = currentAllFields.filter((f) => f.kind === 'action').length;

    els.inspectUrlSub.textContent = inspection.title || inspection.url || 'Inspected page';
    els.statInputs.textContent = String(inputsCount);
    els.statTables.textContent = String(allTables.length);
    els.statActions.textContent = String(actionsCount);
    els.statFrames.textContent = String(frames.length || 1);
    if (els.halfStatInputs) els.halfStatInputs.textContent = String(inputsCount);
    if (els.halfStatTables) els.halfStatTables.textContent = String(allTables.length);
    if (els.halfStatActions) els.halfStatActions.textContent = String(actionsCount);

    if (allTables.length === 0) {
      els.tablesList.className = 'list-stack';
      els.tablesList.innerHTML = '<div class="empty-hint">No data tables detected on this page.</div>';
    } else {
      els.tablesList.className = 'list-stack';
      els.tablesList.innerHTML = '';
      for (const t of allTables) {
        const card = document.createElement('div');
        card.className = 'item-card';
        const keyTxt = t.rowKeyColumn ? `Key: ${t.rowKeyColumn.header}` : 'No key column';
        card.innerHTML = `
          <div class="item-top">
            <span class="item-title">Table #${t.tableIndex + 1} · ${t.rowCount} rows</span>
            <span class="type-tag req">${escapeHtml(keyTxt)}</span>
          </div>
          <div class="item-sub">${escapeHtml(t.headers.join(' | '))}</div>
        `;
        card.addEventListener('click', () => api.flashField(t.selector, t.frameIndex));
        els.tablesList.appendChild(card);
      }
    }

    renderFilteredFields();
    els.blueprintPreview.textContent = JSON.stringify(inspection.compactBlueprint, null, 2);
  }

  function renderJob(job) {
    const isRunningNow =
      job && ['running', 'waiting_reload', 'resuming', 'submit_guard', 'paused'].includes(job.status);
    els.btnKillSwitch.classList.toggle('is-active', Boolean(isRunningNow));

    if (!job) {
      els.jobTabBadge.classList.add('hidden');
      els.jobStatusPill.textContent = 'Idle';
      els.jobStatusPill.className = 'pill pill-idle';
      if (els.peekJobStatus) {
        els.peekJobStatus.textContent = 'IDLE';
        els.peekJobStatus.className = 'pill pill-idle';
      }
      if (els.peekJobProgress) els.peekJobProgress.textContent = '0 / 0';
      els.jobMeta.textContent = 'No active workflow on this tab.';
      els.jobProgressFill.style.width = '0%';
      els.jobProgressText.textContent = '0 / 0 completed';
      els.jobProgressPct.textContent = '0%';
      els.submitGuardBanner.classList.add('hidden');
      els.btnConfirmSubmit.classList.add('hidden');
      els.completedKeysCount.textContent = '0';
      els.failedKeysCount.textContent = '0';
      els.completedKeysList.innerHTML = '<span class="empty-hint">None</span>';
      els.failedKeysList.innerHTML = '<span class="empty-hint">None</span>';
      els.jobLogsList.innerHTML = '<span class="empty-hint">No activity yet</span>';
      return;
    }

    let pillCls = 'pill-idle';
    switch (job.status) {
      case 'running': pillCls = 'pill-running'; break;
      case 'waiting_reload':
      case 'resuming': pillCls = 'pill-waiting'; break;
      case 'submit_guard': pillCls = 'pill-guard'; break;
      case 'stopped':
      case 'error': pillCls = 'pill-stopped'; break;
      case 'completed': pillCls = 'pill-done'; break;
      default: break;
    }

    els.jobStatusPill.textContent = job.status.replace('_', ' ').toUpperCase();
    els.jobStatusPill.className = `pill ${pillCls}`;
    els.jobMeta.textContent = `${job.scopeKey} · ${job.currentStep || ''} (Pass #${job.runCount || 1})`;

    const done = (job.completedKeys || []).length;
    const total = job.totalCount || 0;
    const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    els.jobProgressFill.style.width = `${pct}%`;
    els.jobProgressText.textContent = `${done}${total ? ` / ${total}` : ''} completed · ${(job.failedKeys || []).length} failed`;
    els.jobProgressPct.textContent = `${pct}%`;

    els.jobTabBadge.textContent = total > 0 ? `${done}/${total}` : String(done);
    els.jobTabBadge.classList.remove('hidden');

    if (els.peekJobStatus) {
      els.peekJobStatus.textContent = job.status.replace('_', ' ').toUpperCase();
      els.peekJobStatus.className = `pill ${pillCls}`;
    }
    if (els.peekJobProgress) {
      els.peekJobProgress.textContent = total > 0 ? `${done}/${total}` : `${done} done`;
    }

    const atGuard = job.status === 'submit_guard';
    els.submitGuardBanner.classList.toggle('hidden', !atGuard);
    els.btnConfirmSubmit.classList.toggle('hidden', !atGuard);

    els.completedKeysCount.textContent = String(done);
    els.completedKeysList.innerHTML = done
      ? job.completedKeys.map((k) => `<span class="key-chip">${escapeHtml(k)}</span>`).join('')
      : '<span class="empty-hint">None</span>';

    const failed = job.failedKeys || [];
    els.failedKeysCount.textContent = String(failed.length);
    els.failedKeysList.innerHTML = failed.length
      ? failed.map((f) => `<span class="key-chip fail">${escapeHtml(f.key)}: ${escapeHtml(f.reason)}</span>`).join('')
      : '<span class="empty-hint">None</span>';

    const logs = job.logs || [];
    els.jobLogsList.innerHTML = logs.length
      ? logs
          .slice(-60)
          .map((l) => `<div>[${new Date(l.ts).toLocaleTimeString()}] ${escapeHtml(l.message)}</div>`)
          .join('')
      : '<span class="empty-hint">No activity yet</span>';
    els.jobLogsList.scrollTop = els.jobLogsList.scrollHeight;
  }

  function triggerWebFileDownload(filename, content) {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function refreshRecipes() {
    const recipes = await api.listRecipes();
    if (!recipes.length) {
      els.recipesList.className = 'list-stack list-tall empty-state';
      els.recipesList.innerHTML = 'No saved recipes yet. Save your current script and dataset above.';
      return;
    }
    els.recipesList.className = 'list-stack list-tall';
    els.recipesList.innerHTML = '';
    for (const r of recipes) {
      const card = document.createElement('div');
      card.className = 'item-card';
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">${escapeHtml(r.name)}</span>
          <span class="type-tag">${r.persistent ? 'Auto-Resume' : 'Single'}</span>
        </div>
        <div class="item-sub">${escapeHtml(r.description || r.urlPattern)}</div>
        <div class="btn-row" style="margin-top:8px;">
          <button class="btn btn-xs btn-primary load-btn">Load</button>
          <button class="btn btn-xs btn-secondary export-btn">Export .autodom.json</button>
          <button class="btn btn-xs btn-secondary del-btn">Delete</button>
        </div>
      `;
      card.querySelector('.load-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        els.scriptInput.value = r.script;
        if (els.halfScriptInput) els.halfScriptInput.value = r.script;
        els.dataInput.value = r.rawData || '';
        els.chkSubmitGuard.checked = r.submitGuard !== false;
        els.chkPersistent.checked = Boolean(r.persistent);
        els.selScopeMode.value = r.scopeMode || 'origin';
        els.selErrorMode.value = r.errorMode || 'continue';
        updateDataPreview();
        switchDrawerPanel('script');
        showToast(`Loaded "${r.name}"`);
      });
      card.querySelector('.export-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        if (api.exportRecipeFile) {
          const res = await api.exportRecipeFile(r);
          if (!res.canceled) showToast(`Exported ${r.name}.autodom.json`);
        } else {
          const slug = String(r.name || 'workflow').toLowerCase().replace(/[^a-z0-9]+/g, '-');
          triggerWebFileDownload(`${slug}.autodom.json`, JSON.stringify({ format: 'autodom-recipe', version: 1, ...r }, null, 2));
          showToast(`Exported ${slug}.autodom.json`);
        }
      });
      card.querySelector('.del-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.deleteRecipe(r.id);
        refreshRecipes();
      });
      els.recipesList.appendChild(card);
    }
  }

  async function refreshVault() {
    if (!api.listCredentials) return;
    const [creds, settings] = await Promise.all([
      api.listCredentials(null),
      api.getVaultSettings ? api.getVaultSettings() : Promise.resolve({ offerSave: true, autoFillSingle: false }),
    ]);

    els.chkOfferSave.checked = settings.offerSave !== false;
    els.chkAutofillSingle.checked = Boolean(settings.autoFillSingle);
    els.vaultCountBadge.textContent = String((creds || []).length);

    let activeOrigin = '';
    try {
      if (shellState?.activeTab?.url) activeOrigin = new URL(shellState.activeTab.url).origin;
    } catch {
      // ignore
    }
    if (activeOrigin && document.activeElement !== els.vaultOrigin && !els.vaultOrigin.value) {
      els.vaultOrigin.value = activeOrigin;
    }

    if (!creds || !creds.length) {
      els.vaultList.className = 'list-stack list-tall empty-state';
      els.vaultList.innerHTML = 'No saved logins yet. Sign into any portal or add credentials above.';
      return;
    }

    els.vaultList.className = 'list-stack list-tall';
    els.vaultList.innerHTML = '';
    for (const c of creds) {
      const isCurrentSite = activeOrigin && c.origin === activeOrigin;
      const card = document.createElement('div');
      card.className = `item-card ${isCurrentSite ? 'selected' : ''}`;
      card.innerHTML = `
        <div class="item-top">
          <span class="item-title">${escapeHtml(c.username || c.label)}</span>
          <span class="type-tag ${isCurrentSite ? 'req' : ''}">${isCurrentSite ? 'This Site' : escapeHtml(c.label || c.origin)}</span>
        </div>
        <div class="item-sub">${escapeHtml(c.origin)}</div>
        <div class="item-meta-row" style="margin-top:6px;">
          <span class="item-meta pw-mask">••••••••</span>
          <div class="btn-row-tight">
            ${isCurrentSite ? '<button class="btn btn-xs btn-primary fill-btn" type="button">Fill</button>' : ''}
            <button class="btn btn-xs btn-secondary reveal-btn" type="button">Show</button>
            <button class="btn btn-xs btn-secondary copy-pw-btn" type="button">Copy</button>
            <button class="btn btn-xs btn-secondary del-pw-btn" type="button">Delete</button>
          </div>
        </div>
      `;
      let shown = false;
      const maskEl = card.querySelector('.pw-mask');
      const revealBtn = card.querySelector('.reveal-btn');
      revealBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        shown = !shown;
        maskEl.textContent = shown ? c.password : '••••••••';
        revealBtn.textContent = shown ? 'Hide' : 'Show';
      });
      card.querySelector('.copy-pw-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyText(c.password);
        showToast('Password copied');
      });
      card.querySelector('.del-pw-btn').addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.deleteCredential(c.id);
        await refreshVault();
        showToast('Deleted credential');
      });
      const fillBtn = card.querySelector('.fill-btn');
      if (fillBtn) {
        fillBtn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const res = await api.autofillCredential(c.id);
          if (res && res.filled) showToast(`Filled login for ${c.username}`);
          else showToast(res?.reason || 'No password fields found on page', true);
        });
      }
      els.vaultList.appendChild(card);
    }
  }

  function renderState(state) {
    shellState = state;
    renderTabs(state);
    els.drawer.classList.toggle('collapsed', !state.drawerOpen);
    if (state.drawerSnap) {
      applySheetSnapUi(state.drawerSnap);
    }
    if (state.drawerWidth && window.innerWidth >= 768) {
      els.drawer.style.width = `${state.drawerWidth}px`;
      els.drawer.style.height = '';
    }
    syncResponsiveToolbar();

    const tabSummary = (state.tabs || []).find((t) => t.id === state.activeTabId);
    els.loadingBar.classList.toggle('hidden', !tabSummary?.isLoading);

    if (state.activeTab) {
      if (document.activeElement !== els.urlInput) {
        els.urlInput.value = state.activeTab.url || '';
      }
      updateOriginBadge(state.activeTab.url);
      els.btnBack.disabled = !tabSummary?.canGoBack;
      els.btnForward.disabled = !tabSummary?.canGoForward;
      const isDesktop = Boolean(state.activeTab.desktopMode);
      els.btnDesktopMode.classList.toggle('is-active', isDesktop);
      if (els.btnFitMobile) {
        els.btnFitMobile.classList.toggle('is-active', !isDesktop);
      }
      els.passwordsDot.classList.toggle(
        'hidden',
        !(state.activeTab.siteCredentialsCount > 0 || state.pendingSaveCredential)
      );
      renderInspection(state.activeTab.lastInspection, state.activeTab.xrayVisible);
    }

    if (state.pendingSaveCredential) {
      els.savePasswordBar.classList.remove('hidden');
      els.savePwUser.textContent = state.pendingSaveCredential.username || '(account)';
      els.savePwOrigin.textContent = state.pendingSaveCredential.origin || '';
    } else {
      els.savePasswordBar.classList.add('hidden');
    }

    renderJob(state.activeJob);
    refreshVault();
  }

  // Draggable Drawer Resize
  if (els.resizeHandle) {
    let dragging = false;
    let raf = null;
    els.resizeHandle.addEventListener('mousedown', (e) => {
      e.preventDefault();
      dragging = true;
      document.body.style.cursor = 'col-resize';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const newWidth = Math.max(340, Math.min(680, window.innerWidth - e.clientX));
      els.drawer.style.width = `${newWidth}px`;
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = null;
          api.setDrawerOpen(true, newWidth);
        });
      }
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      document.body.style.cursor = '';
    });
  }

  // Draggable Mobile Bottom Sheet (3 snap heights: peek 12%, half 45%, full 88%)
  if (els.sheetDragHandle) {
    let sheetDragging = false;
    let startY = 0;
    let startHeight = 0;
    let dragRaf = null;

    const getClientY = (e) => (e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY);

    const startSheetDrag = (e) => {
      if (window.innerWidth >= 768) return;
      sheetDragging = true;
      startY = getClientY(e);
      startHeight = els.drawer.getBoundingClientRect().height;
      els.drawer.classList.add('dragging');
    };

    const moveSheetDrag = (e) => {
      if (!sheetDragging) return;
      const vh = window.innerHeight || 800;
      const dy = startY - getClientY(e);
      const nextH = Math.max(64, Math.min(Math.round(vh * 0.92), Math.round(startHeight + dy)));
      els.drawer.style.height = `${nextH}px`;
      if (!dragRaf && typeof window.__autodomForcePushInsets === 'function') {
        dragRaf = requestAnimationFrame(() => {
          dragRaf = null;
          window.__autodomForcePushInsets();
        });
      }
    };

    const endSheetDrag = () => {
      if (!sheetDragging) return;
      sheetDragging = false;
      els.drawer.classList.remove('dragging');
      const vh = window.innerHeight || 800;
      const currentH = els.drawer.getBoundingClientRect().height;
      els.drawer.style.height = '';

      if (currentH < vh * 0.07) {
        setDrawerSnap(currentSheetSnap, false);
        return;
      }

      const targets = [
        { snap: 'peek', px: vh * 0.12 },
        { snap: 'half', px: vh * 0.45 },
        { snap: 'full', px: vh * 0.88 },
      ];
      let best = targets[1];
      let bestDist = Infinity;
      for (const t of targets) {
        const d = Math.abs(currentH - t.px);
        if (d < bestDist) {
          bestDist = d;
          best = t;
        }
      }
      setDrawerSnap(best.snap, true);
    };

    els.sheetDragHandle.addEventListener('touchstart', startSheetDrag, { passive: true });
    els.sheetDragHandle.addEventListener('mousedown', startSheetDrag);
    window.addEventListener('touchmove', moveSheetDrag, { passive: true });
    window.addEventListener('mousemove', moveSheetDrag);
    window.addEventListener('touchend', endSheetDrag);
    window.addEventListener('mouseup', endSheetDrag);
  }

  for (const pill of els.snapPills) {
    pill.addEventListener('click', () => {
      setDrawerSnap(pill.dataset.snap || 'half', true);
    });
  }
  if (els.btnPeekStop) {
    els.btnPeekStop.addEventListener('click', () => api.stopAll());
  }
  if (els.btnSheetClose) {
    els.btnSheetClose.addEventListener('click', () => setDrawerSnap(currentSheetSnap, false));
  }

  window.addEventListener('resize', syncResponsiveToolbar);

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      els.urlInput.focus();
      els.urlInput.select();
    } else if (mod && e.key.toLowerCase() === 't') {
      e.preventDefault();
      api.newTab();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'i') {
      e.preventDefault();
      els.btnInspect.click();
    }
  });

  function extractUserScriptMeta(code) {
    const match = String(code || '').match(/\/\/\s*==UserScript==([\s\S]*?)\/\/\s*==\/UserScript==/);
    if (!match) return null;
    const meta = { name: '', description: '', match: '' };
    for (const line of match[1].split(/\r?\n/)) {
      const m = line.match(/^\s*\/\/\s*@(\S+)\s+(.+?)\s*$/);
      if (!m) continue;
      if (m[1] === 'name' && !meta.name) meta.name = m[2];
      else if (m[1] === 'description' && !meta.description) meta.description = m[2];
      else if (m[1] === 'match' && !meta.match) meta.match = m[2];
    }
    return meta;
  }

  els.btnLoadJs.addEventListener('click', () => els.scriptFileInput.click());
  els.scriptFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const content = await file.text();
      els.scriptInput.value = content;
      if (els.halfScriptInput) els.halfScriptInput.value = content;
      const meta = extractUserScriptMeta(content);
      if (meta) {
        if (!els.recipeName.value.trim() && meta.name) els.recipeName.value = meta.name;
        if (!els.recipeDesc.value.trim() && meta.description) els.recipeDesc.value = meta.description;
      }
      showToast(`Loaded ${file.name}`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.scriptFileInput.value = '';
    }
  });

  // Tab indentation in Script Editor
  els.scriptInput.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const start = els.scriptInput.selectionStart;
      const end = els.scriptInput.selectionEnd;
      els.scriptInput.setRangeText('  ', start, end, 'end');
    }
  });

  els.selSnippet.addEventListener('change', () => {
    const key = els.selSnippet.value;
    if (!key || !SNIPPETS[key]) return;
    const snippet = SNIPPETS[key];
    const start = els.scriptInput.selectionStart ?? els.scriptInput.value.length;
    const prefix = els.scriptInput.value && !els.scriptInput.value.endsWith('\n') ? '\n' : '';
    els.scriptInput.setRangeText(prefix + snippet + '\n', start, start, 'end');
    els.selSnippet.value = '';
    els.scriptInput.focus();
  });

  // Navigation & Top Bar Events
  els.btnNewTab.addEventListener('click', () => {
    switchDrawerPanel('inspect');
    api.newTab();
  });
  els.btnBack.addEventListener('click', () => api.goBack());
  els.btnForward.addEventListener('click', () => api.goForward());
  els.btnReload.addEventListener('click', () => api.reload());
  els.btnHome.addEventListener('click', () => api.navigate('autodom://home'));
  els.urlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    api.navigate(els.urlInput.value);
    els.urlInput.blur();
  });

  els.btnInspect.addEventListener('click', async () => {
    await api.inspectPage({ showXRay: true });
    if (!shellState?.drawerOpen) {
      if (window.innerWidth < 768) {
        await setDrawerSnap('half', true);
      } else {
        await api.setDrawerOpen(true);
      }
    }
    switchDrawerPanel('inspect');
    showToast('Page schema extracted');
  });

  els.chkXray.addEventListener('change', () => {
    api.toggleXRay(els.chkXray.checked);
  });

  els.fieldSearch.addEventListener('input', renderFilteredFields);
  for (const chip of els.filterChips) {
    chip.addEventListener('click', () => {
      activeFieldFilter = chip.dataset.filter || 'all';
      for (const c of els.filterChips) c.classList.toggle('active', c === chip);
      renderFilteredFields();
    });
  }

  els.btnKillSwitch.addEventListener('click', () => api.stopAll());
  els.btnToggleDrawer.addEventListener('click', () => {
    const nextOpen = !shellState?.drawerOpen;
    if (window.innerWidth < 768 && nextOpen) {
      setDrawerSnap(currentSheetSnap || 'half', true);
    } else {
      api.setDrawerOpen(nextOpen, undefined, currentSheetSnap);
    }
  });

  const applyViewportChoice = async (wantDesktop) => {
    if (api.setDesktopMode) {
      const isDesktop = await api.setDesktopMode(wantDesktop);
      showToast(isDesktop ? 'Desktop Viewport mode enabled' : 'Fit Mobile mode enabled');
    } else if (api.toggleDesktopMode) {
      const isDesktop = await api.toggleDesktopMode();
      showToast(isDesktop ? 'Desktop Viewport mode enabled' : 'Fit Mobile mode enabled');
    }
  };

  if (els.btnFitMobile) {
    els.btnFitMobile.addEventListener('click', () => applyViewportChoice(false));
  }
  els.btnDesktopMode.addEventListener('click', () => applyViewportChoice(true));

  els.btnPasswords.addEventListener('click', async () => {
    if (!shellState?.drawerOpen) {
      if (window.innerWidth < 768) {
        await setDrawerSnap('half', true);
      } else {
        await api.setDrawerOpen(true);
      }
    }
    switchDrawerPanel('logins');
    try {
      if (shellState?.activeTab?.url) {
        els.vaultOrigin.value = new URL(shellState.activeTab.url).origin;
      }
    } catch {
      // ignore
    }
    await refreshVault();
  });

  els.btnSavePwConfirm.addEventListener('click', async () => {
    const saved = await api.savePendingCredential();
    if (saved) {
      await refreshVault();
      showToast(`Saved login for ${saved.username || saved.origin}`);
    }
  });

  els.btnSavePwDismiss.addEventListener('click', () => api.dismissPendingCredential());

  els.chkOfferSave.addEventListener('change', () => {
    api.updateVaultSettings({ offerSave: els.chkOfferSave.checked });
  });

  els.chkAutofillSingle.addEventListener('change', () => {
    api.updateVaultSettings({ autoFillSingle: els.chkAutofillSingle.checked });
  });

  els.btnVaultSave.addEventListener('click', async () => {
    try {
      const origin = els.vaultOrigin.value.trim() || shellState?.activeTab?.url || '';
      const saved = await api.saveCredential({
        origin,
        username: els.vaultUsername.value.trim(),
        password: els.vaultPassword.value,
      });
      els.vaultUsername.value = '';
      els.vaultPassword.value = '';
      await refreshVault();
      showToast(`Saved credential for ${saved.origin}`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  for (const btn of els.dtabs) {
    btn.addEventListener('click', () => switchDrawerPanel(btn.dataset.panel));
  }

  // Prompt Bridge Actions
  els.btnCopyPrompt.addEventListener('click', async () => {
    const res = await api.buildPrompt({
      userData: els.dataInput.value,
      submitGuard: els.chkSubmitGuard.checked,
      persistentMode: els.chkPersistent.checked,
    });
    await api.copyText(res.fullPrompt);
    const kb = (res.fullPrompt.length / 1024).toFixed(1);
    showToast(`Copied AI prompt (${kb} KB)`);
  });

  els.btnCopyJson.addEventListener('click', async () => {
    const res = await api.buildPrompt({ userData: '' });
    await api.copyText(res.blueprintJson);
    showToast('Copied Blueprint JSON');
  });

  // Script & Dry-Run Actions
  els.dataInput.addEventListener('input', updateDataPreview);
  els.scriptInput.addEventListener('input', () => {
    if (els.halfScriptInput && els.halfScriptInput.value !== els.scriptInput.value) {
      els.halfScriptInput.value = els.scriptInput.value;
    }
  });
  if (els.halfScriptInput) {
    els.halfScriptInput.addEventListener('input', () => {
      if (els.scriptInput.value !== els.halfScriptInput.value) {
        els.scriptInput.value = els.halfScriptInput.value;
      }
    });
  }

  if (els.btnHalfInspect) {
    els.btnHalfInspect.addEventListener('click', () => els.btnInspect.click());
  }
  if (els.btnHalfCopyBlueprint) {
    els.btnHalfCopyBlueprint.addEventListener('click', () => els.btnCopyPrompt.click());
  }
  if (els.btnHalfDryRun) {
    els.btnHalfDryRun.addEventListener('click', () => els.btnDryRun.click());
  }
  if (els.btnHalfRun) {
    els.btnHalfRun.addEventListener('click', async () => {
      els.btnRunJob.click();
      if (window.innerWidth < 768 && els.scriptInput.value.trim()) {
        await setDrawerSnap('peek', true);
      }
    });
  }

  async function loadPreset(kind) {
    const preset = await api.getDemoPreset(kind);
    els.scriptInput.value = preset.script;
    if (els.halfScriptInput) els.halfScriptInput.value = preset.script;
    els.dataInput.value = preset.rawData;
    els.chkSubmitGuard.checked = preset.submitGuard;
    els.selScopeMode.value = preset.scopeMode;
    els.chkPersistent.checked = true;
    updateDataPreview();
    await api.navigate(preset.url);
    showToast(`Loaded ${preset.name}`);
  }

  els.btnPresetMarks.addEventListener('click', () => loadPreset('marks'));
  els.btnPresetSpa.addEventListener('click', () => loadPreset('spa'));
  els.btnClearOverlays.addEventListener('click', () => api.clearOverlays());

  els.btnDryRun.addEventListener('click', async () => {
    const script = els.scriptInput.value.trim();
    if (!script) {
      showToast('Paste a script first', true);
      return;
    }
    const res = await api.runDryRun({
      script,
      rawData: els.dataInput.value,
      submitGuard: els.chkSubmitGuard.checked,
    });
    const actions = res.actions || [];
    const sets = actions.filter((a) => a.kind === 'setValue' && a.valid).length;
    const submits = actions.filter((a) => a.kind === 'submit').length;
    const issues = actions.filter((a) => !a.valid);

    els.dryRunReport.classList.remove('hidden');
    els.dryRunReport.innerHTML = `
      <div><strong>Dry-Run Preview:</strong> ${sets} field write(s), ${submits} guarded submit(s), ${issues.length} warning(s)</div>
      ${
        res.error
          ? `<div style="color:#dc2626;margin-top:4px;">Error: ${escapeHtml(res.error)}</div>`
          : ''
      }
      ${issues
        .map((i) => `<div style="color:#dc2626;margin-top:3px;">${escapeHtml(i.label || i.selector)}: ${escapeHtml(i.warning || 'Invalid')}</div>`)
        .join('')}
    `;
    showToast(`Dry-Run highlighted ${sets} targets`);
  });

  els.btnRunJob.addEventListener('click', async () => {
    const script = els.scriptInput.value.trim();
    if (!script) {
      showToast('Paste a script first', true);
      return;
    }
    await api.startJob({
      script,
      rawData: els.dataInput.value,
      submitGuard: els.chkSubmitGuard.checked,
      persistent: els.chkPersistent.checked,
      scopeMode: els.selScopeMode.value,
      errorMode: els.selErrorMode.value,
    });
    switchDrawerPanel('job');
  });

  // Job Controls
  els.btnConfirmSubmit.addEventListener('click', async () => {
    els.btnConfirmSubmit.disabled = true;
    try {
      await api.confirmSubmitGuard();
    } finally {
      els.btnConfirmSubmit.disabled = false;
    }
  });
  els.btnPauseJob.addEventListener('click', () => api.pauseJob());
  els.btnResumeJob.addEventListener('click', () => api.resumeJob());
  els.btnStopJob.addEventListener('click', () => api.stopAll());

  // Recipes
  els.btnSaveRecipe.addEventListener('click', async () => {
    try {
      const meta = extractUserScriptMeta(els.scriptInput.value);
      const saved = await api.saveRecipe({
        name:
          els.recipeName.value.trim() ||
          (meta && meta.name) ||
          `Workflow (${new Date().toLocaleDateString()})`,
        description: els.recipeDesc.value.trim() || (meta && meta.description) || '',
        urlPattern: (meta && meta.match) || shellState?.activeTab?.url || '*',
        scopeMode: els.selScopeMode.value,
        submitGuard: els.chkSubmitGuard.checked,
        errorMode: els.selErrorMode.value,
        persistent: els.chkPersistent.checked,
        script: els.scriptInput.value,
        rawData: els.dataInput.value,
      });
      els.recipeName.value = '';
      els.recipeDesc.value = '';
      await refreshRecipes();
      showToast(`Saved "${saved.name}"`);
    } catch (err) {
      showToast(err.message, true);
    }
  });

  els.btnImportRecipe.addEventListener('click', async () => {
    if (api.importRecipeFile) {
      try {
        const res = await api.importRecipeFile();
        if (!res.canceled) {
          await refreshRecipes();
          showToast(`Imported "${res.recipe.name}"`);
        }
      } catch (err) {
        showToast(err.message, true);
      }
    } else {
      els.recipeFileInput.click();
    }
  });

  els.recipeFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      await api.saveRecipe(parsed);
      await refreshRecipes();
      showToast(`Imported "${parsed.name}"`);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      els.recipeFileInput.value = '';
    }
  });

  // Events from Host
  api.onEvent((channel, data) => {
    if (channel === 'shell:state-updated') {
      renderState(data);
    } else if (channel === 'autodom:job-updated') {
      renderJob(data);
    } else if (channel === 'autodom:xray-selected') {
      if (window.innerWidth >= 768 || (shellState?.drawerOpen && currentSheetSnap === 'full')) {
        switchDrawerPanel('inspect');
      }
      const cards = els.fieldsList.querySelectorAll('.item-card');
      cards.forEach((c) => {
        const match = c.dataset.selector === data.selector;
        c.classList.toggle('selected', match);
        if (match) c.scrollIntoView({ block: 'nearest' });
      });
    } else if (channel === 'autodom:toast') {
      showToast(data.message, data.type === 'warn');
    }
  });

  api.getState().then((state) => {
    renderState(state);
    refreshRecipes();
    refreshVault();
  });
})();
