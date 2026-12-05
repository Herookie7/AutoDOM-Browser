(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomViewportFit = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const STYLE_ID = '__autodom-mobile-fit';
  const VIEWPORT_ORIG_ATTR = 'data-autodom-orig-viewport';
  const FIT_ATTR = 'data-autodom-fit';

  const FIT_MOBILE_CSS = `
    html, body {
      max-width: 100vw !important;
      overflow-x: hidden !important;
      box-sizing: border-box !important;
    }
    body *:not(#__autodom-host):not([data-autodom-ui="true"]) {
      box-sizing: border-box;
    }
    table:not(#__autodom-host table) {
      display: block !important;
      max-width: 100% !important;
      overflow-x: auto !important;
      -webkit-overflow-scrolling: touch !important;
    }
    img, canvas, video {
      max-width: 100% !important;
      height: auto !important;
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
      width: auto !important;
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

  function tagOverflowingContainers(doc) {
    const win = doc.defaultView;
    const vw =
      (win && win.innerWidth) ||
      (doc.documentElement && doc.documentElement.clientWidth) ||
      0;
    if (!win || vw <= 0 || !doc.body) return 0;

    let tagged = 0;
    const nodes = doc.body.querySelectorAll(
      'div, section, main, article, header, footer, nav, form, ul, ol, aside'
    );
    for (const el of nodes) {
      if (el.closest('#__autodom-host, [data-autodom-ui="true"], table')) continue;
      if (typeof win.getComputedStyle !== 'function') continue;
      const cs = win.getComputedStyle(el);
      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 0 };
      const minW = parseFloat(cs.minWidth) || 0;
      const declaredW = parseFloat(el.style && el.style.width) || 0;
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

  function applyFitMobile(doc = document) {
    if (!doc || !doc.documentElement) return { applied: false };

    const meta = saveOriginalViewportMeta(doc);
    if (meta) {
      meta.setAttribute('content', 'width=device-width, initial-scale=1.0');
    }

    let style = doc.getElementById(STYLE_ID);
    if (!style) {
      style = doc.createElement('style');
      style.id = STYLE_ID;
      style.setAttribute('data-autodom-ui', 'true');
      (doc.head || doc.documentElement).appendChild(style);
    }
    style.textContent = FIT_MOBILE_CSS;

    const taggedContainers = tagOverflowingContainers(doc);
    return { applied: true, mode: 'fit_mobile', taggedContainers };
  }

  function removeFitMobile(doc = document) {
    if (!doc) return false;
    const style = doc.getElementById(STYLE_ID);
    if (style) style.remove();
    const tagged = doc.querySelectorAll(`[${FIT_ATTR}]`);
    for (const el of tagged) {
      el.removeAttribute(FIT_ATTR);
    }
    restoreOriginalViewportMeta(doc);
    return true;
  }

  function applyDesktopViewport(doc = document, width = 1280) {
    if (!doc || !doc.documentElement) return { applied: false };
    // First remove mobile CSS rules without restoring meta, then save/set desktop width
    const style = doc.getElementById(STYLE_ID);
    if (style) style.remove();
    const tagged = doc.querySelectorAll(`[${FIT_ATTR}]`);
    for (const el of tagged) {
      el.removeAttribute(FIT_ATTR);
    }

    const meta = saveOriginalViewportMeta(doc);
    if (meta) {
      meta.setAttribute('content', `width=${width}`);
    }
    return { applied: true, mode: 'desktop_viewport', width };
  }

  return {
    STYLE_ID,
    FIT_MOBILE_CSS,
    applyFitMobile,
    removeFitMobile,
    applyDesktopViewport,
  };
});
