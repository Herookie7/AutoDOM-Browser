(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomViewportFit = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const STYLE_ID = '__autodom-mobile-fit';
  const DARK_STYLE_ID = '__autodom-force-dark';
  const DARK_ATTR = 'data-autodom-dark';
  const VIEWPORT_ORIG_ATTR = 'data-autodom-orig-viewport';
  const FIT_ATTR = 'data-autodom-fit';
  const FOOTER_PAD_ATTR = 'data-autodom-fit-footer';

  const FORCE_DARK_CSS = `
    html[${DARK_ATTR}="amoled"]:not(:has(:fullscreen)):not(:has(:-webkit-full-screen)):not(.autodom-has-fullscreen) {
      background-color: #ffffff !important;
      color: #000000 !important;
      filter: invert(1) hue-rotate(180deg) !important;
      color-scheme: dark !important;
      min-height: 100%;
    }
    html[${DARK_ATTR}="dark"]:not(:has(:fullscreen)):not(:has(:-webkit-full-screen)):not(.autodom-has-fullscreen) {
      background-color: #ffffff !important;
      color: #000000 !important;
      filter: invert(0.92) hue-rotate(180deg) contrast(1.06) !important;
      color-scheme: dark !important;
      min-height: 100%;
    }
    html[${DARK_ATTR}] img,
    html[${DARK_ATTR}] video,
    html[${DARK_ATTR}] picture,
    html[${DARK_ATTR}] svg,
    html[${DARK_ATTR}] canvas,
    html[${DARK_ATTR}] iframe,
    html[${DARK_ATTR}] [style*="background-image"],
    html[${DARK_ATTR}] input[type="checkbox"],
    html[${DARK_ATTR}] input[type="radio"],
    html[${DARK_ATTR}] input[type="color"],
    html[${DARK_ATTR}] #__autodom-host {
      filter: invert(1) hue-rotate(180deg) !important;
    }
    /* Avoid double-inverting nested media (e.g. picture > img, div[background-image] > img, svg > image) */
    html[${DARK_ATTR}] picture img,
    html[${DARK_ATTR}] picture video,
    html[${DARK_ATTR}] svg img,
    html[${DARK_ATTR}] [style*="background-image"] img,
    html[${DARK_ATTR}] [style*="background-image"] video,
    html[${DARK_ATTR}] [style*="background-image"] picture,
    html[${DARK_ATTR}] [style*="background-image"] svg,
    html[${DARK_ATTR}] [style*="background-image"] canvas,
    html[${DARK_ATTR}] iframe * {
      filter: none !important;
    }
    html[${DARK_ATTR}]:has(:fullscreen),
    html[${DARK_ATTR}]:has(:-webkit-full-screen),
    html[${DARK_ATTR}].autodom-has-fullscreen,
    html[${DARK_ATTR}]:has(:fullscreen) *,
    html[${DARK_ATTR}]:has(:-webkit-full-screen) *,
    html[${DARK_ATTR}].autodom-has-fullscreen * {
      filter: none !important;
    }
    html[${DARK_ATTR}]:has(:fullscreen) video,
    html[${DARK_ATTR}]:has(:-webkit-full-screen) video,
    html[${DARK_ATTR}].autodom-has-fullscreen video {
      filter: none !important;
      background-color: #000000 !important;
    }
    html[${DARK_ATTR}] input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
    html[${DARK_ATTR}] select,
    html[${DARK_ATTR}] textarea {
      border-color: rgba(110, 120, 140, 0.55) !important;
    }
    html[${DARK_ATTR}] ::placeholder {
      color: #555a66 !important;
      opacity: 1 !important;
    }
  `;

  const FIT_MOBILE_CSS = `
    html {
      width: 100% !important;
      min-width: 100% !important;
      max-width: 100% !important;
      min-height: 100% !important;
      overflow-x: hidden !important;
      scrollbar-width: thin;
      box-sizing: border-box !important;
    }
    body {
      width: 100% !important;
      min-width: 100% !important;
      max-width: 100% !important;
      min-height: 100% !important;
      overflow-x: hidden !important;
      margin-left: 0 !important;
      margin-right: 0 !important;
      box-sizing: border-box !important;
    }
    body[${FOOTER_PAD_ATTR}="1"] {
      padding-bottom: var(--autodom-body-footer-pad, 0px) !important;
    }
    body *:not(#__autodom-host):not([data-autodom-ui="true"]) {
      box-sizing: border-box;
    }
    table:not(#__autodom-host table) {
      display: block !important;
      width: 100% !important;
      max-width: 100% !important;
      overflow-x: auto !important;
      -webkit-overflow-scrolling: touch !important;
    }
    [${FIT_ATTR}="table-scroll"] {
      display: block !important;
      width: 100% !important;
      max-width: 100% !important;
      min-width: 0 !important;
      overflow-x: auto !important;
      -webkit-overflow-scrolling: touch !important;
    }
    [${FIT_ATTR}="table-scroll"] > table:not(#__autodom-host table) {
      display: table !important;
      width: max-content !important;
      min-width: 100% !important;
      max-width: none !important;
      overflow-x: visible !important;
    }
    img, canvas {
      max-width: 100% !important;
      height: auto !important;
    }
    video:not(:fullscreen):not(:-webkit-full-screen) {
      max-width: 100% !important;
    }
    :fullscreen,
    :-webkit-full-screen,
    :fullscreen video,
    :-webkit-full-screen video,
    .html5-video-player.ytp-fullscreen,
    .html5-video-player.ytp-fullscreen video {
      max-width: none !important;
      max-height: none !important;
      width: 100% !important;
      height: 100% !important;
    }
    svg, iframe, embed, object {
      max-width: 100% !important;
    }
    form, main, section, article, aside, header, footer, fieldset, pre {
      max-width: 100% !important;
    }
    input:not([type="checkbox"]):not([type="radio"]), select, textarea, button {
      max-width: 100% !important;
    }
    pre, code {
      white-space: pre-wrap !important;
      word-break: break-word !important;
    }
    [${FIT_ATTR}="wrap-flex"] {
      flex-wrap: wrap !important;
      max-width: 100% !important;
      min-width: 0 !important;
    }
    [${FIT_ATTR}="wrap-grid"] {
      grid-template-columns: minmax(0, 1fr) !important;
      max-width: 100% !important;
      min-width: 0 !important;
    }
    [${FIT_ATTR}="constrain-width"] {
      max-width: 100% !important;
      min-width: 0 !important;
    }
    [${FIT_ATTR}="floating-panel"] {
      max-width: 100% !important;
      max-height: calc(100dvh - 24px) !important;
      overflow-x: auto !important;
      overflow-y: auto !important;
      -webkit-overflow-scrolling: touch !important;
    }
  `;

  function saveOriginalViewportMeta(doc) {
    const rootEl = doc.documentElement;
    if (!rootEl) return null;
    let meta = doc.querySelector('meta[name="viewport"]');
    if (!rootEl.hasAttribute(VIEWPORT_ORIG_ATTR)) {
      rootEl.setAttribute(VIEWPORT_ORIG_ATTR, meta ? meta.getAttribute('content') || '' : '__none__');
    }
    if (!meta && doc.head) {
      meta = doc.createElement('meta');
      meta.setAttribute('name', 'viewport');
      doc.head.appendChild(meta);
    }
    return meta;
  }

  function restoreOriginalViewportMeta(doc) {
    const rootEl = doc.documentElement;
    if (!rootEl || !rootEl.hasAttribute(VIEWPORT_ORIG_ATTR)) return;
    const orig = rootEl.getAttribute(VIEWPORT_ORIG_ATTR);
    const meta = doc.querySelector('meta[name="viewport"]');
    if (orig === '__none__') {
      if (meta) meta.remove();
    } else if (meta) {
      meta.setAttribute('content', orig);
    }
    rootEl.removeAttribute(VIEWPORT_ORIG_ATTR);
  }

  function measureFixedBars(doc) {
    const win = doc && doc.defaultView;
    const vw = (win && win.innerWidth) || (doc.documentElement && doc.documentElement.clientWidth) || 0;
    const vh = (win && win.innerHeight) || (doc.documentElement && doc.documentElement.clientHeight) || 0;
    if (!win || !doc.body || vw <= 0 || vh <= 0 || typeof win.getComputedStyle !== 'function') {
      return { topHeaderHeight: 0, bottomFooterHeight: 0 };
    }

    let topHeaderHeight = 0;
    let bottomFooterHeight = 0;
    const candidates = doc.body.querySelectorAll('header, footer, nav, div, section, aside');
    const maxScan = Math.min(candidates.length, 240);
    for (let i = 0; i < maxScan; i++) {
      const el = candidates[i];
      if (el.closest('#__autodom-host, [data-autodom-ui="true"]')) continue;
      const cs = win.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      if (!rect || rect.height <= 0 || rect.width < vw * 0.35) continue;

      if (cs.position === 'fixed' && rect.top <= 24 && rect.height <= 140) {
        topHeaderHeight = Math.max(topHeaderHeight, Math.ceil(rect.bottom));
      }
      if (rect.bottom >= vh - 24 && rect.height <= 130 && rect.top > vh * 0.5) {
        bottomFooterHeight = Math.max(bottomFooterHeight, Math.ceil(vh - rect.top));
      }
    }
    return { topHeaderHeight, bottomFooterHeight };
  }

  function tagOverflowingContainers(doc, viewportWidthOverride = 0) {
    const win = doc.defaultView;
    const measuredW =
      (win && win.innerWidth) ||
      (doc.documentElement && doc.documentElement.clientWidth) ||
      0;
    const vw = Number(viewportWidthOverride) > 0 ? Number(viewportWidthOverride) : measuredW;
    if (!win || vw <= 0 || !doc.body) return 0;

    let tagged = 0;
    const nodes = doc.body.querySelectorAll(
      'div, section, main, article, header, footer, nav, form, ul, ol, aside'
    );
    for (const el of nodes) {
      if (el.closest('#__autodom-host, [data-autodom-ui="true"], table')) continue;
      if (typeof win.getComputedStyle !== 'function') continue;
      const cs = win.getComputedStyle(el);

      // Direct non-form container wrapping an overflowing wide table becomes a dedicated touch-scroll wrapper
      const tag = el.tagName.toLowerCase();
      if (tag === 'div' || tag === 'section' || tag === 'article') {
        const directTable = el.querySelector(':scope > table');
        if (directTable) {
          const tblRect = typeof directTable.getBoundingClientRect === 'function' ? directTable.getBoundingClientRect() : { width: 0 };
          if (directTable.scrollWidth > vw + 1 || tblRect.width > vw + 1) {
            el.setAttribute(FIT_ATTR, 'table-scroll');
            tagged++;
            continue;
          }
        }
      }

      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 0, height: 0, right: 0, left: 0 };
      const minW = parseFloat(cs.minWidth) || 0;
      const declaredW = parseFloat(el.style && el.style.width) || 0;
      const vh = (win && win.innerHeight) || (doc.documentElement && doc.documentElement.clientHeight) || 0;
      if ((cs.position === 'fixed' || cs.position === 'sticky') && (rect.width > vw + 1 || rect.right > vw + 1 || rect.left < -1 || (vh > 0 && rect.height > vh - 24))) {
        el.setAttribute(FIT_ATTR, 'floating-panel');
        tagged++;
        continue;
      }
      const tooWide = rect.width > vw + 1 || el.scrollWidth > vw + 1 || minW > vw || declaredW > vw;
      if (!tooWide) continue;

      if (cs.display === 'flex' || cs.display === 'inline-flex') {
        el.setAttribute(FIT_ATTR, 'wrap-flex');
        tagged++;
      } else if (cs.display === 'grid' || cs.display === 'inline-grid') {
        el.setAttribute(FIT_ATTR, 'wrap-grid');
        tagged++;
      } else {
        el.setAttribute(FIT_ATTR, 'constrain-width');
        tagged++;
      }
    }
    return tagged;
  }

  function bindMobileResizeRefit(doc) {
    const win = doc && doc.defaultView;
    if (!win || doc.__autodomFitResizeCleanup) return;
    let lastW = win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
    let timer = null;
    const schedule = () => {
      const nextW = win.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
      if (nextW <= 0 || nextW === lastW) return;
      lastW = nextW;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        if (doc.getElementById(STYLE_ID)) {
          applyFitMobile(doc);
        }
      }, 40);
    };
    win.addEventListener('resize', schedule);
    let ro = null;
    if (typeof win.ResizeObserver === 'function' && doc.documentElement) {
      ro = new win.ResizeObserver(schedule);
      ro.observe(doc.documentElement);
    }
    let mo = null;
    let mutTimer = null;
    if (typeof win.MutationObserver === 'function' && doc.body) {
      mo = new win.MutationObserver((muts) => {
        let shouldRefit = false;
        for (const m of muts) {
          if (!m.addedNodes || !m.addedNodes.length) continue;
          for (const n of m.addedNodes) {
            if (!n || n.nodeType !== 1) continue;
            if (n.id === '__autodom-host' || (n.dataset && n.dataset.autodomUi === 'true')) continue;
            shouldRefit = true;
            break;
          }
          if (shouldRefit) break;
        }
        if (shouldRefit && !mutTimer) {
          mutTimer = setTimeout(() => {
            mutTimer = null;
            if (doc.getElementById(STYLE_ID)) applyFitMobile(doc);
          }, 140);
        }
      });
      mo.observe(doc.body, { childList: true });
    }
    doc.__autodomFitResizeCleanup = () => {
      win.removeEventListener('resize', schedule);
      if (ro) ro.disconnect();
      if (mo) mo.disconnect();
      if (timer) clearTimeout(timer);
      if (mutTimer) clearTimeout(mutTimer);
      doc.__autodomFitResizeCleanup = null;
    };
  }

  function getDeclaredViewportContent(doc) {
    const rootEl = doc && doc.documentElement;
    if (rootEl && rootEl.hasAttribute(VIEWPORT_ORIG_ATTR)) {
      const orig = String(rootEl.getAttribute(VIEWPORT_ORIG_ATTR) || '');
      return orig === '__none__' ? '' : orig;
    }
    const meta = doc && doc.querySelector ? doc.querySelector('meta[name="viewport"]') : null;
    return meta ? String(meta.getAttribute('content') || '') : '';
  }

  function isResponsiveViewportContent(content) {
    const raw = String(content || '').trim().toLowerCase();
    if (!raw) return false;
    if (/\bwidth\s*=\s*device-width\b/i.test(raw)) return true;
    const fixedMatch = raw.match(/\bwidth\s*=\s*(\d+)\b/);
    if (fixedMatch && Number(fixedMatch[1]) > 540) return false;
    return /\binitial-scale\s*=/.test(raw);
  }

  function applyFitMobile(doc = document, options = {}) {
    if (!doc || !doc.documentElement) return { applied: false };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      return { applied: false, skippedFullscreen: true };
    }
    if (!options.force && isResponsiveViewportContent(getDeclaredViewportContent(doc))) {
      removeFitMobile(doc);
      return { applied: false, skippedResponsiveViewport: true };
    }

    const meta = saveOriginalViewportMeta(doc);
    if (meta) {
      meta.setAttribute('content', 'width=device-width, initial-scale=1.0');
    }

    // Temporarily clear prior fit rules & attributes so true content overflow is re-measured cleanly at current viewport
    let style = doc.getElementById(STYLE_ID);
    if (style) style.textContent = '';
    for (const prevEl of doc.querySelectorAll(`[${FIT_ATTR}]`)) {
      prevEl.removeAttribute(FIT_ATTR);
    }

    const taggedContainers = tagOverflowingContainers(doc, options.viewportWidth || 0);

    if (!style) {
      style = doc.createElement('style');
      style.id = STYLE_ID;
      style.setAttribute('data-autodom-ui', 'true');
      (doc.head || doc.documentElement).appendChild(style);
    }
    style.textContent = FIT_MOBILE_CSS;

    const { topHeaderHeight, bottomFooterHeight } = measureFixedBars(doc);

    if (doc.body && bottomFooterHeight > 0) {
      doc.documentElement.style.setProperty('--autodom-body-footer-pad', `${bottomFooterHeight + 20}px`);
      doc.body.setAttribute(FOOTER_PAD_ATTR, '1');
    } else if (doc.body) {
      doc.documentElement.style.removeProperty('--autodom-body-footer-pad');
      doc.body.removeAttribute(FOOTER_PAD_ATTR);
    }

    bindMobileResizeRefit(doc);

    return {
      applied: true,
      mode: 'fit_mobile',
      taggedContainers,
      topHeaderHeight,
      bottomFooterHeight,
    };
  }

  function removeFitMobile(doc = document) {
    if (!doc) return false;
    if (doc.__autodomFitResizeCleanup) {
      doc.__autodomFitResizeCleanup();
    }
    const style = doc.getElementById(STYLE_ID);
    if (style) style.remove();
    const tagged = doc.querySelectorAll(`[${FIT_ATTR}]`);
    for (const el of tagged) {
      el.removeAttribute(FIT_ATTR);
    }
    if (doc.body) {
      doc.body.removeAttribute(FOOTER_PAD_ATTR);
    }
    if (doc.documentElement) {
      doc.documentElement.style.removeProperty('--autodom-body-footer-pad');
    }
    restoreOriginalViewportMeta(doc);
    return true;
  }

  function applyDesktopViewport(doc = document, width = 1280) {
    if (!doc || !doc.documentElement) return { applied: false };
    if (doc.__autodomFitResizeCleanup) {
      doc.__autodomFitResizeCleanup();
    }
    const style = doc.getElementById(STYLE_ID);
    if (style) style.remove();
    const tagged = doc.querySelectorAll(`[${FIT_ATTR}]`);
    for (const el of tagged) {
      el.removeAttribute(FIT_ATTR);
    }
    if (doc.body) {
      doc.body.removeAttribute(FOOTER_PAD_ATTR);
    }
    if (doc.documentElement) {
      doc.documentElement.style.removeProperty('--autodom-body-footer-pad');
    }

    const meta = saveOriginalViewportMeta(doc);
    if (meta) {
      meta.setAttribute('content', `width=${width}`);
    }
    return { applied: true, mode: 'desktop_viewport', width };
  }

  function applyForceDark(doc = document, mode = 'off') {
    if (!doc || !doc.documentElement) return { applied: false, mode: 'off' };
    const cleanMode = mode === 'amoled' || mode === 'dark' ? mode : 'off';
    const existing = doc.getElementById(DARK_STYLE_ID);
    if (cleanMode === 'off') {
      if (existing) existing.remove();
      doc.documentElement.removeAttribute(DARK_ATTR);
      return { applied: false, mode: 'off' };
    }
    let style = existing;
    if (!style) {
      style = doc.createElement('style');
      style.id = DARK_STYLE_ID;
      style.setAttribute('data-autodom-ui', 'true');
      (doc.head || doc.documentElement).appendChild(style);
    }
    style.textContent = FORCE_DARK_CSS;
    doc.documentElement.setAttribute(DARK_ATTR, cleanMode);
    return { applied: true, mode: cleanMode };
  }

  return {
    STYLE_ID,
    DARK_STYLE_ID,
    FIT_MOBILE_CSS,
    FORCE_DARK_CSS,
    measureFixedBars,
    applyFitMobile,
    removeFitMobile,
    applyDesktopViewport,
    applyForceDark,
  };
});
