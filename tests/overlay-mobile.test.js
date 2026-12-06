'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {
  HOST_ID,
  detectInjectedUiRegions,
  syncFixedInsets,
  renderXRay,
  renderHud,
  renderChromeControlPill,
  attachScrollChromeWatcher,
  clearLayer,
} = require('../src/core/overlay');

test('renderXRay supports Tap-to-Inspect for fields and table rows with floating semantic label + selector pill', () => {
  const dom = new JSDOM(`
    <html>
      <body>
        <table id="marks-tbl">
          <tbody>
            <tr><td>CS101</td><td>Alice</td><td><input id="inp-1" type="text" /></td></tr>
          </tbody>
        </table>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true });

  const tr = doc.querySelector('#marks-tbl tbody tr');
  const tbl = doc.getElementById('marks-tbl');
  tbl.getBoundingClientRect = () => ({ left: 10, top: 60, right: 350, bottom: 160, width: 340, height: 100 });
  tr.getBoundingClientRect = () => ({ left: 10, top: 80, right: 350, bottom: 120, width: 340, height: 40 });

  const callbacks = [];
  globalThis.__autodomHudCallback = (action, payload) => {
    callbacks.push({ action, payload });
  };

  try {
    renderXRay(
      [
        {
          index: 1,
          label: 'Internal Marks',
          type: 'text',
          kind: 'input',
          selector: '#inp-1',
          rect: { x: 220, y: 85, width: 80, height: 30 },
        },
      ],
      [
        {
          tableIndex: 0,
          selector: '#marks-tbl',
          rowCount: 1,
          rowKeyColumn: { header: 'Roll', colIndex: 0 },
        },
      ],
      doc
    );

    const shadow = doc.getElementById(HOST_ID).shadowRoot;

    // 1. Tap field X-Ray box -> marks box .is-selected & shows floating pill with label + selector
    const fieldBox = shadow.querySelector('.xray-box[data-selector="#inp-1"]');
    assert.ok(fieldBox);
    fieldBox.click();
    assert.equal(fieldBox.classList.contains('is-selected'), true);
    assert.equal(shadow.getElementById('xray-pill-label').textContent, '#1 Internal Marks');
    assert.equal(shadow.getElementById('xray-pill-selector').textContent, '#inp-1');
    assert.equal(callbacks.at(-1).action, 'xraySelect');
    assert.equal(callbacks.at(-1).payload.selector, '#inp-1');

    // 2. Tap Copy button inside floating pill -> emits copyText callback
    const copyBtn = shadow.querySelector('#xray-selection-pill .xray-pill-btn.primary');
    assert.ok(copyBtn);
    copyBtn.click();
    assert.equal(callbacks.at(-1).action, 'copyText');
    assert.equal(callbacks.at(-1).payload.text, '#inp-1');

    // 3. Tap table row X-Ray box -> switches highlight & updates floating pill to table row info
    const rowBox = shadow.querySelector('.xray-row-box');
    assert.ok(rowBox);
    rowBox.click();
    assert.equal(rowBox.classList.contains('is-selected'), true);
    assert.equal(fieldBox.classList.contains('is-selected'), false);
    assert.match(shadow.getElementById('xray-pill-label').textContent, /Table #1 · Row CS101/);
    assert.equal(shadow.getElementById('xray-pill-selector').textContent, '#marks-tbl tbody tr:nth-child(1)');

    // 4. Dismiss clears pill & selection
    const closeBtn = shadow.querySelector('#xray-selection-pill button[aria-label="Dismiss inspector pill"]');
    closeBtn.click();
    assert.equal(shadow.getElementById('xray-selection-pill'), null);
    assert.equal(shadow.querySelectorAll('.is-selected').length, 0);

    clearLayer('xray-layer', doc);
  } finally {
    delete globalThis.__autodomHudCallback;
  }
});

test('renderHud includes mobile safe-area-inset-bottom and 44px touch target rules in Shadow DOM CSS', () => {
  const dom = new JSDOM('<html><body></body></html>');
  const doc = dom.window.document;

  renderHud(
    {
      status: 'running',
      completedCount: 14,
      totalCount: 50,
      failedCount: 0,
      currentStep: 'Filling row 14',
    },
    doc
  );

  const shadow = doc.getElementById(HOST_ID).shadowRoot;
  const styleText = shadow.querySelector('style').textContent;
  assert.match(styleText, /env\(safe-area-inset-bottom/);
  assert.match(styleText, /min-width:\s*44px/);
  assert.match(styleText, /min-height:\s*44px/);
  assert.ok(shadow.querySelector('.hud .btn-stop'));
});

test('renderChromeControlPill renders <=44px exit pill and attachScrollChromeWatcher detects scroll down/up', () => {
  const dom = new JSDOM('<html><body style="height:2000px"></body></html>');
  const doc = dom.window.document;
  const events = [];
  globalThis.__autodomHudCallback = (action, payload) => {
    events.push({ action, payload });
  };

  try {
    renderChromeControlPill({ immersive: true }, doc);
    const shadow = doc.getElementById(HOST_ID).shadowRoot;
    const exitBtn = shadow.getElementById('immersive-exit-btn');
    assert.ok(exitBtn);
    const css = shadow.querySelector('style').textContent;
    assert.match(css, /\.immersive-pill[\s\S]*width:\s*40px/);
    exitBtn.click();
    assert.equal(events.at(-1).action, 'exitImmersive');

    renderChromeControlPill({ autoHidden: true }, doc);
    assert.ok(shadow.getElementById('chrome-reveal-strip'));
    shadow.getElementById('chrome-reveal-strip').click();
    assert.equal(events.at(-1).action, 'revealChrome');

    // Scroll watcher emits hidden:true when scrolled down past threshold and hidden:false on scroll up
    const cleanup = attachScrollChromeWatcher(doc);
    let currentY = 0;
    Object.defineProperty(dom.window, 'scrollY', {
      get: () => currentY,
      configurable: true,
    });
    currentY = 120;
    dom.window.dispatchEvent(new dom.window.Event('scroll'));
    assert.deepEqual(events.at(-1), { action: 'scrollChrome', payload: { hidden: true, scrollY: 120 } });

    currentY = 10;
    dom.window.dispatchEvent(new dom.window.Event('scroll'));
    assert.deepEqual(events.at(-1), { action: 'scrollChrome', payload: { hidden: false, scrollY: 10 } });

    cleanup();
    renderChromeControlPill({ immersive: false, autoHidden: false }, doc);
    assert.equal(shadow.getElementById('immersive-layer').innerHTML, '');
  } finally {
    delete globalThis.__autodomHudCallback;
  }
});

test('floating pills clear fixed headers/footers and suppress resize-induced scroll jitter', () => {
  const dom = new JSDOM(`
    <html>
      <body style="height:2000px">
        <header id="hdr" style="position:fixed;top:0;left:0;right:0;height:52px;"></header>
        <footer id="ftr" style="position:fixed;bottom:0;left:0;right:0;height:40px;"></footer>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true });
  doc.getElementById('hdr').getBoundingClientRect = () => ({ left: 0, right: 360, top: 0, bottom: 52, width: 360, height: 52 });
  doc.getElementById('ftr').getBoundingClientRect = () => ({ left: 0, right: 360, top: 760, bottom: 800, width: 360, height: 40 });

  renderChromeControlPill({ immersive: true }, doc);
  const host = doc.getElementById(HOST_ID);
  assert.equal(host.style.getPropertyValue('--autodom-page-header-h'), '52px');
  assert.equal(host.style.getPropertyValue('--autodom-page-footer-h'), '40px');
  const css = host.shadowRoot.querySelector('style').textContent;
  assert.match(css, /\.immersive-pill[\s\S]*bottom:\s*calc\(/);
  assert.match(css, /var\(--autodom-page-footer-h/);
  assert.match(css, /\.chrome-reveal-strip[\s\S]*left:\s*34%/);

  // Scroll watcher should ignore post-resize jitter while scrolled down
  const events = [];
  globalThis.__autodomHudCallback = (action, payload) => events.push({ action, payload });
  try {
    let curY = 200;
    Object.defineProperty(dom.window, 'scrollY', { get: () => curY, configurable: true });
    const cleanup = attachScrollChromeWatcher(doc);
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    curY = 140; // phantom upward delta caused by resize reflow while still far from top
    dom.window.dispatchEvent(new dom.window.Event('scroll'));
    assert.equal(events.length, 0);
    cleanup();
  } finally {
    delete globalThis.__autodomHudCallback;
  }
});

test('detectInjectedUiRegions adapts HUD and pill offsets cleanly around injected fixed JS UI panels', () => {
  const dom = new JSDOM(`
    <html>
      <body>
        <div id="userscript-toolbar" style="position:fixed;bottom:8px;left:12px;right:12px;height:68px;">
          <input type="file" id="us-file" />
          <button type="button" id="us-run">Apply Marks</button>
        </div>
        <div id="corner-fab" style="position:fixed;bottom:92px;right:10px;width:110px;height:150px;">
          <button type="button">Quick Tools</button>
        </div>
      </body>
    </html>
  `);
  const doc = dom.window.document;
  Object.defineProperty(dom.window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(dom.window, 'innerHeight', { value: 800, configurable: true });

  doc.getElementById('userscript-toolbar').getBoundingClientRect = () => ({
    left: 12, right: 348, top: 724, bottom: 792, width: 336, height: 68,
  });
  doc.getElementById('corner-fab').getBoundingClientRect = () => ({
    left: 240, right: 350, top: 558, bottom: 708, width: 110, height: 150,
  });

  const region = detectInjectedUiRegions(doc);
  assert.equal(region.hasInteractiveBottomUi, true);
  assert.ok(region.injectedBottomH >= 76);
  assert.ok(region.injectedRightW >= 120);

  renderChromeControlPill({ immersive: true }, doc);
  const insets = syncFixedInsets(doc);
  assert.equal(insets.hasInteractiveBottomUi, true);
  const host = doc.getElementById(HOST_ID);
  assert.equal(host.style.getPropertyValue('--autodom-page-footer-h'), `${region.footerH}px`);
  assert.equal(host.style.getPropertyValue('--autodom-injected-right'), `${region.injectedRightW}px`);
});
