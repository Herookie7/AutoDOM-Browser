'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { HOST_ID, renderXRay, renderHud, clearLayer } = require('../src/core/overlay');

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
