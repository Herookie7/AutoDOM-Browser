'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {
  stripMarkdownCodeFences,
  parseDataset,
  findRowByKey,
  executeScript,
} = require('../src/core/runtime-bridge');

test('parseDataset supports CSV with quotes, Excel TSV, and JSON arrays', () => {
  const csv = 'roll,name,remarks\nCS101,"Sharma, Aarav",Top scorer\nCS102,Patel,Good';
  const parsedCsv = parseDataset(csv);
  assert.equal(parsedCsv.length, 2);
  assert.equal(parsedCsv[0].name, 'Sharma, Aarav');

  const tsv = 'roll\tmarks\nCS101\t88\nCS102\t92';
  const parsedTsv = parseDataset(tsv);
  assert.deepEqual(parsedTsv, [
    { roll: 'CS101', marks: '88' },
    { roll: 'CS102', marks: '92' },
  ]);

  const json = JSON.stringify([{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseDataset(json), [{ a: 1 }, { a: 2 }]);
});

test('stripMarkdownCodeFences cleans markdown blocks', () => {
  const raw = '```javascript\nawait autodom.setValue("#x", 42);\n```';
  assert.equal(stripMarkdownCodeFences(raw), 'await autodom.setValue("#x", 42);');
});

test('Dry-Run intercepts both autodom.* and raw DOM writes without mutating page or submitting', async () => {
  const dom = new JSDOM(`
    <form id="f">
      <input id="marks" type="number" min="0" max="40" value="" />
      <select id="grade">
        <option value="P">Pass</option>
        <option value="D">Distinction</option>
      </select>
      <input id="note" type="text" maxlength="5" value="" />
      <button id="sub" type="submit">Save</button>
    </form>
  `);
  const doc = dom.window.document;
  let submitted = false;
  doc.getElementById('f').addEventListener('submit', () => {
    submitted = true;
  });

  const script = `
    await autodom.setValue('#marks', 35);
    await autodom.setValue('#grade', 'Distinction');
    document.querySelector('#note').value = 'TOOLONGTEXT';
    await autodom.submitOrPause('#sub');
  `;

  const res = await executeScript(script, { doc, isDryRun: true, submitGuard: true });
  assert.equal(res.ok, true);
  assert.equal(submitted, false);
  // Real DOM values MUST stay untouched!
  assert.equal(doc.getElementById('marks').value, '');
  assert.equal(doc.getElementById('note').value, '');

  assert.equal(res.actions.length, 4);
  const marksAct = res.actions.find((a) => a.selector === '#marks');
  assert.equal(marksAct.valid, true);
  assert.equal(marksAct.plannedValue, '35');

  const noteAct = res.actions.find((a) => a.selector === '#note');
  assert.equal(noteAct.valid, false);
  assert.match(noteAct.warning, /maxLength/);

  const submitAct = res.actions.find((a) => a.kind === 'submit');
  assert.ok(submitAct);
});

test('Live execution updates controlled listeners, checkboxes, selects, and re-sorted table rows', async () => {
  const dom = new JSDOM(`
    <form id="f">
      <input id="name" type="text" />
      <input id="agree" type="checkbox" />
      <select id="role">
        <option value="eng">Engineering</option>
        <option value="ops">Operations</option>
      </select>
      <table id="tbl">
        <tbody>
          <tr><td>CS102</td><td><input class="score" type="number" /></td></tr>
          <tr><td>CS101</td><td><input class="score" type="number" /></td></tr>
        </tbody>
      </table>
      <button id="submit-btn" type="submit">Submit</button>
    </form>
  `);
  const doc = dom.window.document;
  let inputEvents = 0;
  doc.getElementById('name').addEventListener('input', () => {
    inputEvents++;
  });

  let guardPaused = false;
  let clickedSubmit = false;
  doc.getElementById('submit-btn').addEventListener('click', (e) => {
    e.preventDefault();
    clickedSubmit = true;
  });

  const script = `
    await autodom.setValue('#name', 'Aarav');
    await autodom.setValue('#agree', 'true');
    await autodom.setValue('#role', 'Operations');
    const row = autodom.findRowByKey('#tbl', 'CS101', 0);
    await autodom.setValue(row.querySelector('.score'), 95);
    await autodom.markCompleted('CS101');
    await autodom.submitOrPause('#submit-btn');
  `;

  const res = await executeScript(script, {
    doc,
    isDryRun: false,
    submitGuard: true,
    hostRpc: async (action) => {
      if (action === 'pauseSubmitGuard') {
        guardPaused = true;
        return 'proceed';
      }
      return null;
    },
  });

  assert.equal(res.ok, true);
  assert.equal(inputEvents, 1);
  assert.equal(doc.getElementById('name').value, 'Aarav');
  assert.equal(doc.getElementById('agree').checked, true);
  assert.equal(doc.getElementById('role').value, 'ops');
  const cs101Row = findRowByKey('#tbl', 'CS101', 0, doc);
  assert.equal(cs101Row.querySelector('.score').value, '95');
  assert.equal(guardPaused, true);
  assert.equal(clickedSubmit, true);
  assert.deepEqual(res.state.completedKeys, ['CS101']);
});

test('practicalMarks fixture works in both Dry-Run (zero DOM writes) and Live Execution', async () => {
  const fs = require('fs');
  const path = require('path');
  const script = fs.readFileSync(path.resolve(__dirname, 'fixtures/practical-marks-sample.js'), 'utf8');

  const buildMarksDom = () =>
    new JSDOM(`
      <table>
        <tbody>
          <tr id="row-alice">
            <td>1</td><td>CS1</td><td>S1</td><td>2101</td><td>Alice Sharma</td>
            <td><input type="text" /></td><td><input type="text" /></td><td><input type="text" /></td><td><input type="text" /></td>
            <td><input type="checkbox" /></td>
          </tr>
          <tr id="row-bob">
            <td>2</td><td>CS2</td><td>S2</td><td>2102</td><td>Bob Verma</td>
            <td><input type="text" /></td><td><input type="text" /></td><td><input type="text" /></td><td><input type="text" /></td>
            <td><input type="checkbox" /></td>
          </tr>
        </tbody>
      </table>
    `);

  // 1. Dry-Run must intercept writes + alert without mutating page!
  const dryDom = buildMarksDom();
  if (!('innerText' in dryDom.window.HTMLElement.prototype)) {
    Object.defineProperty(dryDom.window.HTMLElement.prototype, 'innerText', {
      get() { return this.textContent; },
    });
  }
  const dryRes = await executeScript(script, { doc: dryDom.window.document, isDryRun: true });
  assert.equal(dryRes.ok, true);
  assert.equal(dryRes.actions.filter((a) => a.kind === 'setValue').length >= 9, true);
  assert.equal(dryDom.window.document.querySelector('#row-bob input[type="checkbox"]').checked, false);
  assert.equal(
    Array.from(dryDom.window.document.querySelectorAll('#row-alice input[type="text"]')).every((i) => i.value === ''),
    true
  );

  // 2. Live run fills exact distributed marks (sum == 26) & checks absent checkbox for Bob!
  const liveDom = buildMarksDom();
  if (!('innerText' in liveDom.window.HTMLElement.prototype)) {
    Object.defineProperty(liveDom.window.HTMLElement.prototype, 'innerText', {
      get() { return this.textContent; },
    });
  }
  const rpcLog = [];
  const liveRes = await executeScript(script, {
    doc: liveDom.window.document,
    isDryRun: false,
    hostRpc: async (action, payload) => {
      rpcLog.push({ action, payload });
      return null;
    },
  });
  assert.equal(liveRes.ok, true);
  const aliceVals = Array.from(liveDom.window.document.querySelectorAll('#row-alice input[type="text"]')).map((i) =>
    Number(i.value)
  );
  assert.equal(aliceVals.reduce((a, b) => a + b, 0), 26);
  assert.equal(liveDom.window.document.querySelector('#row-bob input[type="checkbox"]').checked, true);
  assert.equal(rpcLog.some((r) => r.action === 'toast'), true);
});

test('meeting UserScript fixture runs timer chains cleanly in Dry-Run without navigating', async () => {
  const fs = require('fs');
  const path = require('path');
  const { parseUserScriptMetadata } = require('../src/core/runtime-bridge');
  const script = fs.readFileSync(path.resolve(__dirname, 'fixtures/meeting-userscript-sample.js'), 'utf8');

  const meta = parseUserScriptMetadata(script);
  assert.equal(meta.name, 'Auto Fill Mentoring Form & Process Students');
  assert.equal(meta.matches.length, 2);

  // Observation page dry-run (nested setTimeout 2000ms -> 2000ms -> 2000ms -> 3000ms + window.location.href)
  const dom = new JSDOM(
    `
    <form>
      <input id="ctl00_cphPageContent_dtpDateofMentoring" type="text" />
      <input id="ctl00_cphPageContent_txtIssuedDiscussed" type="text" />
      <input id="ctl00_cphPageContent_txtMentoringMeetingAgenda" type="text" />
      <input id="ctl00_cphPageContent_rbYes" type="radio" />
      <button id="ctl00_cphPageContent_btnSaveSecondInstance" type="button">Save</button>
      <button type="button">Yes, Confirm</button>
    </form>
  `,
    { url: 'https://erp.example.edu/AdminPanel/Mentoring/MEN_StudentMentor/MEN_StudentMentorObservation.aspx' }
  );
  if (!('innerText' in dom.window.HTMLElement.prototype)) {
    Object.defineProperty(dom.window.HTMLElement.prototype, 'innerText', {
      get() { return this.textContent; },
    });
  }

  const dryRes = await executeScript(script, { doc: dom.window.document, isDryRun: true });
  assert.equal(dryRes.ok, true);
  // Nested timers drained synchronously -> captured all 4 field writes + Save + Yes + Redirect!
  assert.equal(
    dryRes.actions.some((a) => a.selector === '#ctl00_cphPageContent_dtpDateofMentoring' && a.plannedValue.includes('04:20 PM')),
    true
  );
  assert.equal(
    dryRes.actions.some(
      (a) =>
        a.selector === '#ctl00_cphPageContent_btnSaveSecondInstance' &&
        (a.kind === 'click' || a.kind === 'submit')
    ),
    true
  );
  assert.equal(
    dryRes.actions.some((a) => /Redirect/.test(a.label || '')),
    true
  );
  // Real DOM values remained unmutated during Dry-Run!
  assert.equal(dom.window.document.getElementById('ctl00_cphPageContent_dtpDateofMentoring').value, '');
});

test('add-contact fixture virtualizes execCommand in Dry-Run and runs un-awaited async loop in Live mode', async () => {
  const fs = require('fs');
  const path = require('path');
  const rawScript = fs.readFileSync(path.resolve(__dirname, 'fixtures/add-contact-sample.js'), 'utf8');

  const dom = new JSDOM(`
    <div>
      <div id="wa-input" contenteditable="true" role="textbox" aria-label="Search name or number"></div>
      <span title="+1 555 010 0001">Contact 1</span>
      <span title="+1 555 010 0002">Contact 2</span>
    </div>
  `);
  const doc = dom.window.document;
  const box = doc.getElementById('wa-input');
  let realExecCalls = 0;
  doc.execCommand = (cmd, _ui, val) => {
    realExecCalls++;
    if (cmd === 'delete') box.textContent = '';
    else if (cmd === 'insertText') box.textContent += val;
    return true;
  };

  // 1. Dry-Run must drain all 22 un-awaited async iterations without calling real execCommand or mutating contenteditable!
  const dryRes = await executeScript(rawScript, { doc, isDryRun: true });
  assert.equal(dryRes.ok, true);
  assert.equal(realExecCalls, 0);
  assert.equal(box.textContent, '');
  const typedWrites = dryRes.actions.filter((a) => a.kind === 'setValue');
  assert.equal(typedWrites.length, 22);
  assert.equal(typedWrites[0].plannedValue, '5550100001');
  assert.equal(typedWrites[21].plannedValue, '5550100022');
  assert.equal(dryRes.actions.some((a) => a.kind === 'click'), true);

  // 2. Live execution (2-number subset with short sleeps so test completes fast) awaits un-awaited addMembers() cleanly
  const fastLiveScript = rawScript
    .replace(/let numbers = \[[\s\S]*?\];/, 'let numbers = ["5550100001", "5550100002"];')
    .replace(/\b1000\b/g, '5')
    .replace(/\b2000\b/g, '5')
    .replace(/\b1500\b/g, '5')
    .replace(/\b100\b/g, '2');

  let clickedTitles = [];
  doc.querySelectorAll('span[title]').forEach((el) => {
    el.addEventListener('click', () => clickedTitles.push(el.getAttribute('title')));
  });

  const logs = [];
  const liveRes = await executeScript(fastLiveScript, {
    doc,
    isDryRun: false,
    hostRpc: async (action, payload) => {
      if (action === 'log') logs.push(payload.message);
      return null;
    },
  });
  assert.equal(liveRes.ok, true);
  assert.deepEqual(clickedTitles, ['+1 555 010 0001', '+1 555 010 0002']);
  assert.equal(logs.some((l) => l.includes('Added: 5550100001')), true);
});
