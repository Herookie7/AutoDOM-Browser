'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {
  STYLE_ID,
  applyFitMobile,
  removeFitMobile,
  applyDesktopViewport,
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
  assert.match(styleEl.textContent, /max-width:\s*100vw\s*!important/);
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
