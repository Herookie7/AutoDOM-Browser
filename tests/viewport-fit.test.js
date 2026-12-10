'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {
  STYLE_ID,
  DARK_STYLE_ID,
  applyFitMobile,
  removeFitMobile,
  applyDesktopViewport,
  applyForceDark,
} = require('../src/core/viewport-fit');

test('applyFitMobile injects non-destructive responsive CSS without altering DOM structure or selectors', () => {
  const dom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <head>
        <meta name="viewport" content="width=1200" />
      </head>
      <body>
        <div id="wide-flex" style="display:flex; min-width:960px;">
          <input id="emp-name" name="empName" type="text" />
        </div>
        <div id="wide-grid" style="display:grid; min-width:900px;">
          <span>Grid Cell</span>
        </div>
        <form id="portal-form">
          <table id="marks-tbl">
            <tbody>
              <tr>
                <td>1</td><td>CS101</td><td>Alice</td><td><input id="m-1" type="text" /></td>
              </tr>
            </tbody>
          </table>
        </form>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  // Simulate 360px phone screen width for container check
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });

  const res = applyFitMobile(doc);
  assert.equal(res.applied, true);
  assert.equal(res.mode, 'fit_mobile');

  const styleEl = doc.getElementById(STYLE_ID);
  assert.ok(styleEl);
  assert.match(styleEl.textContent, /max-width:\s*100%\s*!important/);
  assert.match(styleEl.textContent, /overflow-x:\s*hidden\s*!important/);
  assert.match(styleEl.textContent, /overflow-x:\s*auto\s*!important/);

  // Overflowing flex/grid tagged non-destructively via attribute
  assert.equal(doc.getElementById('wide-flex').getAttribute('data-autodom-fit'), 'wrap-flex');
  assert.equal(doc.getElementById('wide-grid').getAttribute('data-autodom-fit'), 'wrap-grid');

  // Form/table selectors must remain untouched (zero extra wrapper divs)
  const directTable = doc.querySelector('#portal-form > #marks-tbl');
  assert.ok(directTable);
  const cellInput = doc.querySelector('#portal-form > table tbody tr td:nth-child(4) input#m-1');
  assert.ok(cellInput);

  // Viewport meta updated to device-width while saving original
  assert.equal(doc.querySelector('meta[name="viewport"]').getAttribute('content'), 'width=device-width, initial-scale=1.0');

  // Removing restores original viewport meta & cleans up tags/style
  removeFitMobile(doc);
  assert.equal(doc.getElementById(STYLE_ID), null);
  assert.equal(doc.getElementById('wide-flex').hasAttribute('data-autodom-fit'), false);
  assert.equal(doc.querySelector('meta[name="viewport"]').getAttribute('content'), 'width=1200');
});

test('applyDesktopViewport removes mobile override and applies 1280px desktop viewport', () => {
  const dom = new JSDOM('<html><head></head><body><form><input id="a" /></form></body></html>');
  const doc = dom.window.document;

  applyFitMobile(doc);
  assert.ok(doc.getElementById(STYLE_ID));

  const res = applyDesktopViewport(doc, 1280);
  assert.equal(res.applied, true);
  assert.equal(res.mode, 'desktop_viewport');
  assert.equal(doc.getElementById(STYLE_ID), null);
  assert.equal(doc.querySelector('meta[name="viewport"]').getAttribute('content'), 'width=1280');

  // Restores clean absence of viewport meta when switching back and removing
  removeFitMobile(doc);
  assert.equal(doc.querySelector('meta[name="viewport"]'), null);
});

test('applyFitMobile configures wide table scroll container, fills 100% width, and pads fixed footers', () => {
  const dom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <body>
        <div id="outer-wrap" style="width:980px;">
          <div id="tbl-holder">
            <table id="wide-tbl" style="width:920px;">
              <thead><tr><th>A</th><th>B</th><th>C</th></tr></thead>
              <tbody><tr><td>1</td><td>2</td><td>3</td></tr></tbody>
            </table>
          </div>
        </div>
        <footer id="sticky-ftr" style="position:fixed;bottom:0;left:0;right:0;height:40px;">© Powered by Test</footer>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true });

  // Mock layout dimensions for JSDOM elements
  doc.getElementById('wide-tbl').getBoundingClientRect = () => ({ left: 0, right: 920, top: 60, bottom: 200, width: 920, height: 140 });
  Object.defineProperty(doc.getElementById('wide-tbl'), 'scrollWidth', { value: 920, configurable: true });
  doc.getElementById('sticky-ftr').getBoundingClientRect = () => ({ left: 0, right: 360, top: 760, bottom: 800, width: 360, height: 40 });

  const res = applyFitMobile(doc);
  assert.equal(res.applied, true);
  assert.equal(res.bottomFooterHeight, 40);
  assert.equal(doc.getElementById('tbl-holder').getAttribute('data-autodom-fit'), 'table-scroll');
  assert.equal(doc.getElementById('outer-wrap').getAttribute('data-autodom-fit'), 'constrain-width');
  assert.equal(doc.body.getAttribute('data-autodom-fit-footer'), '1');
  assert.equal(doc.documentElement.style.getPropertyValue('--autodom-body-footer-pad'), '60px');

  const css = doc.getElementById(STYLE_ID).textContent;
  assert.match(css, /width:\s*100%\s*!important/);
  assert.match(css, /\[data-autodom-fit="table-scroll"\]/);

  removeFitMobile(doc);
  assert.equal(doc.body.hasAttribute('data-autodom-fit-footer'), false);
  assert.equal(doc.documentElement.style.getPropertyValue('--autodom-body-footer-pad'), '');
});

