'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {
  detectLoginForms,
  autofillCredentials,
  attachLoginCapture,
} = require('../src/core/autofill');

test('detectLoginForms locates username/password pair and ignores AutoDOM UI elements', () => {
  const dom = new JSDOM(
    `
    <html>
      <head><title>ERP Sign In</title></head>
      <body>
        <div id="__autodom-host">
          <input id="hud-user" type="text" />
          <input id="hud-pass" type="password" />
        </div>
        <form id="login-form">
          <label for="search-box">Search</label>
          <input id="search-box" type="search" />

          <label for="login-user">Faculty ID</label>
          <input id="login-user" name="username" type="text" autocomplete="username" />

          <label for="login-pass">Password</label>
          <input id="login-pass" name="password" type="password" />

          <input id="hidden-pass" type="password" style="display:none" />
          <button id="btn-submit" type="submit">Sign In</button>
        </form>
      </body>
    </html>
  `,
    { url: 'https://erp.example.edu/login' }
  );

  const doc = dom.window.document;
  const forms = detectLoginForms(doc);
  assert.equal(forms.length, 1);
  assert.equal(forms[0].usernameSelector, '#login-user');
  assert.equal(forms[0].passwordSelector, '#login-pass');
});

test('autofillCredentials sets native values, resets React _valueTracker, and fires input/change/blur', () => {
  const dom = new JSDOM(
    `
    <html>
      <body>
        <form>
          <input id="u" type="email" />
          <input id="p" type="password" />
        </form>
      </body>
    </html>
  `,
    { url: 'https://portal.example.org/auth' }
  );

  const doc = dom.window.document;
  const userInput = doc.getElementById('u');
  const passInput = doc.getElementById('p');

  const events = [];
  for (const ev of ['input', 'change', 'blur']) {
    userInput.addEventListener(ev, () => events.push(`u:${ev}`));
    passInput.addEventListener(ev, () => events.push(`p:${ev}`));
  }

  let trackerPrev = 'unchanged';
  passInput._valueTracker = {
    setValue(v) {
      trackerPrev = v;
    },
  };

  const res = autofillCredentials(
    {
      username: 'prof.sharma@college.edu',
      password: 'MyStrongPassword!',
      usernameSelector: '#u',
      passwordSelector: '#p',
    },
    doc
  );

  assert.equal(res.filled, true);
  assert.equal(res.filledUsername, true);
  assert.equal(res.filledPassword, true);
  assert.equal(userInput.value, 'prof.sharma@college.edu');
  assert.equal(passInput.value, 'MyStrongPassword!');
  assert.equal(trackerPrev, '');
  assert.deepEqual(events, ['u:input', 'u:change', 'u:blur', 'p:input', 'p:change', 'p:blur']);
});

test('attachLoginCapture captures credentials on submit and deduplicates identical submits', () => {
  const dom = new JSDOM(
    `
    <html>
      <head><title>Portal Sign In</title></head>
      <body>
        <form id="f">
          <input id="login-user" name="user" type="text" />
          <input id="login-pass" name="pass" type="password" />
          <button id="go" type="submit">Log In</button>
        </form>
      </body>
    </html>
  `,
    { url: 'https://erp.example.edu/portal/login' }
  );

  const doc = dom.window.document;
  const captured = [];
  const cleanup = attachLoginCapture(doc, (payload) => captured.push(payload));

  doc.getElementById('login-user').value = 'demo_faculty';
  doc.getElementById('login-pass').value = 'Pass@2026';

  // Trigger via button click
  doc.getElementById('go').click();
  // Trigger same values via form submit event -> should deduplicate
  doc.getElementById('f').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));

  assert.equal(captured.length, 1);
  assert.equal(captured[0].origin, 'https://erp.example.edu');
  assert.equal(captured[0].username, 'demo_faculty');
  assert.equal(captured[0].password, 'Pass@2026');
  assert.equal(captured[0].label, 'Portal Sign In');
  assert.equal(captured[0].usernameSelector, '#login-user');
  assert.equal(captured[0].passwordSelector, '#login-pass');

  // After cleanup, further submits are not captured
  cleanup();
  doc.getElementById('login-pass').value = 'ChangedPass';
  doc.getElementById('f').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(captured.length, 1);
});
