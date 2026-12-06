'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { JobStore, computeScopeKey } = require('../src/core/job-store');
const { RecipeStore } = require('../src/core/recipe-store');
const { VaultStore, normalizeOrigin } = require('../src/core/vault-store');
const { SessionStore } = require('../src/core/session-store');
const { buildAiPrompt } = require('../src/core/prompt-builder');

test('JobStore persists checkpoints atomically across reloads and respects origin/path scope', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-job-'));
  const file = path.join(tmpDir, 'jobs.json');

  const store1 = new JobStore(file);
  const job = store1.createJob({
    tabId: 'tab-1',
    url: 'https://erp.example.edu/marks?page=1',
    scopeMode: 'origin',
    script: 'console.log(1)',
    totalCount: 10,
    persistent: true,
  });

  store1.markCompleted(job.id, 'CS101');
  store1.markFailed(job.id, 'CS102', 'Missing score');
  store1.setStep(job.id, 'Page 1 done');

  // Re-load from disk as if browser restarted
  const store2 = new JobStore(file);
  const matched = store2.findActiveJobForTabAndUrl('tab-1', 'https://erp.example.edu/marks?page=2&sort=name');
  assert.ok(matched);
  assert.deepEqual(matched.completedKeys, ['CS101']);
  assert.equal(matched.failedKeys.length, 1);
  assert.equal(matched.failedKeys[0].key, 'CS102');

  // Different tab or different origin must NOT collide
  assert.equal(store2.findActiveJobForTabAndUrl('tab-2', 'https://erp.example.edu/marks?page=2'), null);
  assert.equal(store2.findActiveJobForTabAndUrl('tab-1', 'https://other.example.com/marks'), null);

  // Path scoping check
  assert.equal(computeScopeKey('https://a.com/x/y?p=1', 'origin_path'), 'https://a.com/x/y');
  store2.stopAllActiveForTab('tab-1');
  assert.equal(store2.findActiveJobForTabAndUrl('tab-1', 'https://erp.example.edu/marks?page=2'), null);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('RecipeStore saves, exports, and validates .autodom.json imports', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-rec-'));
  const file = path.join(tmpDir, 'recipes.json');
  const store = new RecipeStore(file);

  const saved = store.saveRecipe({
    name: 'Marks Batch',
    description: 'Uploads marks',
    urlPattern: 'https://erp.edu/*',
    script: 'await autodom.setValue("#a", 1);',
    rawData: 'roll,m\nCS1,10',
  });

  const exported = store.exportRecipeJson(saved.id);
  const parsed = JSON.parse(exported);
  assert.equal(parsed.format, 'autodom-recipe');
  assert.equal(parsed.name, 'Marks Batch');

  const store2 = new RecipeStore(path.join(tmpDir, 'recipes2.json'));
  const imported = store2.importRecipeJson(exported);
  assert.equal(imported.name, 'Marks Batch');
  assert.equal(store2.listRecipes().length, 1);

  assert.throws(() => store2.importRecipeJson('{bad json'), /Invalid \.autodom\.json/);
  assert.throws(() => store2.importRecipeJson(JSON.stringify({ format: 'wrong', name: 'x', script: 'y' })), /Unsupported/);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('buildAiPrompt packages compact blueprint, runtime instructions, and attached data', () => {
  const frames = [
    {
      isMainFrame: true,
      frameIndex: 0,
      url: 'https://erp.edu/marks',
      title: 'Marks',
      fields: [
        { index: 1, kind: 'input', label: 'Roll', selector: '#roll', tableContext: { tableIndex: 0 } },
        { index: 2, kind: 'action', label: 'Save', selector: '#save', isSubmitCandidate: true },
      ],
      tables: [{ tableIndex: 0, selector: '#tbl', headers: ['Roll', 'Marks'], rowCount: 25 }],
      paginationControls: [{ label: 'Next', selector: '.next' }],
    },
  ];

  const prompt = buildAiPrompt(frames, {
    userData: 'roll,marks\nCS101,40',
    submitGuard: true,
    persistentMode: true,
  });

  assert.equal(prompt.blueprint.standaloneFields.length, 0);
  assert.equal(prompt.blueprint.tables.length, 1);
  assert.match(prompt.fullPrompt, /autodom\.findRowByKey/);
  assert.match(prompt.fullPrompt, /autodom\.submitOrPause/);
  assert.match(prompt.fullPrompt, /CS101,40/);
});

test('JobStore and RecipeStore work with custom mobile/WebView storage adapters (zero fs)', () => {
  let backing = {};
  const customAdapter = {
    read: () => backing.state || null,
    write: (data) => {
      backing.state = JSON.parse(JSON.stringify(data));
    },
  };

  const jobStore = new JobStore(customAdapter);
  const job = jobStore.createJob({
    tabId: 'android-tab-1',
    url: 'https://portal.edu/marks',
    script: 'await autodom.setValue("#a", 1);',
    persistent: true,
  });
  jobStore.markCompleted(job.id, 'ROW-1');

  const reloaded = new JobStore(customAdapter);
  const found = reloaded.findActiveJobForTabAndUrl('android-tab-1', 'https://portal.edu/marks?p=2');
  assert.ok(found);
  assert.deepEqual(found.completedKeys, ['ROW-1']);

  let recBacking = {};
  const recStore = new RecipeStore({
    read: () => recBacking.data || null,
    write: (d) => {
      recBacking.data = JSON.parse(JSON.stringify(d));
    },
  });
  recStore.saveRecipe({ name: 'Mobile Recipe', script: 'await autodom.click("#go");' });
  assert.equal(recStore.listRecipes().length, 1);
});

test('VaultStore normalizes origins, upserts credentials, encrypts via codec, and manages settings', () => {
  assert.equal(normalizeOrigin('https://portal.edu:8443/login?next=/marks'), 'https://portal.edu:8443');
  assert.equal(normalizeOrigin('http://127.0.0.1:4555/portal/login'), 'http://127.0.0.1:4555');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-vault-'));
  const file = path.join(tmpDir, 'vault.json');

  const codec = {
    encrypt: (plain) => `enc:${Buffer.from(plain, 'utf8').toString('base64')}`,
    decrypt: (raw) => {
      assert.ok(String(raw).startsWith('enc:'));
      return Buffer.from(String(raw).slice(4), 'base64').toString('utf8');
    },
  };

  const store1 = new VaultStore(file, codec);
  assert.deepEqual(store1.getSettings(), { offerSave: true, autoFillSingle: false });

  store1.updateSettings({ offerSave: false, autoFillSingle: true });
  assert.deepEqual(store1.getSettings(), { offerSave: false, autoFillSingle: true });

  const saved1 = store1.saveCredential({
    url: 'https://portal.edu/auth/signin?redirect=/home',
    username: 'faculty01',
    password: 'Secret#123',
    usernameSelector: '#user',
    passwordSelector: '#pass',
  });
  assert.equal(saved1.origin, 'https://portal.edu');
  assert.equal(saved1.password, 'Secret#123');

  // Verify raw JSON on disk does NOT contain plaintext password
  const rawJson = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(rawJson.entries.length, 1);
  assert.equal(rawJson.entries[0].password, undefined);
  assert.ok(rawJson.entries[0].passwordEnc.startsWith('enc:'));

  // Upsert on same (origin + username) preserves ID and updates password
  const savedUpdated = store1.saveCredential({
    url: 'https://portal.edu/other-page',
    username: 'faculty01',
    password: 'Updated#456',
  });
  assert.equal(savedUpdated.id, saved1.id);
  assert.equal(store1.listCredentials().length, 1);
  assert.equal(store1.hasMatchingCredential('https://portal.edu/login', 'faculty01', 'Updated#456'), true);
  assert.equal(store1.hasMatchingCredential('https://portal.edu/login', 'faculty01', 'Secret#123'), false);

  // Add second credential for another origin
  const saved2 = store1.saveCredential({
    origin: 'https://other.org',
    username: 'admin',
    password: 'pw2',
  });
  assert.equal(store1.findForOrigin('https://portal.edu/dashboard').length, 1);
  assert.equal(store1.listCredentials().length, 2);

  // Reload from disk with same codec
  const store2 = new VaultStore(file, codec);
  assert.deepEqual(store2.getSettings(), { offerSave: false, autoFillSingle: true });
  const portalCreds = store2.findForOrigin('https://portal.edu/marks');
  assert.equal(portalCreds.length, 1);
  assert.equal(portalCreds[0].password, 'Updated#456');
  assert.equal(portalCreds[0].usernameSelector, '#user');

  // Delete credential
  assert.equal(store2.deleteCredential(saved2.id), true);
  assert.equal(store2.deleteCredential('missing-id'), false);
  assert.equal(store2.listCredentials().length, 1);
});

test('SessionStore persists open tabs, scroll offsets, activeJobId, and closed tabs while excluding Private tabs', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-sess-'));
  const file = path.join(tmpDir, 'session.json');

  const store1 = new SessionStore(file);
  store1.save({
    activeTabId: 'tab-b',
    tabs: [
      { id: 'tab-a', url: 'https://erp.edu/marks', title: 'Marks', desktopMode: false, scrollX: 0, scrollY: 420, activeJobId: 'job-9' },
      { id: 'tab-b', url: 'https://docs.org/guide', title: 'Guide', desktopMode: true, scrollX: 12, scrollY: 950, activeJobId: null },
      { id: 'tab-priv', url: 'https://secret.bank/', title: 'Secret', isPrivate: true, scrollY: 300 },
    ],
    closedTabs: [
      { url: 'https://closed.example.com/', title: 'Closed', desktopMode: false, isPrivate: false },
      { url: 'https://priv.example.com/', title: 'SecretClosed', desktopMode: false, isPrivate: true },
    ],
  });

  const reloaded = new SessionStore(file).load();
  assert.equal(reloaded.tabs.length, 2);
  assert.equal(reloaded.activeTabId, 'tab-b');
  assert.equal(reloaded.tabs[0].id, 'tab-a');
  assert.equal(reloaded.tabs[0].scrollY, 420);
  assert.equal(reloaded.tabs[0].activeJobId, 'job-9');
  assert.equal(reloaded.tabs[1].desktopMode, true);
  assert.equal(reloaded.closedTabs.length, 1);
  assert.equal(reloaded.closedTabs[0].url, 'https://closed.example.com/');
});
