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
          touch-action: manipulation;
        }
        .xray-box:hover {
          background: rgba(79, 70, 229, 0.14);
          border-style: solid;
        }
        .xray-row-box {
          border: 1px dashed rgba(124, 58, 237, 0.45);
          background: rgba(124, 58, 237, 0.03);
          pointer-events: auto;
          cursor: pointer;
          touch-action: manipulation;
        }
        .xray-box.is-selected,
        .xray-row-box.is-selected {
          border: 2.5px solid #f59e0b;
          background: rgba(245, 158, 11, 0.18);
          box-shadow: 0 0 0 4px rgba(79, 70, 229, 0.28);
          z-index: 6;
        }
        .xray-table {
          border: 1.5px solid #7c3aed;
          background: rgba(124, 58, 237, 0.04);
        }
        .xray-tap-pill {
          position: fixed;
          left: 12px;
          max-width: min(420px, calc(100vw - 24px));
          background: #18181b;
          color: #ffffff;
          border: 1px solid #3f3f46;
          border-radius: 12px;
          padding: 8px 10px;
          box-shadow: 0 12px 28px rgba(15, 23, 42, 0.34);
          pointer-events: auto;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          z-index: 20;
        }
        .xray-pill-info {
          min-width: 0;
          flex: 1;
        }
        .xray-pill-label {
          font-size: 12px;
          font-weight: 600;
          color: #ffffff;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .xray-pill-selector {
          font-size: 11px;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          color: #a5b4fc;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-top: 2px;
        }
        .xray-pill-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
        .xray-pill-btn {
          min-width: 44px;
          min-height: 44px;
          border-radius: 8px;
          border: 1px solid #52525b;
          background: #27272a;
          color: #ffffff;
          font-size: 12px;
          font-weight: 600;
          padding: 0 10px;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
        }
        .xray-pill-btn.primary {
          background: #4f46e5;
          border-color: #6366f1;
        }
        .xray-pill-btn.warn {
          background: #9f1239;
          border-color: #e11d48;
        }
        .zap-preview-box {
          position: fixed;
          border: 2px dashed #e11d48;
          background: rgba(225, 29, 72, 0.14);
          pointer-events: none;
          border-radius: 5px;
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
          right: calc(16px + var(--autodom-injected-right, 0px));
          bottom: calc(16px + var(--autodom-page-footer-h, 0px) + env(safe-area-inset-bottom, 0px) + var(--autodom-kb-offset, 0px));
          width: 312px;
          max-width: calc(100vw - 24px - var(--autodom-injected-right, 0px));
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
          bottom: calc(16px + var(--autodom-page-footer-h, 0px) + env(safe-area-inset-bottom, 0px) + var(--autodom-kb-offset, 0px));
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
        :host-context(html[data-autodom-dark="dark"]) .hud,
        :host-context(html[data-theme="dark"]) .hud,
        :host-context(html[data-autodom-dark="dark"]) .autofill-bar,
        :host-context(html[data-theme="dark"]) .autofill-bar {
          background: #181a21;
          color: #f1f3f8;
          border-color: #2c3140;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
        }
        :host-context(html[data-autodom-dark="amoled"]) .hud,
        :host-context(html[data-theme="amoled"]) .hud,
        :host-context(html[data-autodom-dark="amoled"]) .autofill-bar,
        :host-context(html[data-theme="amoled"]) .autofill-bar {
          background: #0c0c0f;
          color: #f5f5f7;
          border-color: #24242f;
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.78);
        }
        :host-context(html[data-autodom-dark]) .hud-title,
        :host-context(html[data-autodom-dark]) .hud-sub,
        :host-context(html[data-theme="dark"]) .hud-title,
        :host-context(html[data-theme="dark"]) .hud-sub,
        :host-context(html[data-theme="amoled"]) .hud-title,
        :host-context(html[data-theme="amoled"]) .hud-sub {
          color: #b4bccb;
        }
        :host-context(html[data-autodom-dark]) .progress-track,
        :host-context(html[data-theme="dark"]) .progress-track,
        :host-context(html[data-theme="amoled"]) .progress-track {
          background: #252936;
        }
        :host-context(html[data-autodom-dark]) .btn-sec,
        :host-context(html[data-theme="dark"]) .btn-sec,
        :host-context(html[data-theme="amoled"]) .btn-sec {
          background: #222633;
          color: #f1f3f8;
          border-color: #3c4256;
        }
        :host-context(html[data-autodom-dark]) .autofill-label,
        :host-context(html[data-theme="dark"]) .autofill-label,
        :host-context(html[data-theme="amoled"]) .autofill-label {
          color: #f5f5f7;
        }
        :host-context(html[data-autodom-dark]) .autofill-user,
        :host-context(html[data-theme="dark"]) .autofill-user,
        :host-context(html[data-theme="amoled"]) .autofill-user {
          color: #818cf8;
        }
        :host-context(html[data-autodom-dark]) .autofill-select,
        :host-context(html[data-theme="dark"]) .autofill-select,
        :host-context(html[data-theme="amoled"]) .autofill-select {
          background: #1b1e28;
          color: #f1f3f8;
          border-color: #3c4256;
        }
        :host-context(html[data-autodom-dark]) .btn-dismiss,
        :host-context(html[data-theme="dark"]) .btn-dismiss,
        :host-context(html[data-theme="amoled"]) .btn-dismiss {
          color: #b4bccb;
          border-color: #3c4256;
        }
        @media (max-width: 767px), (pointer: coarse) {
          .hud {
            left: 12px;
            right: 12px;
            width: auto;
            max-width: calc(100vw - 24px);
            bottom: calc(12px + var(--autodom-page-footer-h, 0px) + env(safe-area-inset-bottom, 0px) + var(--autodom-kb-offset, 0px));
            padding: 10px 12px;
          }
          .hud .btn {
            min-width: 44px;
            min-height: 44px;
            padding: 9px 12px;
            font-size: 12.5px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
          }
          .autofill-bar {
            left: 12px;
            right: 12px;
            max-width: calc(100vw - 24px);
            bottom: calc(12px + var(--autodom-page-footer-h, 0px) + env(safe-area-inset-bottom, 0px) + var(--autodom-kb-offset, 0px));
          }
          .btn-fill, .btn-dismiss, .autofill-select {
            min-width: 44px;
            min-height: 44px;
            padding: 8px 12px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
          }
          .xray-tap-pill {
            right: 12px;
          }
        }
        .immersive-pill {
          position: fixed;
          right: calc(12px + var(--autodom-injected-right, 0px));
          bottom: calc(14px + var(--autodom-page-footer-h, 0px) + var(--autodom-hud-h, 0px) + env(safe-area-inset-bottom, 0px) + var(--autodom-kb-offset, 0px));
          width: 40px;
          height: 40px;
          max-width: 44px;
          max-height: 44px;
          border-radius: 999px;
          border: 1px solid rgba(255, 255, 255, 0.24);
          background: rgba(24, 24, 27, 0.86);
          color: #ffffff;
          backdrop-filter: blur(8px);
          box-shadow: 0 4px 16px rgba(15, 23, 42, 0.28);
          pointer-events: auto;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          font-size: 15px;
          font-weight: 700;
          padding: 0;
          z-index: 25;
        }
        .immersive-pill:hover { background: #18181b; }
        .chrome-reveal-strip {
          position: fixed;
          top: env(safe-area-inset-top, 0px);
          left: 34%;
          right: 34%;
          height: 14px;
          pointer-events: auto;
          cursor: pointer;
          display: flex;
          align-items: flex-start;
          justify-content: center;
          padding-top: 3px;
        }
        .chrome-reveal-bar {
          width: 44px;
          height: 4px;
          border-radius: 999px;
          background: rgba(79, 70, 229, 0.52);
        }
      `;
      const xrayLayer = doc.createElement('div');
      xrayLayer.className = 'layer';
      xrayLayer.id = 'xray-layer';

      const xrayPillLayer = doc.createElement('div');
      xrayPillLayer.className = 'layer';
      xrayPillLayer.id = 'xray-pill-layer';

      const dryRunLayer = doc.createElement('div');
      dryRunLayer.className = 'layer';
      dryRunLayer.id = 'dryrun-layer';

      const hudLayer = doc.createElement('div');
      hudLayer.id = 'hud-layer';

      const autofillLayer = doc.createElement('div');
      autofillLayer.id = 'autofill-layer';

      const immersiveLayer = doc.createElement('div');
      immersiveLayer.id = 'immersive-layer';

      shadow.append(style, xrayLayer, dryRunLayer, autofillLayer, hudLayer, xrayPillLayer, immersiveLayer);

      const win = doc.defaultView;
      if (win && win.visualViewport && !win.__autodomKbBound) {
        win.__autodomKbBound = true;
        const syncKbOffset = () => {
          const kb = Math.max(
            0,
            Math.round(win.innerHeight - win.visualViewport.height - win.visualViewport.offsetTop)
          );
          const h = doc.getElementById(HOST_ID);
          if (h) h.style.setProperty('--autodom-kb-offset', `${kb}px`);
        };
        syncKbOffset();
        win.visualViewport.addEventListener('resize', syncKbOffset);
        win.visualViewport.addEventListener('scroll', syncKbOffset);
      }
    }
    return shadow;
  }

  function isInteractiveInjectedPanel(el) {
    if (!el || typeof el.querySelector !== 'function') return false;
    if (el.id === HOST_ID || (el.dataset && el.dataset.autodomUi === 'true')) return false;
    if (typeof el.closest === 'function' && el.closest('#' + HOST_ID + ', [data-autodom-ui="true"]')) return false;
    return Boolean(
      el.querySelector('button, input, select, textarea, [role="button"], [role="dialog"]') ||
        /^(button|form|dialog|aside)$/i.test(el.tagName || '')
    );
  }

  function detectInjectedUiRegions(doc = document) {
    const win = doc && doc.defaultView;
    const vw = (win && win.innerWidth) || (doc && doc.documentElement && doc.documentElement.clientWidth) || 0;
    const vh = (win && win.innerHeight) || (doc && doc.documentElement && doc.documentElement.clientHeight) || 0;
    if (!win || !doc.body || vw <= 0 || vh <= 0 || typeof win.getComputedStyle !== 'function') {
      return {
        headerH: 0,
        footerH: 0,
        injectedBottomH: 0,
        injectedTopH: 0,
        injectedRightW: 0,
        hasInteractiveBottomUi: false,
        hasInteractiveTopUi: false,
      };
    }
    let headerH = 0;
    let footerH = 0;
    let injectedBottomH = 0;
    let injectedTopH = 0;
    let injectedRightW = 0;

    const nodes = doc.body.querySelectorAll('header, footer, nav, div, section, aside, form, dialog, span');
    const maxScan = Math.min(nodes.length, 320);
    for (let i = 0; i < maxScan; i++) {
      const el = nodes[i];
      if (el.closest('#' + HOST_ID + ', [data-autodom-ui="true"]')) continue;
      const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      if (!r || r.height <= 0 || r.width <= 0) continue;

      // Full/wide page bars
      if (r.width >= vw * 0.35) {
        if (cs.position === 'fixed' && r.top <= 24 && r.height <= 140) {
          headerH = Math.max(headerH, Math.ceil(r.bottom));
        }
        if (r.bottom >= vh - 24 && r.height <= 130 && r.top > vh * 0.5) {
          footerH = Math.max(footerH, Math.ceil(vh - r.top));
        }
      }

      // Interactive injected JS panels/toolbars/floating widgets (even narrow or multi-row panels up to 300px tall)
      if (isInteractiveInjectedPanel(el) && r.width >= 60 && r.height >= 28 && r.height <= Math.min(340, vh * 0.55)) {
        if (r.bottom >= vh - 120 && r.top > vh * 0.4) {
          const clearance = Math.ceil(vh - r.top);
          if (r.width >= vw * 0.45) {
            injectedBottomH = Math.max(injectedBottomH, clearance);
          } else if (r.right >= vw - 24) {
            // Bottom-right floating widget: either clear vertically if <= 140px or shift AutoDOM left
            if (clearance <= 140) {
              injectedBottomH = Math.max(injectedBottomH, clearance);
            } else {
              injectedRightW = Math.max(injectedRightW, Math.min(220, Math.ceil(vw - r.left + 8)));
            }
          }
        }
        if (r.top <= 48 && r.bottom <= vh * 0.45 && r.height <= 180) {
          injectedTopH = Math.max(injectedTopH, Math.ceil(r.bottom));
        }
      }
    }

    const effectiveFooter = Math.max(footerH, injectedBottomH);
    const effectiveHeader = Math.max(headerH, injectedTopH);
    return {
      headerH: effectiveHeader,
      footerH: effectiveFooter,
      injectedBottomH,
      injectedTopH,
      injectedRightW,
      hasInteractiveBottomUi: injectedBottomH > 0 || injectedRightW > 0,
      hasInteractiveTopUi: injectedTopH > 0,
    };
  }

  function measurePageFixedOffsets(doc) {
    const res = detectInjectedUiRegions(doc);
    return { headerH: res.headerH, footerH: res.footerH, injectedRightW: res.injectedRightW };
  }

  function syncFixedInsets(doc = document) {
    const host = doc && doc.getElementById(HOST_ID);
    if (!host) return { headerH: 0, footerH: 0, hudH: 0, injectedRightW: 0, hasInteractiveBottomUi: false };
    const region = detectInjectedUiRegions(doc);
    let hudH = 0;
    const hudEl = host.shadowRoot && host.shadowRoot.querySelector('#hud-layer .hud');
    if (hudEl && typeof hudEl.getBoundingClientRect === 'function') {
      const hr = hudEl.getBoundingClientRect();
      if (hr && hr.height > 0) hudH = Math.ceil(hr.height) + 10;
    }
    host.style.setProperty('--autodom-page-header-h', `${region.headerH}px`);
    host.style.setProperty('--autodom-page-footer-h', `${region.footerH}px`);
    host.style.setProperty('--autodom-injected-right', `${region.injectedRightW}px`);
    host.style.setProperty('--autodom-hud-h', `${hudH}px`);
    return {
      headerH: region.headerH,
      footerH: region.footerH,
      hudH,
      injectedRightW: region.injectedRightW,
      hasInteractiveBottomUi: region.hasInteractiveBottomUi,
      hasInteractiveTopUi: region.hasInteractiveTopUi,
    };
  }

  function clearLayer(layerId, doc = document) {
    const host = doc.getElementById(HOST_ID);
    if (!host || !host.shadowRoot) return;
    const layer = host.shadowRoot.getElementById(layerId);
    if (layer) layer.innerHTML = '';
    if (layerId === 'xray-layer') {
      const pillLayer = host.shadowRoot.getElementById('xray-pill-layer');
      if (pillLayer) pillLayer.innerHTML = '';
      if (doc.__autodomXrayCleanup) {
        doc.__autodomXrayCleanup();
        doc.__autodomXrayCleanup = null;
      }
    }
    if (layerId === 'dryrun-layer' && doc.__autodomDryCleanup) {
      doc.__autodomDryCleanup();
      doc.__autodomDryCleanup = null;
    }
    if (layerId === 'hud-layer') {
      syncFixedInsets(doc);
    }
  }

  function renderXRaySelectionPill(item, rect, doc = document) {
    const shadow = ensureHost(doc);
    const pillLayer = shadow.getElementById('xray-pill-layer');
    if (!pillLayer) return;
    pillLayer.innerHTML = '';
    if (!item) return;

    const win = doc.defaultView;
    const vw = (win && win.innerWidth) || 360;
    const vh = (win && win.innerHeight) || 640;

    const pill = doc.createElement('div');
    pill.id = 'xray-selection-pill';
    pill.className = 'xray-tap-pill';

    const info = doc.createElement('div');
    info.className = 'xray-pill-info';

    const lbl = doc.createElement('div');
    lbl.id = 'xray-pill-label';
    lbl.className = 'xray-pill-label';
    lbl.textContent = item.displayLabel || item.label || 'Element';

    const sel = doc.createElement('div');
    sel.id = 'xray-pill-selector';
    sel.className = 'xray-pill-selector';
    sel.textContent = item.selector || '';

    info.append(lbl, sel);

    const actions = doc.createElement('div');
    actions.className = 'xray-pill-actions';

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'xray-pill-btn primary';
    copyBtn.textContent = 'Copy';
    copyBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (win && win.navigator && win.navigator.clipboard && win.navigator.clipboard.writeText) {
        win.navigator.clipboard.writeText(item.selector || '').catch(() => {});
      }
      if (typeof globalThis.__autodomHudCallback === 'function') {
        globalThis.__autodomHudCallback('copyText', { text: item.selector || '' });
      }
      copyBtn.textContent = 'Copied';
      setTimeout(() => {
        if (copyBtn.isConnected) copyBtn.textContent = 'Copy';
      }, 1200);
    };

    const hideBtn = doc.createElement('button');
    hideBtn.type = 'button';
    hideBtn.className = 'xray-pill-btn warn';
    hideBtn.textContent = 'Hide';
    hideBtn.title = 'Hide this element in session';
    hideBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (item.selector) {
        if (typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('hideElement', { selector: item.selector, label: item.label || '' });
        }
        applyHiddenSelectors([item.selector], doc, true);
      }
      pillLayer.innerHTML = '';
      const xrayLayer = shadow.getElementById('xray-layer');
      if (xrayLayer) {
        xrayLayer.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'));
      }
    };

    const closeBtn = doc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'xray-pill-btn';
    closeBtn.setAttribute('aria-label', 'Dismiss inspector pill');
    closeBtn.textContent = '×';
    closeBtn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      pillLayer.innerHTML = '';
      const xrayLayer = shadow.getElementById('xray-layer');
      if (xrayLayer) {
        xrayLayer.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'));
      }
    };

    actions.append(copyBtn, hideBtn, closeBtn);
    pill.append(info, actions);

    // Position cleanly below or above tapped target without overflowing viewport or colliding with header/footer
    const { headerH, footerH } = syncFixedInsets(doc);
    const rTop = rect ? (rect.top ?? rect.y ?? 80) : 80;
    const rBottom = rect ? (rect.bottom ?? (rTop + (rect.height || 36))) : 116;
    const rLeft = rect ? (rect.left ?? rect.x ?? 12) : 12;
    const pillH = 66;
    const minSafeTop = Math.max(8, headerH + 8);
    const maxSafeBottom = vh - Math.max(12, footerH + 12);
    const preferBelow = rBottom + 10 + pillH <= maxSafeBottom;
    const clampedTop = preferBelow
      ? Math.max(minSafeTop, Math.min(maxSafeBottom - pillH, rBottom + 8))
      : Math.max(minSafeTop, Math.min(maxSafeBottom - pillH, rTop - pillH - 8));

    pill.style.top = `${Math.round(clampedTop)}px`;
    if (vw >= 768) {
      const maxLeft = Math.max(12, vw - 432);
      pill.style.left = `${Math.round(Math.max(12, Math.min(maxLeft, rLeft)))}px`;
      pill.style.right = 'auto';
      pill.style.width = 'min(420px, calc(100vw - 24px))';
    }

    pillLayer.appendChild(pill);
  }

  function renderXRay(fields, tables = [], doc = document) {
    const shadow = ensureHost(doc);
    const layer = shadow.getElementById('xray-layer');
    if (doc.__autodomXrayCleanup) {
      doc.__autodomXrayCleanup();
      doc.__autodomXrayCleanup = null;
    }

    let selectedSelector = null;

    const getBoxRect = (el, fallback) => {
      if (el && typeof el.getBoundingClientRect === 'function') {
        const er = el.getBoundingClientRect();
        if (er && er.width > 0 && er.height > 0) return er;
      }
      return fallback || null;
    };

    const selectOverlayItem = (boxEl, item, rect) => {
      selectedSelector = item.selector || null;
      layer.querySelectorAll('.is-selected').forEach((n) => n.classList.remove('is-selected'));
      if (boxEl) boxEl.classList.add('is-selected');
      renderXRaySelectionPill(item, rect, doc);
      if (typeof globalThis.__autodomHudCallback === 'function') {
        globalThis.__autodomHudCallback('xraySelect', {
          index: item.index,
          selector: item.selector,
          label: item.label,
          kind: item.kind,
        });
      }
    };

    const paint = () => {
      layer.innerHTML = '';

      for (const t of tables) {
        const tableEl = t.selector ? doc.querySelector(t.selector) : null;
        if (!tableEl) continue;
        const r = getBoxRect(tableEl, t.rect);
        if (!r || r.width <= 0 || r.height <= 0) continue;
        const box = doc.createElement('div');
        box.className = 'box xray-table';
        box.style.left = `${r.left ?? r.x}px`;
        box.style.top = `${r.top ?? r.y}px`;
        box.style.width = `${r.width}px`;
        box.style.height = `${r.height}px`;
        const badge = doc.createElement('div');
        badge.className = 'badge table-badge';
        badge.textContent = `Table #${t.tableIndex + 1} (${t.rowCount} rows${t.rowKeyColumn ? ` · Key: ${t.rowKeyColumn.header}` : ''})`;
        box.appendChild(badge);
        layer.appendChild(box);

        // Tap-to-Inspect support for table rows
        const bodyRows = Array.from(tableEl.querySelectorAll('tbody tr, tr')).filter(
          (tr) => tr.querySelector('td') && !tr.closest('#__autodom-host')
        );
        bodyRows.slice(0, 40).forEach((tr, rowIdx) => {
          const rr = getBoxRect(tr, null);
          if (!rr || rr.width <= 0 || rr.height <= 0) return;
          const rowSel = `${t.selector} tbody tr:nth-child(${rowIdx + 1})`;
          const keyIdx = t.rowKeyColumn ? t.rowKeyColumn.colIndex : 0;
          const keyCell = tr.children && tr.children[keyIdx];
          const rowKeyText = keyCell ? String(keyCell.textContent || '').trim().slice(0, 28) : `#${rowIdx + 1}`;
          const rowLabel = `Table #${t.tableIndex + 1} · Row ${rowKeyText || `#${rowIdx + 1}`}`;

          const rowBox = doc.createElement('div');
          rowBox.className = `box xray-row-box${selectedSelector === rowSel ? ' is-selected' : ''}`;
          rowBox.style.left = `${rr.left ?? rr.x}px`;
          rowBox.style.top = `${rr.top ?? rr.y}px`;
          rowBox.style.width = `${rr.width}px`;
          rowBox.style.height = `${rr.height}px`;
          rowBox.dataset.selector = rowSel;
          rowBox.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            selectOverlayItem(
              rowBox,
              {
                index: null,
                selector: rowSel,
                label: rowLabel,
                displayLabel: rowLabel,
                kind: 'table-row',
              },
              rr
            );
          });
          layer.appendChild(rowBox);
        });
      }

      for (const f of fields || []) {
        const el = f.selector ? doc.querySelector(f.selector) : null;
        const r = getBoxRect(el, f.rect);
        if (!r || r.width <= 0 || r.height <= 0) continue;
        const box = doc.createElement('div');
        box.className = `box xray-box${selectedSelector === f.selector ? ' is-selected' : ''}`;
        box.style.left = `${r.left ?? r.x}px`;
        box.style.top = `${r.top ?? r.y}px`;
        box.style.width = `${r.width}px`;
        box.style.height = `${r.height}px`;
        box.dataset.selector = f.selector;
        const displayLabel = `#${f.index} ${f.label || f.type}`;
        box.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          selectOverlayItem(
            box,
            {
              index: f.index,
              selector: f.selector,
              label: f.label || f.type,
              displayLabel,
              kind: f.kind || f.type,
            },
            r
          );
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
        <span class="hud-title">ArianFlow HUD</span>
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
    syncFixedInsets(doc);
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
    syncFixedInsets(doc);
  }

  function renderChromeControlPill({ immersive = false, autoHidden = false } = {}, doc = document) {
    if (doc) doc.__autodomSuppressChromeScrollUntil = Date.now() + 450;
    if (!immersive && !autoHidden) {
      clearLayer('immersive-layer', doc);
      return;
    }
    const shadow = ensureHost(doc);
    syncFixedInsets(doc);
    const layer = shadow.getElementById('immersive-layer');
    if (!layer) return;
    layer.innerHTML = '';

    if (immersive) {
      const exitBtn = doc.createElement('button');
      exitBtn.id = 'immersive-exit-btn';
      exitBtn.type = 'button';
      exitBtn.className = 'immersive-pill';
      exitBtn.title = 'Exit Fullscreen Mode';
      exitBtn.setAttribute('aria-label', 'Exit Fullscreen Mode');
      exitBtn.textContent = '↙';
      exitBtn.onclick = () => {
        if (typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('exitImmersive', {});
        }
      };
      layer.appendChild(exitBtn);
      return;
    }

    if (autoHidden) {
      const strip = doc.createElement('div');
      strip.id = 'chrome-reveal-strip';
      strip.className = 'chrome-reveal-strip';
      strip.title = 'Tap to show toolbar';
      const bar = doc.createElement('div');
      bar.className = 'chrome-reveal-bar';
      strip.appendChild(bar);
      strip.onclick = () => {
        if (typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('revealChrome', {});
        }
      };

      const peekBtn = doc.createElement('button');
      peekBtn.id = 'chrome-peek-btn';
      peekBtn.type = 'button';
      peekBtn.className = 'immersive-pill';
      peekBtn.title = 'Show Toolbar';
      peekBtn.setAttribute('aria-label', 'Show Toolbar');
      peekBtn.textContent = '⌄';
      peekBtn.onclick = () => {
        if (typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('revealChrome', {});
        }
      };
      layer.append(strip, peekBtn);
    }
  }

  function attachScrollChromeWatcher(doc = document) {
    if (!doc || doc.__autodomScrollWatchAttached) return doc?.__autodomScrollWatchCleanup || (() => {});
    const win = doc.defaultView;
    if (!win) return () => {};
    doc.__autodomScrollWatchAttached = true;

    let lastY = win.scrollY || 0;
    let accumDown = 0;
    let accumUp = 0;
    let lastEmittedHidden = null;
    let scrollSaveTimer = null;
    let resizeLockUntil = 0;

    const getScrollPos = (target) => {
      if (target && target !== doc && target !== doc.documentElement && target !== doc.body && typeof target.scrollTop === 'number') {
        return target.scrollTop;
      }
      return win.scrollY || (doc.documentElement && doc.documentElement.scrollTop) || 0;
    };

    const emitScrollPos = () => {
      if (typeof globalThis.__autodomHudCallback === 'function') {
        const sx = Math.max(0, Math.round(win.scrollX || (doc.documentElement && doc.documentElement.scrollLeft) || 0));
        const sy = Math.max(0, Math.round(win.scrollY || (doc.documentElement && doc.documentElement.scrollTop) || 0));
        globalThis.__autodomHudCallback('scrollPosition', { scrollX: sx, scrollY: sy });
      }
    };

    const onResize = () => {
      resizeLockUntil = Date.now() + 340;
      lastY = getScrollPos(doc);
      accumDown = 0;
      accumUp = 0;
      syncFixedInsets(doc);
    };

    const onScroll = (e) => {
      const y = getScrollPos(e && e.target);
      if (scrollSaveTimer) clearTimeout(scrollSaveTimer);
      scrollSaveTimer = setTimeout(emitScrollPos, 350);
      if (Date.now() < Math.max(resizeLockUntil, (doc && doc.__autodomSuppressChromeScrollUntil) || 0) && y > 12) {
        lastY = y;
        return;
      }
      const dy = y - lastY;
      lastY = y;
      if (Math.abs(dy) < 2) return;

      if (dy > 0) {
        accumDown += dy;
        accumUp = 0;
        const insetsNow = syncFixedInsets(doc);
        if (!insetsNow.hasInteractiveBottomUi && y > 64 && accumDown > 42 && lastEmittedHidden !== true) {
          lastEmittedHidden = true;
          accumDown = 0;
          if (typeof globalThis.__autodomHudCallback === 'function') {
            globalThis.__autodomHudCallback('scrollChrome', { hidden: true, scrollY: y });
          }
        }
      } else {
        accumUp += -dy;
        accumDown = 0;
        if ((accumUp > 24 || y <= 12) && lastEmittedHidden !== false) {
          lastEmittedHidden = false;
          accumUp = 0;
          if (typeof globalThis.__autodomHudCallback === 'function') {
            globalThis.__autodomHudCallback('scrollChrome', { hidden: false, scrollY: y });
          }
        }
      }
    };

    // Observe injected floating/sticky JS UIs so HUD/bars adapt automatically without overlapping them
    let uiScanTimer = null;
    let lastHadInteractive = false;
    let lastUiKey = '';
    const checkInjectedUi = (isInitial = false) => {
      const res = syncFixedInsets(doc);
      const hasInteractive = Boolean(res.hasInteractiveBottomUi || res.hasInteractiveTopUi);
      const key = `${res.headerH}:${res.footerH}:${res.injectedRightW}:${res.hasInteractiveBottomUi}:${res.hasInteractiveTopUi}`;
      if (key !== lastUiKey) {
        lastUiKey = key;
        const shouldEmit = !isInitial ? (hasInteractive || lastHadInteractive) : hasInteractive;
        lastHadInteractive = hasInteractive;
        if (shouldEmit && typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('injectedUiChanged', res);
        }
      }
    };
    const scheduleUiScan = () => {
      if (uiScanTimer) return;
      uiScanTimer = setTimeout(() => {
        uiScanTimer = null;
        checkInjectedUi(false);
      }, 120);
    };
    checkInjectedUi(true);

    let mo = null;
    if (typeof win.MutationObserver === 'function' && doc.body) {
      mo = new win.MutationObserver((muts) => {
        for (const m of muts) {
          const tgt = m.target;
          if (tgt && tgt.nodeType === 1 && (tgt.id === HOST_ID || (typeof tgt.closest === 'function' && tgt.closest('#' + HOST_ID)))) {
            continue;
          }
          scheduleUiScan();
          break;
        }
      });
      mo.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    }

    win.addEventListener('scroll', onScroll, true);
    win.addEventListener('resize', onResize);
    const cleanup = () => {
      if (scrollSaveTimer) clearTimeout(scrollSaveTimer);
      if (uiScanTimer) clearTimeout(uiScanTimer);
      if (mo) mo.disconnect();
      win.removeEventListener('scroll', onScroll, true);
      win.removeEventListener('resize', onResize);
      doc.__autodomScrollWatchAttached = false;
    };
    doc.__autodomScrollWatchCleanup = cleanup;
    return cleanup;
  }

  const HIDDEN_STYLE_ID = '__autodom-hidden-elements';

  function cssEscapeIdent(str) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
      return CSS.escape(String(str));
    }
    return String(str).replace(/([^a-zA-Z0-9_-])/g, '\\$1');
  }

  function generateStableSelector(el, doc = document) {
    if (!el || el.nodeType !== 1) return '';
    const tag = (el.tagName || '').toLowerCase();
    if (!tag || tag === 'html' || tag === 'body') return '';
    if (el.id) {
      const idSel = `#${cssEscapeIdent(el.id)}`;
      try {
        if (doc.querySelectorAll(idSel).length === 1) return idSel;
      } catch {
        // ignore invalid id selector
      }
    }
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      const t = (cur.tagName || '').toLowerCase();
      if (!t || t === 'html' || t === 'body') break;
      if (cur !== el && cur.id) {
        const aid = `#${cssEscapeIdent(cur.id)}`;
        try {
          if (doc.querySelectorAll(aid).length === 1) {
            parts.unshift(aid);
            break;
          }
        } catch {
          // ignore
        }
      }
      let seg = t;
      const clsList = Array.from(cur.classList || [])
        .filter((c) => c && !/^(active|hover|focus|selected|open|show|hidden|ng-|css-)/i.test(c))
        .slice(0, 2);
      if (clsList.length) {
        seg += clsList.map((c) => `.${cssEscapeIdent(c)}`).join('');
      }
      const parent = cur.parentElement;
      if (parent) {
        const sameTagSiblings = Array.from(parent.children).filter(
          (child) => child.tagName && child.tagName.toLowerCase() === t
        );
        if (sameTagSiblings.length > 1) {
          const idx = sameTagSiblings.indexOf(cur) + 1;
          seg += `:nth-of-type(${idx})`;
        }
      }
      parts.unshift(seg);
      cur = cur.parentElement;
      depth += 1;
    }
    return parts.join(' > ');
  }

  function applyHiddenSelectors(selectors = [], doc = document, append = false) {
    if (!doc || !doc.documentElement) return [];
    const current = append && Array.isArray(doc.__autodomHiddenSelectors)
      ? [...doc.__autodomHiddenSelectors]
      : [];
    const merged = [];
    const seen = new Set();
    for (const s of [...current, ...(selectors || [])]) {
      const clean = String(s || '').trim();
      if (!clean || clean === 'html' || clean === 'body' || seen.has(clean)) continue;
      try {
        doc.querySelectorAll(clean);
        seen.add(clean);
        merged.push(clean);
      } catch {
        // skip invalid selector
      }
    }
    doc.__autodomHiddenSelectors = merged;
    let style = doc.getElementById(HIDDEN_STYLE_ID);
    if (!merged.length) {
      if (style) style.remove();
    } else {
      if (!style) {
        style = doc.createElement('style');
        style.id = HIDDEN_STYLE_ID;
        style.setAttribute('data-autodom-ui', 'true');
        (doc.head || doc.documentElement).appendChild(style);
      }
      style.textContent = `${merged.join(', ')} { display: none !important; visibility: hidden !important; }`;
    }
    syncFixedInsets(doc);
    return merged;
  }

  function clearHiddenElements(doc = document) {
    if (!doc) return [];
    doc.__autodomHiddenSelectors = [];
    const style = doc.getElementById(HIDDEN_STYLE_ID);
    if (style) style.remove();
    syncFixedInsets(doc);
    return [];
  }

  function disableDistractionPicker(doc = document) {
    if (!doc) return;
    if (doc.__autodomZapCleanup) {
      doc.__autodomZapCleanup();
      doc.__autodomZapCleanup = null;
    }
    const host = doc.getElementById(HOST_ID);
    if (host && host.shadowRoot) {
      const xrayLayer = host.shadowRoot.getElementById('xray-layer');
      const pillLayer = host.shadowRoot.getElementById('xray-pill-layer');
      if (xrayLayer) xrayLayer.querySelectorAll('.zap-preview-box').forEach((n) => n.remove());
      if (pillLayer) pillLayer.innerHTML = '';
    }
  }

  function enableDistractionPicker(doc = document) {
    disableDistractionPicker(doc);
    const shadow = ensureHost(doc);
    const xrayLayer = shadow.getElementById('xray-layer');
    const pillLayer = shadow.getElementById('xray-pill-layer');
    if (!xrayLayer || !pillLayer) return () => {};

    const renderPickerBar = () => {
      const count = Array.isArray(doc.__autodomHiddenSelectors) ? doc.__autodomHiddenSelectors.length : 0;
      pillLayer.innerHTML = '';
      const bar = doc.createElement('div');
      bar.id = 'zap-picker-bar';
      bar.className = 'xray-tap-pill';
      bar.style.top = '12px';

      const info = doc.createElement('div');
      info.className = 'xray-pill-info';
      const lbl = doc.createElement('div');
      lbl.className = 'xray-pill-label';
      lbl.textContent = count > 0 ? `Tap to hide element (${count} hidden)` : 'Tap any banner or overlay to hide';
      info.appendChild(lbl);

      const actions = doc.createElement('div');
      actions.className = 'xray-pill-actions';

      if (count > 0) {
        const restoreBtn = doc.createElement('button');
        restoreBtn.type = 'button';
        restoreBtn.className = 'xray-pill-btn';
        restoreBtn.textContent = 'Restore';
        restoreBtn.onclick = (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          clearHiddenElements(doc);
          if (typeof globalThis.__autodomHudCallback === 'function') {
            globalThis.__autodomHudCallback('clearHiddenElements', {});
          }
          renderPickerBar();
        };
        actions.appendChild(restoreBtn);
      }

      const doneBtn = doc.createElement('button');
      doneBtn.type = 'button';
      doneBtn.className = 'xray-pill-btn primary';
      doneBtn.textContent = 'Done';
      doneBtn.onclick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        disableDistractionPicker(doc);
        if (typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('distractionPickerClosed', {});
        }
      };
      actions.appendChild(doneBtn);
      bar.append(info, actions);
      pillLayer.appendChild(bar);
    };

    const previewTarget = (target) => {
      xrayLayer.querySelectorAll('.zap-preview-box').forEach((n) => n.remove());
      if (!target || target.nodeType !== 1 || target.id === HOST_ID) return;
      if (target.closest && target.closest('#' + HOST_ID + ', [data-autodom-ui="true"]')) return;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'html' || tag === 'body') return;
      const r = target.getBoundingClientRect();
      if (!r || r.width <= 0 || r.height <= 0) return;
      const box = doc.createElement('div');
      box.className = 'zap-preview-box';
      box.style.left = `${r.left}px`;
      box.style.top = `${r.top}px`;
      box.style.width = `${r.width}px`;
      box.style.height = `${r.height}px`;
      xrayLayer.appendChild(box);
    };

    const onMove = (e) => previewTarget(e.target);
    const onClick = (e) => {
      const target = e.target;
      if (!target || target.nodeType !== 1) return;
      if (target.id === HOST_ID || (target.closest && target.closest('#' + HOST_ID))) return;
      const tag = (target.tagName || '').toLowerCase();
      if (tag === 'html' || tag === 'body') return;
      e.preventDefault();
      e.stopPropagation();
      const sel = generateStableSelector(target, doc);
      if (sel) {
        applyHiddenSelectors([sel], doc, true);
        xrayLayer.querySelectorAll('.zap-preview-box').forEach((n) => n.remove());
        if (typeof globalThis.__autodomHudCallback === 'function') {
          globalThis.__autodomHudCallback('hideElement', { selector: sel, label: tag });
        }
        renderPickerBar();
      }
    };

    renderPickerBar();
    doc.addEventListener('mouseover', onMove, true);
    doc.addEventListener('click', onClick, true);

    const cleanup = () => {
      doc.removeEventListener('mouseover', onMove, true);
      doc.removeEventListener('click', onClick, true);
    };
    doc.__autodomZapCleanup = cleanup;
    return cleanup;
  }

  return {
    HOST_ID,
    HIDDEN_STYLE_ID,
    ensureHost,
    clearLayer,
    detectInjectedUiRegions,
    syncFixedInsets,
    generateStableSelector,
    applyHiddenSelectors,
    clearHiddenElements,
    enableDistractionPicker,
    disableDistractionPicker,
    renderXRay,
    renderDryRun,
    renderHud,
    renderAutofillPrompt,
    renderChromeControlPill,
    attachScrollChromeWatcher,
    flashElement,
  };
});
