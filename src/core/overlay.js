(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomOverlay = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const HOST_ID = '__autodom-host';

  function ensureHost(doc = document) {
    let host = doc.getElementById(HOST_ID);
    if (!host) {
      host = doc.createElement('div');
      host.id = HOST_ID;
      host.setAttribute('data-autodom-ui', 'true');
      host.style.cssText =
        'position:fixed;inset:0;pointer-events:none;z-index:2147483647;margin:0;padding:0;border:0;';
      (doc.documentElement || doc.body).appendChild(host);
    }
    let shadow = host.shadowRoot;
    if (!shadow) {
      shadow = host.attachShadow({ mode: 'open' });
      const style = doc.createElement('style');
      style.textContent = `
        * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
        .layer { position: fixed; inset: 0; pointer-events: none; }
        .box {
          position: fixed;
          border-radius: 5px;
          transition: opacity 0.15s ease;
          pointer-events: none;
        }
        .xray-box {
          border: 1.5px dashed #4f46e5;
          background: rgba(79, 70, 229, 0.06);
          pointer-events: auto;
          cursor: pointer;
        }
        .xray-box:hover {
          background: rgba(79, 70, 229, 0.14);
          border-style: solid;
        }
        .xray-table {
          border: 1.5px solid #7c3aed;
          background: rgba(124, 58, 237, 0.04);
        }
        .badge {
          position: absolute;
          top: -20px;
          left: -1px;
          padding: 2px 6px;
          border-radius: 4px;
          font-size: 10.5px;
          font-weight: 600;
          color: #fff;
          white-space: nowrap;
          box-shadow: 0 2px 6px rgba(15, 23, 42, 0.22);
          pointer-events: none;
        }
        .xray-badge { background: #4f46e5; }
        .table-badge { background: #7c3aed; }
        .dry-set { border: 2px solid #16a34a; background: rgba(22, 163, 74, 0.1); }
        .dry-set .badge { background: #15803d; }
        .dry-click { border: 2px solid #0284c7; background: rgba(2, 132, 199, 0.1); }
        .dry-click .badge { background: #0369a1; }
        .dry-submit { border: 2px solid #d97706; background: rgba(217, 119, 6, 0.12); }
        .dry-submit .badge { background: #b45309; }
        .dry-invalid { border: 2px solid #dc2626; background: rgba(220, 38, 38, 0.12); }
        .dry-invalid .badge { background: #dc2626; }
        .dry-row { border: 1.5px solid rgba(22, 163, 74, 0.45); background: rgba(22, 163, 74, 0.05); }

        .hud {
          position: fixed;
          right: 16px;
          bottom: 16px;
          width: 312px;
          max-width: calc(100vw - 24px);
          background: #ffffff;
          color: #14161a;
          border: 1px solid #dfe2e8;
          border-radius: 10px;
          padding: 12px 14px;
          box-shadow: 0 10px 28px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06);
          pointer-events: auto;
          font-size: 12.5px;
        }
        .hud-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 8px;
        }
        .hud-title {
          font-weight: 600;
          font-size: 12px;
          color: #525866;
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }
        .hud-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #4f46e5;
        }
        .status-pill {
          padding: 2px 8px;
          border-radius: 999px;
          font-size: 10.5px;
          font-weight: 700;
        }
        .st-running { background: #eef2ff; color: #4f46e5; border: 1px solid #c7d2fe; }
        .st-waiting { background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; }
        .st-guard { background: #fef3c7; color: #b45309; border: 1px solid #f59e0b; }
        .st-paused { background: #f0f1f4; color: #525866; border: 1px solid #cdd2db; }
        .st-stopped { background: #fee2e2; color: #dc2626; border: 1px solid #fca5a5; }
        .st-done { background: #dcfce7; color: #15803d; border: 1px solid #86efac; }

        .hud-metrics {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          margin-bottom: 6px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }
        .hud-sub {
          font-size: 11.5px;
          color: #525866;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-bottom: 8px;
        }
        .progress-track {
          height: 6px;
          background: #f0f1f4;
          border-radius: 999px;
          overflow: hidden;
          margin-bottom: 10px;
        }
        .progress-fill {
          height: 100%;
          background: #4f46e5;
          transition: width 0.2s ease;
        }
        .hud-actions {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }
        .btn {
          border: 1px solid #cdd2db;
          border-radius: 7px;
          padding: 6px 10px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          flex: 1;
          text-align: center;
        }
        .btn-stop { background: #dc2626; color: #fff; border-color: #dc2626; }
        .btn-stop:hover { background: #b91c1c; }
        .btn-sec { background: #fff; color: #14161a; }
        .btn-sec:hover { background: #f5f6f8; }
        .btn-confirm { background: #fef3c7; color: #b45309; border-color: #f59e0b; flex: 2; }
        .btn-confirm:hover { background: #fde68a; }

        .flash-ring {
          position: fixed;
          border: 3px solid #f43f5e;
          border-radius: 6px;
          background: rgba(244, 63, 94, 0.16);
          box-shadow: 0 0 0 6px rgba(244, 63, 94, 0.2);
          pointer-events: none;
        }
        .autofill-bar {
          position: fixed;
          left: 16px;
          bottom: 16px;
          max-width: calc(100vw - 32px);
          background: #ffffff;
          color: #14161a;
          border: 1px solid #dfe2e8;
          border-radius: 10px;
          padding: 9px 12px;
          box-shadow: 0 10px 26px rgba(15, 23, 42, 0.14);
          pointer-events: auto;
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          font-size: 12.5px;
        }
        .autofill-label { font-weight: 600; color: #14161a; }
        .autofill-user { color: #4f46e5; font-weight: 600; }
        .autofill-select {
          border: 1px solid #cdd2db;
          border-radius: 6px;
          padding: 4px 7px;
          font-size: 12px;
          background: #f8f9fa;
          color: #14161a;
        }
        .btn-fill {
          background: #4f46e5;
          color: #fff;
          border: none;
          border-radius: 6px;
          padding: 5px 11px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }
        .btn-fill:hover { background: #4338ca; }
        .btn-dismiss {
          background: transparent;
          color: #525866;
          border: 1px solid #dfe2e8;
          border-radius: 6px;
          padding: 5px 8px;
          font-size: 12px;
          cursor: pointer;
        }
      `;
      const xrayLayer = doc.createElement('div');
      xrayLayer.className = 'layer';
      xrayLayer.id = 'xray-layer';

      const dryRunLayer = doc.createElement('div');
      dryRunLayer.className = 'layer';
      dryRunLayer.id = 'dryrun-layer';

      const hudLayer = doc.createElement('div');
      hudLayer.id = 'hud-layer';

      const autofillLayer = doc.createElement('div');
      autofillLayer.id = 'autofill-layer';

      shadow.append(style, xrayLayer, dryRunLayer, autofillLayer, hudLayer);
    }
    return shadow;
  }

  function clearLayer(layerId, doc = document) {
    const host = doc.getElementById(HOST_ID);
    if (!host || !host.shadowRoot) return;
    const layer = host.shadowRoot.getElementById(layerId);
    if (layer) layer.innerHTML = '';
    if (layerId === 'xray-layer' && doc.__autodomXrayCleanup) {
      doc.__autodomXrayCleanup();
      doc.__autodomXrayCleanup = null;
    }
    if (layerId === 'dryrun-layer' && doc.__autodomDryCleanup) {
      doc.__autodomDryCleanup();
      doc.__autodomDryCleanup = null;
    }
  }

  function renderXRay(fields, tables = [], doc = document) {
    const shadow = ensureHost(doc);
    const layer = shadow.getElementById('xray-layer');
    if (doc.__autodomXrayCleanup) {
      doc.__autodomXrayCleanup();
      doc.__autodomXrayCleanup = null;
    }

    const paint = () => {
      layer.innerHTML = '';

      for (const t of tables) {
        const tableEl = t.selector ? doc.querySelector(t.selector) : null;
        if (!tableEl) continue;
        const r = tableEl.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const box = doc.createElement('div');
        box.className = 'box xray-table';
        box.style.left = `${r.left}px`;
        box.style.top = `${r.top}px`;
        box.style.width = `${r.width}px`;
        box.style.height = `${r.height}px`;
        const badge = doc.createElement('div');
        badge.className = 'badge table-badge';
        badge.textContent = `Table #${t.tableIndex + 1} (${t.rowCount} rows${t.rowKeyColumn ? ` · Key: ${t.rowKeyColumn.header}` : ''})`;
        box.appendChild(badge);
        layer.appendChild(box);
      }

      for (const f of fields || []) {
        const el = f.selector ? doc.querySelector(f.selector) : null;
        const r = el ? el.getBoundingClientRect() : f.rect;
        if (!r || r.width <= 0 || r.height <= 0) continue;
        const box = doc.createElement('div');
        box.className = 'box xray-box';
        box.style.left = `${r.left ?? r.x}px`;
        box.style.top = `${r.top ?? r.y}px`;
        box.style.width = `${r.width}px`;
        box.style.height = `${r.height}px`;
        box.title = `${f.label}\nSelector: ${f.selector}`;
        box.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (typeof globalThis.__autodomHudCallback === 'function') {
            globalThis.__autodomHudCallback('xraySelect', { index: f.index, selector: f.selector, label: f.label });
          }
        });

        const badge = doc.createElement('div');
        badge.className = 'badge xray-badge';
        badge.textContent = `#${f.index} ${String(f.label || f.type).slice(0, 22)}`;
        box.appendChild(badge);
        layer.appendChild(box);
      }
    };

    paint();
    const win = doc.defaultView;
    if (win) {
      let rafId = null;
      const onMove = () => {
        if (rafId) return;
        rafId = win.requestAnimationFrame(() => {
          rafId = null;
          paint();
        });
      };
      win.addEventListener('scroll', onMove, true);
      win.addEventListener('resize', onMove);
      doc.__autodomXrayCleanup = () => {
        win.removeEventListener('scroll', onMove, true);
        win.removeEventListener('resize', onMove);
        if (rafId) win.cancelAnimationFrame(rafId);
      };
    }
  }

  function renderDryRun(actions, doc = document) {
    const shadow = ensureHost(doc);
    const layer = shadow.getElementById('dryrun-layer');
    if (doc.__autodomDryCleanup) {
      doc.__autodomDryCleanup();
      doc.__autodomDryCleanup = null;
    }

    const win = doc.defaultView;
    const baseScrollX = win ? win.scrollX : 0;
    const baseScrollY = win ? win.scrollY : 0;

    const paint = () => {
      layer.innerHTML = '';
      const dx = win ? win.scrollX - baseScrollX : 0;
      const dy = win ? win.scrollY - baseScrollY : 0;

      const seenRows = new Set();
      for (const act of actions || []) {
        if (act.rowRect && act.rowRect.width > 0) {
          const key = `${act.rowRect.x}:${act.rowRect.y}:${act.rowRect.width}`;
          if (!seenRows.has(key)) {
            seenRows.add(key);
            const rowBox = doc.createElement('div');
            rowBox.className = 'box dry-row';
            rowBox.style.left = `${act.rowRect.x - dx}px`;
            rowBox.style.top = `${act.rowRect.y - dy}px`;
            rowBox.style.width = `${act.rowRect.width}px`;
            rowBox.style.height = `${act.rowRect.height}px`;
            layer.appendChild(rowBox);
          }
        }

        if (!act.rect || act.rect.width <= 0 || act.rect.height <= 0) continue;
        const box = doc.createElement('div');
        let cls = 'dry-set';
        let prefix = 'SET';
        if (!act.valid) {
          cls = 'dry-invalid';
          prefix = 'WARN';
        } else if (act.kind === 'submit') {
          cls = 'dry-submit';
          prefix = 'SUBMIT GUARD';
        } else if (act.kind === 'click') {
          cls = 'dry-click';
          prefix = 'CLICK';
        }

        box.className = `box ${cls}`;
        box.style.left = `${act.rect.x - dx}px`;
        box.style.top = `${act.rect.y - dy}px`;
        box.style.width = `${act.rect.width}px`;
        box.style.height = `${act.rect.height}px`;

        const badge = doc.createElement('div');
        badge.className = 'badge';
        if (!act.valid && act.warning) {
          badge.textContent = `⚠ ${act.warning.slice(0, 34)}`;
        } else if (act.kind === 'setValue') {
          const v = String(act.plannedValue ?? '');
          badge.textContent = `→ "${v.length > 20 ? v.slice(0, 19) + '…' : v}"`;
        } else {
          badge.textContent = `${prefix}: ${String(act.label || '').slice(0, 22)}`;
        }
        box.appendChild(badge);
        layer.appendChild(box);
      }
    };

    paint();
    if (win) {
      let rafId = null;
      const onMove = () => {
        if (rafId) return;
        rafId = win.requestAnimationFrame(() => {
          rafId = null;
          paint();
        });
      };
      win.addEventListener('scroll', onMove, true);
      win.addEventListener('resize', onMove);
      doc.__autodomDryCleanup = () => {
        win.removeEventListener('scroll', onMove, true);
        win.removeEventListener('resize', onMove);
        if (rafId) win.cancelAnimationFrame(rafId);
      };
    }
  }

  function renderHud(hudState, doc = document) {
    if (!hudState || hudState.hidden) {
      clearLayer('hud-layer', doc);
      return;
    }
    const shadow = ensureHost(doc);
    const layer = shadow.getElementById('hud-layer');
    layer.innerHTML = '';

    const completed = hudState.completedCount || 0;
    const total = hudState.totalCount || 0;
    const failed = hudState.failedCount || 0;
    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

    let statusClass = 'st-running';
    let statusLabel = 'Running';
    switch (hudState.status) {
      case 'waiting_reload':
      case 'resuming':
        statusClass = 'st-waiting';
        statusLabel = 'Waiting for Reload';
        break;
      case 'submit_guard':
        statusClass = 'st-guard';
        statusLabel = 'Submit Guard Pause';
        break;
      case 'paused':
        statusClass = 'st-paused';
        statusLabel = 'Paused';
        break;
      case 'stopped':
        statusClass = 'st-stopped';
        statusLabel = 'Stopped (Esc)';
        break;
      case 'completed':
        statusClass = 'st-done';
        statusLabel = 'Completed';
        break;
      case 'dry_run':
        statusClass = 'st-waiting';
        statusLabel = 'Dry-Run Preview';
        break;
      default:
        break;
    }

    const hud = doc.createElement('div');
    hud.className = 'hud';

    const etaText = hudState.etaText ? ` · ${hudState.etaText}` : '';
    const metricText = total > 0 ? `${completed} / ${total} Completed` : `${completed} Completed`;

    hud.innerHTML = `
      <div class="hud-header">
        <span class="hud-title">AutoDOM HUD</span>
        <span class="status-pill ${statusClass}">${statusLabel}</span>
      </div>
      <div class="hud-metrics">
        <span>${metricText}${failed ? ` (${failed} failed)` : ''}</span>
        <span>${total > 0 ? pct + '%' : ''}${etaText}</span>
      </div>
      <div class="progress-track">
        <div class="progress-fill" style="width:${pct}%"></div>
      </div>
      <div class="hud-sub">${escapeHtml(hudState.message || hudState.currentStep || 'Ready')}</div>
      <div class="hud-actions"></div>
    `;

    const actionsEl = hud.querySelector('.hud-actions');
    const emit = (action) => {
      if (typeof globalThis.__autodomHudCallback === 'function') {
        globalThis.__autodomHudCallback(action, {});
      }
    };

    if (hudState.status === 'submit_guard') {
      const confirmBtn = doc.createElement('button');
      confirmBtn.className = 'btn btn-confirm';
      confirmBtn.textContent = 'Confirm & Submit';
      confirmBtn.onclick = () => emit('confirmSubmit');
      actionsEl.appendChild(confirmBtn);
    } else if (hudState.status === 'running') {
      const pauseBtn = doc.createElement('button');
      pauseBtn.className = 'btn btn-sec';
      pauseBtn.textContent = 'Pause';
      pauseBtn.onclick = () => emit('pauseJob');
      actionsEl.appendChild(pauseBtn);
    } else if (hudState.status === 'paused') {
      const resumeBtn = doc.createElement('button');
      resumeBtn.className = 'btn btn-sec';
      resumeBtn.textContent = 'Resume';
      resumeBtn.onclick = () => emit('resumeJob');
      actionsEl.appendChild(resumeBtn);
    } else if (hudState.status === 'dry_run') {
      const clearBtn = doc.createElement('button');
      clearBtn.className = 'btn btn-sec';
      clearBtn.textContent = 'Clear Preview';
      clearBtn.onclick = () => {
        clearLayer('dryrun-layer', doc);
        clearLayer('hud-layer', doc);
        emit('clearDryRun');
      };
      actionsEl.appendChild(clearBtn);
    }

    if (['running', 'waiting_reload', 'resuming', 'paused', 'submit_guard'].includes(hudState.status)) {
      const stopBtn = doc.createElement('button');
      stopBtn.className = 'btn btn-stop';
      stopBtn.textContent = 'STOP (Esc)';
      stopBtn.onclick = () => emit('stopJob');
      actionsEl.appendChild(stopBtn);
    } else if (['completed', 'stopped'].includes(hudState.status)) {
      const dismissBtn = doc.createElement('button');
      dismissBtn.className = 'btn btn-sec';
      dismissBtn.textContent = 'Dismiss';
      dismissBtn.onclick = () => clearLayer('hud-layer', doc);
      actionsEl.appendChild(dismissBtn);
    }

    layer.appendChild(hud);
  }

  function flashElement(selector, doc = document) {
    const el = doc.querySelector(selector);
    if (!el) return false;
    try {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } catch {
      el.scrollIntoView();
    }
    const r = el.getBoundingClientRect();
    const shadow = ensureHost(doc);
    const layer = shadow.getElementById('xray-layer');
    const ring = doc.createElement('div');
    ring.className = 'flash-ring';
    ring.style.left = `${r.left - 3}px`;
    ring.style.top = `${r.top - 3}px`;
    ring.style.width = `${r.width + 6}px`;
    ring.style.height = `${r.height + 6}px`;
    layer.appendChild(ring);
    setTimeout(() => ring.remove(), 1400);
    return true;
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderAutofillPrompt(credentials, doc = document) {
    if (!credentials || !credentials.length) {
      clearLayer('autofill-layer', doc);
      return;
    }
    const shadow = ensureHost(doc);
    const layer = shadow.getElementById('autofill-layer');
    layer.innerHTML = '';

    const bar = doc.createElement('div');
    bar.className = 'autofill-bar';

    const title = doc.createElement('span');
    title.className = 'autofill-label';
    title.textContent = 'Saved Login:';
    bar.appendChild(title);

    let selectedId = credentials[0].id;
    if (credentials.length === 1) {
      const userSpan = doc.createElement('span');
      userSpan.className = 'autofill-user';
      userSpan.textContent = credentials[0].username || credentials[0].label || 'Account';
      bar.appendChild(userSpan);
    } else {
      const sel = doc.createElement('select');
      sel.className = 'autofill-select';
      for (const c of credentials) {
        const opt = doc.createElement('option');
        opt.value = c.id;
        opt.textContent = c.username || c.label || c.origin;
        sel.appendChild(opt);
      }
      sel.addEventListener('change', () => {
        selectedId = sel.value;
      });
      bar.appendChild(sel);
    }

    const fillBtn = doc.createElement('button');
    fillBtn.className = 'btn-fill';
    fillBtn.textContent = 'Fill';
    fillBtn.onclick = () => {
      if (typeof globalThis.__autodomHudCallback === 'function') {
        globalThis.__autodomHudCallback('autofillCredential', { id: selectedId });
      }
      clearLayer('autofill-layer', doc);
    };

    const dismissBtn = doc.createElement('button');
    dismissBtn.className = 'btn-dismiss';
    dismissBtn.textContent = '×';
    dismissBtn.onclick = () => clearLayer('autofill-layer', doc);

    bar.append(fillBtn, dismissBtn);
    layer.appendChild(bar);
  }

  return {
    HOST_ID,
    ensureHost,
    clearLayer,
    renderXRay,
    renderDryRun,
    renderHud,
    renderAutofillPrompt,
    flashElement,
  };
});