test('applyFitMobile constrains oversized injected fixed floating panels cleanly without clipping controls', () => {
  const dom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <body>
        <div id="injected-modal" style="position:fixed;top:12px;right:0;width:440px;height:785px;">
          <input type="file" id="injected-file" />
          <button type="button">Upload</button>
        </div>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true });
  doc.getElementById('injected-modal').getBoundingClientRect = () => ({
    left: -80, right: 360, top: 12, bottom: 797, width: 440, height: 785,
  });

  applyFitMobile(doc);
  assert.equal(doc.getElementById('injected-modal').getAttribute('data-autodom-fit'), 'floating-panel');
  const css = doc.getElementById(STYLE_ID).textContent;
  assert.match(css, /\[data-autodom-fit="floating-panel"\]/);
  assert.match(css, /overflow-y:\s*auto\s*!important/);
});

test('applyForceDark toggles dark and AMOLED modes while preserving media, inputs, and overlay host', () => {
  const dom = new JSDOM('<html><head></head><body><img src="/x.png"/><input type="text"/><input type="checkbox"/></body></html>');
  const doc = dom.window.document;

  const r1 = applyForceDark(doc, 'amoled');
  assert.equal(r1.applied, true);
  assert.equal(r1.mode, 'amoled');
  assert.equal(doc.documentElement.getAttribute('data-autodom-dark'), 'amoled');
  const darkStyle = doc.getElementById(DARK_STYLE_ID);
  assert.ok(darkStyle);
  assert.match(darkStyle.textContent, /data-autodom-dark="amoled"[\s\S]*invert\(1\)/);
  assert.match(darkStyle.textContent, /#__autodom-host/);
  assert.match(darkStyle.textContent, /input\[type="checkbox"\]/);

  const r2 = applyForceDark(doc, 'dark');
  assert.equal(r2.applied, true);
  assert.equal(r2.mode, 'dark');
  assert.equal(doc.documentElement.getAttribute('data-autodom-dark'), 'dark');
  assert.match(darkStyle.textContent, /data-autodom-dark="dark"[\s\S]*invert\(0\.92\)/);
  assert.match(darkStyle.textContent, /::placeholder/);

  const r3 = applyForceDark(doc, 'off');
  assert.equal(r3.applied, false);
  assert.equal(r3.mode, 'off');
  assert.equal(doc.getElementById(DARK_STYLE_ID), null);
  assert.equal(doc.documentElement.hasAttribute('data-autodom-dark'), false);

  // Fullscreen exclusions & applyFitMobile skipping during fullscreen
  applyForceDark(doc, 'dark');
  const cssWithFs = doc.getElementById(DARK_STYLE_ID).textContent;
  assert.match(cssWithFs, /autodom-has-fullscreen[\s\S]*filter:\s*none\s*!important/);
  assert.match(cssWithFs, /svg[\s\S]*invert\(1\)/);
  assert.match(cssWithFs, /picture img[\s\S]*filter:\s*none\s*!important/);
  assert.match(cssWithFs, /\[style\*="background-image"\] img[\s\S]*filter:\s*none\s*!important/);
  Object.defineProperty(doc, 'fullscreenElement', { value: doc.body, configurable: true });
  const skipped = applyFitMobile(doc);
  assert.equal(skipped.applied, false);
  assert.equal(skipped.skippedFullscreen, true);
});

test('applyFitMobile avoids right-side gutter on full-width fixed/sticky headers and shells', () => {
  const dom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <body>
        <header id="full-hdr" style="position:fixed;top:0;left:0;width:360px;height:48px;">Header</header>
        <main id="main-shell" style="width:360px;">Main Content</main>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true });
  doc.getElementById('full-hdr').getBoundingClientRect = () => ({ left: 0, right: 360, top: 0, bottom: 48, width: 360, height: 48 });
  doc.getElementById('main-shell').getBoundingClientRect = () => ({ left: 0, right: 360, top: 48, bottom: 500, width: 360, height: 452 });

  applyFitMobile(doc);
  assert.equal(doc.getElementById('full-hdr').hasAttribute('data-autodom-fit'), false);
  const fitCss = doc.getElementById(STYLE_ID).textContent;
  assert.doesNotMatch(fitCss, /100vw\s*-\s*16px/);
  assert.match(fitCss, /html\s*\{[\s\S]*max-width:\s*100%\s*!important/);
});

test('applyFitMobile skips auto-injection when page already declares responsive meta viewport unless forced', () => {
  const dom = new JSDOM(`
    <!DOCTYPE html>
    <html>
      <head><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
      <body><main>Responsive App (e.g. LinkedIn / YouTube)</main></body>
    </html>
  `);
  const doc = dom.window.document;
  const autoRes = applyFitMobile(doc);
  assert.equal(autoRes.applied, false);
  assert.equal(autoRes.skippedResponsiveViewport, true);
  assert.equal(doc.getElementById(STYLE_ID), null);

  const forcedRes = applyFitMobile(doc, { force: true });
  assert.equal(forcedRes.applied, true);
  assert.ok(doc.getElementById(STYLE_ID));

  // Re-running applyFitMobile on a legacy page without original viewport meta keeps Fit Mobile active
  const legacyDom = new JSDOM(`<!DOCTYPE html><html><head></head><body><main>Legacy ERP</main></body></html>`);
  const legacyDoc = legacyDom.window.document;
  assert.equal(applyFitMobile(legacyDoc).applied, true);
  assert.equal(applyFitMobile(legacyDoc).applied, true);
  assert.ok(legacyDoc.getElementById(STYLE_ID));
});
