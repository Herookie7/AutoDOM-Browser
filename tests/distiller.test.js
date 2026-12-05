'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { distillDocument } = require('../src/core/distiller');

test('distillDocument strips decorative noise and resolves diverse semantic labels', () => {
  const dom = new JSDOM(`
    <html>
      <head><title>Portal Form</title></head>
      <body>
        <svg><path d="M0 0"></path></svg>
        <div class="noise-wrapper"><span>Decorative</span></div>
        <form id="f1">
          <input type="hidden" name="csrf" value="secret123" />
          <label for="u-name">Full Name</label>
          <input id="u-name" name="fullName" type="text" required maxlength="40" />

          <label>Department
            <select name="dept">
              <option value="eng">Engineering</option>
              <option value="hr">HR</option>
            </select>
          </label>

          <span id="lbl-bio">Short Bio</span>
          <textarea aria-labelledby="lbl-bio" name="bio"></textarea>

          <input type="text" placeholder="Employee Code" />
          <input type="text" style="display:none" name="invisibleField" />
          <div id="rich-notes" contenteditable="true" aria-label="Notes"></div>
          <button type="submit">Submit Application</button>
        </form>
      </body>
    </html>
  `);

  const doc = dom.window.document;
  const result = distillDocument(doc);

  assert.equal(result.stats.hiddenInputsCount, 1);
  // Hidden CSS field should be excluded
  assert.equal(
    result.fields.some((f) => f.name === 'invisibleField'),
    false
  );

  const fullName = result.fields.find((f) => f.name === 'fullName');
  assert.ok(fullName);
  assert.equal(fullName.label, 'Full Name');
  assert.equal(fullName.required, true);
  assert.equal(fullName.maxLength, 40);
  assert.equal(doc.querySelectorAll(fullName.selector).length, 1);

  const dept = result.fields.find((f) => f.name === 'dept');
  assert.ok(dept);
  // Must strip <option> texts from wrapping <label>
  assert.equal(dept.label, 'Department');
  assert.equal(dept.options.length, 2);

  const bio = result.fields.find((f) => f.name === 'bio');
  assert.equal(bio.label, 'Short Bio');

  const empCode = result.fields.find((f) => f.placeholder === 'Employee Code');
  assert.equal(empCode.label, 'Employee Code');

  const rich = result.fields.find((f) => f.type === 'contenteditable');
  assert.equal(rich.label, 'Notes');

  const submitBtn = result.fields.find((f) => f.kind === 'action');
  assert.equal(submitBtn.isSubmitCandidate, true);
});

test('distillDocument maps table headers, unique row keys, and pagination controls', () => {
  const dom = new JSDOM(`
    <html>
      <body>
        <table id="marks-table">
          <thead>
            <tr>
              <th>Roll No</th>
              <th>Name</th>
              <th>Marks</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>CS101</td>
              <td>Aarav</td>
              <td><input type="number" name="m_1" min="0" max="100" /></td>
              <td><input type="checkbox" name="v_1" /></td>
            </tr>
            <tr>
              <td>CS102</td>
              <td>Diya</td>
              <td><input type="number" name="m_2" min="0" max="100" /></td>
              <td><input type="checkbox" name="v_2" /></td>
            </tr>
          </tbody>
        </table>
        <nav class="pagination">
          <a href="?page=2" class="page-link next-page">Next</a>
        </nav>
      </body>
    </html>
  `);

  const doc = dom.window.document;
  const result = distillDocument(doc);

  assert.equal(result.tables.length, 1);
  const tbl = result.tables[0];
  assert.equal(tbl.rowCount, 2);
  assert.deepEqual(tbl.headers, ['Roll No', 'Name', 'Marks', 'Status']);
  assert.deepEqual(tbl.rowKeyColumn, { index: 0, header: 'Roll No' });
  assert.deepEqual(tbl.allRowKeys, ['CS101', 'CS102']);
  assert.equal(tbl.cellControlPatterns.length, 2);
  assert.equal(tbl.cellControlPatterns[0].relativeSelector, 'td:nth-child(3) input[type="number"]');

  const m2 = result.fields.find((f) => f.name === 'm_2');
  assert.equal(m2.label, 'Marks');
  assert.equal(m2.tableContext.rowKey, 'CS102');

  assert.equal(result.paginationControls.length, 1);
  assert.equal(result.paginationControls[0].label, 'Next');
});

test('distillDocument avoids ephemeral React IDs when stable name exists and masks passwords', () => {
  const dom = new JSDOM(`
    <form>
      <label for=":r1a:">Secret Pin</label>
      <input id=":r1a:" name="pinCode" type="password" value="mysecret" />
    </form>
  `);
  const res = distillDocument(dom.window.document);
  const pin = res.fields[0];
  assert.equal(pin.value, '***');
  assert.equal(pin.selector, 'input[name="pinCode"]');
});

test('distillDocument extracts Bootstrap/ASP.NET icon action links via data-original-title', () => {
  const dom = new JSDOM(`
    <table>
      <thead><tr><th>Roll</th><th>Name</th><th>Action</th></tr></thead>
      <tbody>
        <tr>
          <td>2101</td>
          <td>Anurag</td>
          <td><a class="btn green btn-circle btn-xs" href="#m" data-original-title="Mentoring Meeting"><i class="fa fa-users"></i></a></td>
        </tr>
      </tbody>
    </table>
  `);
  const res = distillDocument(dom.window.document);
  const btn = res.fields.find((f) => f.kind === 'action');
  assert.ok(btn);
  assert.equal(btn.label, 'Mentoring Meeting');
  assert.match(btn.selector, /data-original-title="Mentoring Meeting"/);
});
