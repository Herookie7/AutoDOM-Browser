'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');

async function waitFor(predicate, timeoutMs = 10000, stepMs = 80, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = await predicate();
    if (val) return val;
    await new Promise((r) => setTimeout(r, stepMs));
  }
  throw new Error(`Timed out waiting for ${label} (${timeoutMs}ms)`);
}

async function runElectronSelfTest(ctx) {
  const {
    app,
    mainWindow,
    getActiveTab,
    getTabById,
    sleepTab,
    sleepIdleTabs,
    wakeTab,
    switchTab,
    demoServer,
    jobStore,
    recipeStore,
    vaultStore,
    browserDataStore,
    inspectTab,
    runDryRun,
    executeTabJob,
    emergencyStop,
    createTab,
    getDemoPreset,
    buildAiPrompt,
  } = ctx;

  const shellErrors = [];
  mainWindow.webContents.on('console-message', (event) => {
    if (event && event.level >= 3) shellErrors.push(event.message);
  });

  console.log('[E2E] 1. Waiting for initial home page & Shell UI...');
  await waitFor(() => {
    const tab = getActiveTab();
    return tab && !tab.isLoading && tab.url.startsWith(demoServer.baseUrl);
  }, 10000, 80, 'initial home page load');

  // Verify real Browser Shell UI interaction: click Marks Portal Demo preset button -> navigates & fills editor!
  console.log('[E2E] 2. Driving real Browser Shell UI (Preset -> Inspect -> Dry-Run)...');
  await mainWindow.webContents.executeJavaScript(`
    document.querySelector('[data-panel="script"]').click();
    document.getElementById('btn-preset-marks').click();
  `);

  const marksTab = getActiveTab();
  await waitFor(() => !marksTab.isLoading && marksTab.url.includes('/portal/marks'), 10000, 80, 'marks portal load via Shell UI');

  // Click real Inspect Page button in top bar
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-inspect').click();
  `);

  await waitFor(async () => {
    const stats = await mainWindow.webContents.executeJavaScript(`
      ({
        tables: document.getElementById('stat-tables').textContent,
        inputs: Number(document.getElementById('stat-inputs').textContent),
        json: document.getElementById('blueprint-json-preview').textContent,
        originBadge: document.getElementById('url-origin-badge').textContent,
        colsText: document.getElementById('data-columns-bar').textContent,
      })
    `);
    return (
      stats.tables === '1' &&
      stats.inputs >= 20 &&
      stats.json.includes('Roll No') &&
      stats.originBadge === 'LOCAL' &&
      stats.colsText.includes('roll')
    );
  }, 8000, 80, 'Shell UI Inspect Blueprint populated');

  // Verify live control search & filter chips
  const filteredCount = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const search = document.getElementById('field-search');
      search.value = 'Save Page';
      search.dispatchEvent(new Event('input'));
      const count = document.querySelectorAll('#fields-list .item-card').length;
      search.value = '';
      search.dispatchEvent(new Event('input'));
      return count;
    })();
  `);
  assert.equal(filteredCount, 1, 'Field search should filter down to Save Page Marks button');

  // Click real Dry-Run button in Drawer
  await mainWindow.webContents.executeJavaScript(`
    document.querySelector('[data-panel="script"]').click();
    document.getElementById('btn-dry-run').click();
  `);

  const dryReportText = await waitFor(async () => {
    const txt = await mainWindow.webContents.executeJavaScript(`
      (() => {
        const el = document.getElementById('dry-run-report');
        return el && !el.classList.contains('hidden') ? el.textContent : '';
      })()
    `);
    return txt || null;
  }, 8000, 80, 'Shell UI Dry-Run report');

  assert.match(dryReportText, /20 field write\(s\)/);
  assert.match(dryReportText, /1 guarded submit/);
  // Confirm Dry-Run did NOT save anything on the server or mutate page inputs
  assert.equal(demoServer.getStudents().every((s) => s.internal === ''), true);

  // Verify Prompt Bridge output
  const preset = getDemoPreset('marks');
  const prompt = buildAiPrompt(marksTab.lastInspection.frames, {
    userData: preset.rawData,
    submitGuard: true,
    persistentMode: true,
  });
  assert.match(prompt.fullPrompt, /#marks-table/);
  assert.match(prompt.fullPrompt, /CS101/);

  // Execute Reload-Persistent Job by clicking real Execute Job button in Shell Drawer!
  console.log('[E2E] 3. Executing Reload-Persistent Job via Shell UI across 3 pages + row re-sorting...');
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-run-job').click();
  `);

  for (let pagePass = 1; pagePass <= 3; pagePass++) {
    console.log(`[E2E]    Waiting for Submit Guard on page pass #${pagePass}...`);
    const hudText = await waitFor(async () => {
      const state = await mainWindow.webContents.executeJavaScript(`
        ({
          status: document.getElementById('job-status-pill').textContent,
          confirmVisible: !document.getElementById('btn-confirm-submit').classList.contains('hidden'),
          progress: document.getElementById('job-progress-text').textContent,
        })
      `);
      const expectedMinDone = pagePass * 4;
      if (state.status !== 'SUBMIT GUARD' || !state.confirmVisible) return null;
      if (!state.progress.startsWith(`${expectedMinDone} /`)) return null;

      const text = await marksTab.view.webContents.executeJavaScript(`
        (() => {
          const host = document.getElementById('__autodom-host');
          return host && host.shadowRoot ? host.shadowRoot.textContent : '';
        })();
      `);
      return /Submit Guard Pause/.test(text) && /Confirm & Submit/.test(text) ? text : null;
    }, 15000, 60, `Shell & HUD Submit Guard page ${pagePass}`);

    assert.match(hudText, /Submit Guard Pause/);
    assert.match(hudText, /Confirm & Submit/);

    // Approve Submit Guard via real Shell UI button!
    await mainWindow.webContents.executeJavaScript(`
      document.getElementById('btn-confirm-submit').click();
    `);
    await waitFor(async () => {
      const status = await mainWindow.webContents.executeJavaScript(`
        document.getElementById('job-status-pill').textContent
      `);
      return status !== 'SUBMIT GUARD';
    }, 5000, 40, `Submit Guard acknowledged page ${pagePass}`);
  }

  console.log('[E2E] 4. Waiting for persistent job to complete all 12 students...');
  await waitFor(async () => {
    const status = await mainWindow.webContents.executeJavaScript(`
      document.getElementById('job-status-pill').textContent
    `);
    return status === 'COMPLETED';
  }, 20000, 100, 'Shell job status COMPLETED');

  const serverStudents = demoServer.getStudents();
  assert.equal(serverStudents.every((s) => s.internal !== '' && s.lab !== ''), true);
  assert.equal(serverStudents.find((s) => s.roll === 'CS101').grade, 'Distinction');
  assert.equal(serverStudents.find((s) => s.roll === 'CS112').internal, '38');

  // Test Live Pause / Resume & Emergency Kill Switch
  console.log('[E2E] 5. Testing live Pause/Resume & Emergency Kill Switch (Esc)...');
  const loopJob = jobStore.createJob({
    tabId: marksTab.id,
    url: marksTab.url,
    scopeMode: 'origin',
    script: `await autodom.setTotal(5); while (true) { await autodom.setValue('body', ''); }`.replace("setValue('body', '')", 'sleep(80)'),
    submitGuard: true,
    persistent: true,
  });
  marksTab.activeJobId = loopJob.id;
  executeTabJob(marksTab.id, loopJob.id);

  await waitFor(() => jobStore.getJob(loopJob.id)?.status === 'running', 5000, 50, 'loopJob running');
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-pause-job').click();`);
  await waitFor(() => jobStore.getJob(loopJob.id)?.status === 'paused', 5000, 50, 'loopJob paused');
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-resume-job').click();`);
  await waitFor(() => jobStore.getJob(loopJob.id)?.status === 'running', 5000, 50, 'loopJob resumed');

  // Click real STOP (Esc) button in Shell top bar
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-kill-switch').click();`);
  const stoppedJob = await waitFor(() => {
    const j = jobStore.getJob(loopJob.id);
    return j && j.status === 'stopped' ? j : null;
  }, 5000, 50, 'loopJob stopped by kill switch');
  assert.equal(stoppedJob.active, false);

  // Test Controlled SPA Form + Cross-Frame Iframe Distillation & Execution
  console.log('[E2E] 6. Testing Controlled SPA Form + Iframe Distillation & Execution...');
  const spaTab = createTab(`${demoServer.baseUrl}/portal/spa-form`, true);
  await waitFor(() => !spaTab.isLoading && spaTab.url.includes('/portal/spa-form'), 10000, 80, 'spa-form load');
  await waitFor(() => spaTab.view.webContents.mainFrame.framesInSubtree.length >= 2, 8000, 80, 'iframe attach');

  const spaInspect = await inspectTab(spaTab.id, { showXRay: false });
  assert.equal(spaInspect.frames.length, 2);
  assert.equal(spaInspect.compactBlueprint.iframes.length, 1);

  const spaPreset = getDemoPreset('spa');
  const spaJob = jobStore.createJob({
    tabId: spaTab.id,
    url: spaTab.url,
    scopeMode: 'origin_path',
    script: spaPreset.script,
    rawData: spaPreset.rawData,
    submitGuard: false,
    persistent: false,
  });
  spaTab.activeJobId = spaJob.id;
  await executeTabJob(spaTab.id, spaJob.id);

  await waitFor(() => jobStore.getJob(spaJob.id)?.status === 'completed', 8000, 80, 'spaJob complete');

  const spaDomText = await spaTab.view.webContents.executeJavaScript(`
    ({
      preview: document.getElementById('spa-state-preview').textContent,
      result: document.getElementById('spa-submit-result').textContent,
    })
  `);
  assert.match(spaDomText.preview, /Ananya Verma/);
  assert.match(spaDomText.result, /ananya\.verma@acme\.io/);

  const iframeState = await spaTab.view.webContents.mainFrame.framesInSubtree[1].executeJavaScript(`
    ({
      dept: document.getElementById('iframe-dept').value,
      code: document.getElementById('iframe-approver').value,
      approved: document.getElementById('iframe-approved').checked,
    })
  `);
  assert.deepEqual(iframeState, { dept: 'CSE', code: 'HOD-2026', approved: true });

  // Test Recipe Persistence
  console.log('[E2E] 7. Testing .autodom.json Recipe Export/Import...');
  const savedRecipe = recipeStore.saveRecipe({
    name: 'E2E Marks Recipe',
    script: preset.script,
    rawData: preset.rawData,
    persistent: true,
  });
  const exported = recipeStore.exportRecipeJson(savedRecipe.id);
  const reimported = recipeStore.importRecipeJson(exported);
  assert.equal(reimported.name, 'E2E Marks Recipe');

  // Test Password Saving, Vault Persistence & Autofill
  console.log('[E2E] 8. Testing Password Saving, Vault Persistence & Autofill...');
  const loginTab = createTab(`${demoServer.baseUrl}/portal/login`, true);
  await waitFor(() => !loginTab.isLoading && loginTab.url.includes('/portal/login'), 10000, 80, 'login portal load');
  await waitFor(
    () => loginTab.view.webContents.executeJavaScript('Boolean(globalThis.__AutoDomAutofill)'),
    5000,
    50,
    'autofill capture hook attached'
  );

  await loginTab.view.webContents.executeJavaScript(`
    document.getElementById('login-user').value = 'prof.sharma';
    document.getElementById('login-pass').value = 'AutoDom#99';
    document.getElementById('login-submit').click();
  `);

  await waitFor(
    () => !loginTab.isLoading && loginTab.url.includes('user=prof.sharma'),
    10000,
    80,
    'login POST 302 redirect'
  );

  await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(
        `!document.getElementById('save-password-bar').classList.contains('hidden')`
      ),
    8000,
    80,
    'save-password-bar visible'
  );

  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-save-pw-confirm').click();
  `);

  await waitFor(() => vaultStore.findForOrigin(demoServer.baseUrl).length === 1, 5000, 50, 'vaultStore saved');
  const savedCreds = vaultStore.findForOrigin(demoServer.baseUrl);
  assert.equal(savedCreds[0].username, 'prof.sharma');
  assert.equal(savedCreds[0].password, 'AutoDom#99');

  await loginTab.view.webContents.loadURL(`${demoServer.baseUrl}/portal/login`);
  await waitFor(() => !loginTab.isLoading && loginTab.url.endsWith('/portal/login'), 10000, 80, 'login page reload');

  const promptText = await waitFor(
    () =>
      loginTab.view.webContents.executeJavaScript(`
        (() => {
          const host = document.getElementById('__autodom-host');
          if (!host || !host.shadowRoot) return null;
          const bar = host.shadowRoot.querySelector('#autofill-layer .autofill-bar');
          return bar ? bar.textContent : null;
        })()
      `),
    8000,
    80,
    'Saved Login prompt in Shadow DOM'
  );
  assert.match(promptText, /Saved Login:/);
  assert.match(promptText, /prof\.sharma/);

  await loginTab.view.webContents.executeJavaScript(`
    document.getElementById('__autodom-host').shadowRoot.querySelector('#autofill-layer .btn-fill').click();
  `);

  const filledFields = await waitFor(
    () =>
      loginTab.view.webContents.executeJavaScript(`
        (() => {
          const u = document.getElementById('login-user')?.value;
          const p = document.getElementById('login-pass')?.value;
          return u && p ? { u, p } : null;
        })()
      `),
    5000,
    50,
    'login fields autofilled'
  );
  assert.deepEqual(filledFields, { u: 'prof.sharma', p: 'AutoDom#99' });

  // Test Fit Mobile vs Desktop Viewport Toggle & Compact 50px Chrome at 360x800 + 412x915
  console.log('[E2E] 9. Testing Compact 50px Chrome, Fit Mobile, Bottom Sheet & Immersive Mode at 360x800...');
  const mobileTab = createTab(`${demoServer.baseUrl}/portal/marks`, true);
  await waitFor(() => !mobileTab.isLoading && mobileTab.url.includes('/portal/marks'), 10000, 80, 'marks portal load for mobile check');

  async function resizeAndSync(w, h) {
    mainWindow.setContentSize(w, h);
    await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(
          `window.innerWidth === ${w} && window.innerHeight === ${h}`
        ),
      5000,
      50,
      `viewport resize ${w}x${h}`
    );
    await new Promise((r) => setTimeout(r, 150));
  }

  await resizeAndSync(360, 800);

  // Ensure sheet is collapsed to maximize viewport first
  await mainWindow.webContents.executeJavaScript(`
    if (!document.getElementById('automation-drawer').classList.contains('collapsed')) {
      document.getElementById('btn-sheet-close').click();
    }
  `);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`document.getElementById('automation-drawer').classList.contains('collapsed')`),
    4000,
    50,
    'mobile sheet collapsed'
  );

  // Open Browser Menu and tap Fit Mobile toggle
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-browser-menu').click();`);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`!document.getElementById('browser-hub').classList.contains('hidden')`),
    4000,
    50,
    'browser menu opened'
  );
  const vpRects = await mainWindow.webContents.executeJavaScript(`
    ['btn-fit-mobile', 'btn-desktop-mode'].map((id) => {
      const r = document.getElementById(id).getBoundingClientRect();
      return { id, w: Math.round(r.width), h: Math.round(r.height) };
    })
  `);
  for (const vb of vpRects) {
    assert.ok(vb.w >= 44 && vb.h >= 44, `Viewport toggle ${vb.id} too small: ${vb.w}x${vb.h}`);
  }
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-fit-mobile').click();
    document.getElementById('btn-hub-close').click();
  `);
  await waitFor(
    () => mobileTab.desktopMode === false && !mobileTab.isLoading,
    10000,
    80,
    'Fit Mobile mode enabled'
  );

  // Wait for Fit Mobile CSS injection & confirm zero horizontal overflow on portal page + intact table selector
  await waitFor(
    () => mobileTab.view.webContents.executeJavaScript(`Boolean(document.getElementById('__autodom-mobile-fit'))`),
    5000,
    50,
    '__autodom-mobile-fit injected'
  );
  const mobilePageFit = await mobileTab.view.webContents.executeJavaScript(`
    ({
      hasStyle: Boolean(document.getElementById('__autodom-mobile-fit')),
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      cellSelectorWorks: Boolean(document.querySelector('#marks-table tbody tr td')),
      viewportContent: document.querySelector('meta[name="viewport"]')?.getAttribute('content'),
    })
  `);
  assert.equal(mobilePageFit.hasStyle, true);
  assert.equal(mobilePageFit.cellSelectorWorks, true);
  assert.ok(
    mobilePageFit.scrollWidth <= mobilePageFit.innerWidth,
    `Expected Fit Mobile page scrollWidth (${mobilePageFit.scrollWidth}) <= innerWidth (${mobilePageFit.innerWidth})`
  );
  assert.match(mobilePageFit.viewportContent || '', /width=device-width/);

  // Verify Compact 50px top/bottom chrome & maximized active viewport height (>=690px out of 800px) & 44px touch targets
  const shell360 = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const hdrRect = document.getElementById('chrome-header').getBoundingClientRect();
      const barRect = document.getElementById('mobile-thumb-bar').getBoundingClientRect();
      const ids = [
        'btn-shields', 'btn-reload', 'btn-tab-switcher', 'btn-browser-menu',
        'btn-back', 'btn-forward', 'btn-new-tab', 'btn-immersive', 'btn-inspect', 'btn-kill-switch', 'btn-toggle-drawer'
      ];
      const rects = ids.map((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { id, w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
      });
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        hdrH: Math.round(hdrRect.height),
        barH: Math.round(barRect.height),
        fitActive: document.getElementById('btn-fit-mobile').classList.contains('is-active'),
        rects,
      };
    })()
  `);
  assert.equal(shell360.fitActive, true);
  assert.ok(shell360.hdrH <= 54, `Expected compact top bar <= 54px, got ${shell360.hdrH}px`);
  assert.ok(shell360.barH <= 54, `Expected compact bottom bar <= 54px, got ${shell360.barH}px`);
  assert.ok(mobileTab.view.getBounds().height >= 690, `Expected maximized page height >= 690px on 360x800, got ${mobileTab.view.getBounds().height}px`);
  assert.ok(shell360.scrollWidth <= shell360.innerWidth, `Shell 360 overflow: ${shell360.scrollWidth} > ${shell360.innerWidth}`);
  for (const b of shell360.rects) {
    assert.ok(b.w >= 44 && b.h >= 44, `Touch target ${b.id} too small at 360x800: ${b.w}x${b.h}`);
    assert.ok(b.right <= 360, `Button ${b.id} clips past 360px: right=${b.right}`);
  }

  // Test Immersive Fullscreen Page Mode (hides chrome, page gets 800px, exit pill <= 44px)
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-immersive').click();`);
  await waitFor(() => mobileTab.view.getBounds().height >= 795, 4000, 50, 'Immersive mode full 800px height');
  const exitPillInfo = await waitFor(
    () =>
      mobileTab.view.webContents.executeJavaScript(`
        (() => {
          const btn = document.getElementById('__autodom-host')?.shadowRoot?.getElementById('immersive-exit-btn');
          if (!btn) return null;
          const r = btn.getBoundingClientRect();
          return { w: Math.round(r.width), h: Math.round(r.height) };
        })()
      `),
    4000,
    50,
    'Immersive <=44px exit pill rendered'
  );
  assert.ok(exitPillInfo.w <= 44 && exitPillInfo.h <= 44, `Immersive exit pill must be <=44px, got ${exitPillInfo.w}x${exitPillInfo.h}`);
  await mobileTab.view.webContents.executeJavaScript(`
    document.getElementById('__autodom-host').shadowRoot.getElementById('immersive-exit-btn').click();
  `);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`!document.getElementById('chrome-header').classList.contains('chrome-hidden')`),
    4000,
    50,
    'Exited immersive mode cleanly'
  );

  // Test 3-Snap Bottom Sheet at 360x800: Half (45%), Peek (12%), Full (88%)
  await mainWindow.webContents.executeJavaScript(`
    document.querySelector('.dtab[data-panel="inspect"]').click();
    document.getElementById('btn-toggle-drawer').click();
  `);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`!document.getElementById('automation-drawer').classList.contains('collapsed')`),
    4000,
    50,
    'mobile sheet open at half'
  );
  await new Promise((r) => setTimeout(r, 200));

  const halfState = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const dr = document.getElementById('automation-drawer');
      const r = dr.getBoundingClientRect();
      const quick = document.getElementById('mobile-half-quick');
      const snapRects = Array.from(document.querySelectorAll('.snap-pill, #btn-peek-stop, #btn-sheet-close')).map((el) => {
        const br = el.getBoundingClientRect();
        return { txt: el.textContent.trim(), w: Math.round(br.width), h: Math.round(br.height), right: Math.round(br.right) };
      });
      return {
        snap: dr.dataset.snap,
        h: Math.round(r.height),
        quickVisible: window.getComputedStyle(quick).display !== 'none',
        hasPasteBox: window.getComputedStyle(document.getElementById('half-script-input')).display !== 'none',
        hasCopyBlueprint: window.getComputedStyle(document.getElementById('btn-half-copy-blueprint')).display !== 'none',
        snapRects,
      };
    })()
  `);
  assert.equal(halfState.snap, 'half');
  assert.ok(halfState.h >= 300 && halfState.h <= 410, `Expected Half ~45% (360px), got ${halfState.h}px`);
  assert.equal(halfState.quickVisible, true);
  assert.equal(halfState.hasPasteBox, true);
  assert.equal(halfState.hasCopyBlueprint, true);
  assert.ok(mobileTab.view.getBounds().height >= 260, `Target form page above Half sheet too small: ${mobileTab.view.getBounds().height}`);
  for (const sb of halfState.snapRects) {
    assert.ok(sb.w >= 44 && sb.h >= 44, `Sheet button "${sb.txt}" too small: ${sb.w}x${sb.h}`);
    assert.ok(sb.right <= 360, `Sheet button "${sb.txt}" clips past 360px: right=${sb.right}`);
  }

  // Snap to Peek (12%) & Full (88%)
  await mainWindow.webContents.executeJavaScript(`document.querySelector('.snap-pill[data-snap="peek"]').click();`);
  const peekState = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const dr = document.getElementById('automation-drawer');
          const h = Math.round(dr.getBoundingClientRect().height);
          if (dr.dataset.snap !== 'peek' || h > 115) return null;
          return {
            snap: dr.dataset.snap,
            h,
            headerHidden: window.getComputedStyle(document.querySelector('.drawer-header')).display === 'none',
            peekBarVisible: window.getComputedStyle(document.getElementById('sheet-peek-bar')).display !== 'none',
            stopVisible: window.getComputedStyle(document.getElementById('btn-peek-stop')).display !== 'none',
          };
        })()
      `),
    4000,
    50,
    'Peek snap ~12% (~96px)'
  );
  assert.equal(peekState.snap, 'peek');
  assert.equal(peekState.headerHidden, true);
  assert.equal(peekState.peekBarVisible, true);
  assert.equal(peekState.stopVisible, true);

  await mainWindow.webContents.executeJavaScript(`document.querySelector('.snap-pill[data-snap="full"]').click();`);
  const fullState = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const dr = document.getElementById('automation-drawer');
          const h = Math.round(dr.getBoundingClientRect().height);
          if (dr.dataset.snap !== 'full' || h < 660) return null;
          return {
            snap: dr.dataset.snap,
            h,
            tabsVisible: window.getComputedStyle(document.querySelector('.drawer-header')).display !== 'none',
          };
        })()
      `),
    4000,
    50,
    'Full snap ~88% (~704px)'
  );
  assert.equal(fullState.snap, 'full');
  assert.equal(fullState.tabsVisible, true);

  // Snap back to Half & test Tap-to-Inspect X-Ray floating pill on page
  await mainWindow.webContents.executeJavaScript(`document.querySelector('.snap-pill[data-snap="half"]').click();`);
  await new Promise((r) => setTimeout(r, 200));
  await inspectTab(mobileTab.id, { showXRay: true });
  const tappedPill = await mobileTab.view.webContents.executeJavaScript(`
    (() => {
      const host = document.getElementById('__autodom-host');
      const box = host.shadowRoot.querySelector('#xray-layer .xray-box');
      if (!box) return null;
      box.click();
      const pill = host.shadowRoot.getElementById('xray-selection-pill');
      const copyBtn = pill ? pill.querySelector('.xray-pill-btn.primary') : null;
      const pillRect = pill ? pill.getBoundingClientRect() : null;
      const btnRect = copyBtn ? copyBtn.getBoundingClientRect() : null;
      return {
        selected: box.classList.contains('is-selected'),
        label: host.shadowRoot.getElementById('xray-pill-label')?.textContent || '',
        selector: host.shadowRoot.getElementById('xray-pill-selector')?.textContent || '',
        pillRight: pillRect ? Math.round(pillRect.right) : 999,
        copyW: btnRect ? Math.round(btnRect.width) : 0,
        copyH: btnRect ? Math.round(btnRect.height) : 0,
      };
    })()
  `);
  assert.ok(tappedPill);
  assert.equal(tappedPill.selected, true);
  assert.ok(tappedPill.selector.length > 0 && tappedPill.label.length > 0);
  assert.ok(tappedPill.pillRight <= 360, `Tap-to-Inspect pill clipped past 360px: right=${tappedPill.pillRight}`);
  assert.ok(tappedPill.copyW >= 44 && tappedPill.copyH >= 44, `X-Ray pill button too small: ${tappedPill.copyW}x${tappedPill.copyH}`);

  // Switch to 412x915 mobile viewport & test Desktop Viewport + Chrome/Brave essentials
  console.log('[E2E] 10. Verifying 412x915 viewport + Desktop Viewport + Bookmarks, Find, Incognito & Reopen Tab...');
  await resizeAndSync(412, 915);
  const check412 = await mainWindow.webContents.executeJavaScript(`
    ({
      w: window.innerWidth,
      scrollW: document.documentElement.scrollWidth,
      drawerH: Math.round(document.getElementById('automation-drawer').getBoundingClientRect().height),
    })
  `);
  assert.equal(check412.w, 412);
  assert.ok(check412.scrollW <= 412);
  assert.ok(check412.drawerH >= 360 && check412.drawerH <= 460);

  // Close drawer cleanly, test Find in Page + Bookmarks + Private Tab + Reopen Closed Tab
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-sheet-close').click();`);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`document.getElementById('automation-drawer').classList.contains('collapsed')`),
    4000,
    50,
    'sheet closed at 412x915'
  );

  // Find in Page ("Aarav" appears on Marks Portal page 1)
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-browser-menu').click();
    document.getElementById('btn-menu-find').click();
  `);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`!document.getElementById('find-bar').classList.contains('hidden')`),
    3000,
    50,
    'find bar open'
  );
  await mainWindow.webContents.executeJavaScript(`
    const fi = document.getElementById('find-input');
    fi.value = 'Aarav';
    fi.dispatchEvent(new Event('input', { bubbles: true }));
  `);
  const findCountTxt = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const t = document.getElementById('find-count').textContent;
          return t.startsWith('1 /') ? t : null;
        })()
      `),
    4000,
    50,
    'find match count 1 / N'
  );
  assert.match(findCountTxt, /^1 \/ \d+/);
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-find-close').click();`);

  // Bookmark & Private Tab isolation check
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-browser-menu').click();
    document.getElementById('btn-menu-bookmark').click();
  `);
  await waitFor(() => Boolean(browserDataStore.findBookmarkByUrl(mobileTab.url)), 4000, 50, 'bookmark persisted');

  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-menu-private-tab').click();
  `);
  await waitFor(() => Boolean(getActiveTab()?.isPrivate && !getActiveTab()?.isLoading), 10000, 80, 'private tab loaded');
  const privTab = getActiveTab();
  await privTab.view.webContents.loadURL(`${demoServer.baseUrl}/portal/login?secret=incognito_check`);
  await waitFor(() => !privTab.isLoading && privTab.url.includes('incognito_check'), 10000, 80, 'private tab navigation');
  assert.equal(browserDataStore.searchHistory('incognito_check').length, 0, 'Private tab must not record history');

  // Switch back to mobileTab & toggle Desktop Viewport via menu
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-browser-menu').click();`);
  await mainWindow.webContents.executeJavaScript(`
    document.querySelector('.htab[data-hub="tabs"]').click();
  `);
  const tabCountBeforeReopen = await mainWindow.webContents.executeJavaScript(`document.getElementById('hub-tabs-list').children.length`);
  assert.ok(tabCountBeforeReopen >= 2);
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);

  // Close loginTab (non-private) then Reopen Closed Tab
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-browser-menu').click();`);
  await mainWindow.webContents.executeJavaScript(`document.querySelector('.htab[data-hub="tabs"]').click();`);
  await mainWindow.webContents.executeJavaScript(`document.querySelector('#hub-tabs-list .close-tab-hub-btn').click();`);
  await new Promise((r) => setTimeout(r, 150));

  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-browser-menu').click();
    document.getElementById('btn-menu-desktop-mode')?.click?.();
  `).catch(() => {});
  // Reopen closed tab & switch Desktop Viewport on Marks tab
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);
  await resizeAndSync(1280, 860);
  const marksSwitchOk = mobileTab.id;
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.switchTab(${JSON.stringify(marksSwitchOk)});`);
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-desktop-mode').click();`);
  await waitFor(
    () => mobileTab.desktopMode === true && !mobileTab.isLoading,
    10000,
    80,
    'Desktop Viewport mode enabled'
  );
  const desktopActiveClass = await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-desktop-mode').classList.contains('is-active')
  `);
  assert.equal(desktopActiveClass, true);

  // 11. Cookie-Aware Smart Multi-Part + Instant Streaming Downloads, Page Files Badge Parity & Blob Interception
  console.log('[E2E] 11. Testing Cookie-Aware Smart Chunking/Streaming Downloads, Page Files Parity & Blob Hook...');
  const filesTab = createTab(`${demoServer.baseUrl}/portal/files`, true);
  await waitFor(() => !filesTab.isLoading && filesTab.url.includes('/portal/files'), 10000, 80, 'files portal load');

  // Trigger client Blob CSV creation + synthetic a.click() interception
  const blobClickDiag = await filesTab.view.webContents.executeJavaScript(`
    (() => {
      try {
        const before = Boolean(window.__autodomPageFileHooksInstalled);
        document.getElementById('btn-blob-csv-export').click();
        return {
          beforeHooks: before,
          afterHooks: Boolean(window.__autodomPageFileHooksInstalled),
          cap: (window.__autodomCapturedFiles || []).length,
        };
      } catch (e) {
        return { err: e && e.message ? e.message : String(e) };
      }
    })()
  `);
  assert.ok(blobClickDiag && !blobClickDiag.err && blobClickDiag.cap > 0, 'Blob click did not capture! diag=' + JSON.stringify(blobClickDiag));

  // Verify ad container stripped cleanly from DOM inspection
  const filesInspection = await inspectTab(filesTab.id, { showXRay: false });
  const inspText = JSON.stringify(filesInspection.compactBlueprint);
  assert.ok(!inspText.includes('doubleclick.net'), 'Ad link must be stripped from clean DOM blueprint');

  // Verify Browser Menu Page Files badge strictly equals rendered Page Files list (links + dynamic button + blob)
  const pfBadgeCount = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const t = document.getElementById('menu-page-files-badge')?.textContent || '0';
          const n = parseInt(t, 10) || 0;
          return n >= 10 ? n : null;
        })()
      `),
    6000,
    80,
    'Page Files menu badge >= 10'
  );
  assert.ok(pfBadgeCount >= 10);

  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-browser-menu').click();
    document.getElementById('btn-menu-page-files').click();
  `);
  const pfUi = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const cards = Array.from(document.querySelectorAll('#pf-list .item-card'));
          const badge = parseInt(document.getElementById('hub-page-files-badge')?.textContent || '0', 10) || 0;
          const menuBadge = parseInt(document.getElementById('menu-page-files-badge')?.textContent || '0', 10) || 0;
          if (cards.length < 10 || cards.length !== badge || badge !== menuBadge) return null;
          return {
            count: cards.length,
            badge,
            hasAllBtn: Boolean(document.getElementById('btn-pf-download-all')),
            hasBlob: cards.some((c) => c.textContent.includes('client-export.csv')),
            hasDynamicBtn: cards.some((c) => c.textContent.includes('dynamic-export')),
            titles: cards.map((c) => c.textContent.replace(/\\s+/g, ' ').trim()),
          };
        })()
      `),
    5000,
    60,
    'Page Files list strictly matches badge count'
  );
  assert.equal(pfUi.count, pfUi.badge);
  assert.equal(pfUi.hasAllBtn, true);
  assert.equal(pfUi.hasBlob, true);
  assert.equal(pfUi.hasDynamicBtn, true);

  // Trigger >2MB large-archive.zip via Page Files UI -> 4-6 parallel range chunks
  await mainWindow.webContents.executeJavaScript(`
    (() => {
      const cards = Array.from(document.querySelectorAll('#pf-list .item-card'));
      const zipCard = cards.find((c) => c.textContent.includes('large-archive.zip'));
      if (zipCard) zipCard.querySelector('.pf-one-dl-btn').click();
    })();
  `);
  const largeDl = await waitFor(
    () => {
      const list = browserDataStore.listDownloads();
      return list.find((d) => d.state === 'completed' && d.filename.includes('large-archive'));
    },
    10000,
    80,
    'authenticated >2MB ZIP multi-part download completed'
  );
  assert.equal(largeDl.acceptRanges, true);
  assert.ok(largeDl.partsCount >= 4 && largeDl.partsCount <= 6, `Expected 4-6 parts for >2MB ZIP, got ${largeDl.partsCount}`);
  assert.equal(largeDl.totalBytes, 2400 * 1024);
  assert.equal(fs.existsSync(largeDl.savePath), true);

  // Verify Downloads sheet shows progress bar, 4x parts pill, Open & Share controls
  const dlCardUi = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const card = document.querySelector('#dl-list .item-card');
          if (!card) return null;
          const bar = card.querySelector('.dl-progress-fill');
          const openBtn = card.querySelector('.open-dl-btn');
          const shareBtn = card.querySelector('.share-dl-btn');
          const parts = card.querySelector('.dl-parts-pill')?.textContent || '';
          if (!bar || !openBtn || !shareBtn || !/[456]x/.test(parts)) return null;
          return { width: bar.style.width, parts };
        })()
      `),
    5000,
    60,
    'Downloads sheet card UI'
  );
  assert.equal(dlCardUi.width, '100%');

  // Verify dynamic ERP endpoint (HEAD 405, no Accept-Ranges) streams immediately in 1 single connection with Cookie auth
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-dl-page-files').click();`);
  await mainWindow.webContents.executeJavaScript(`
    (() => {
      const cards = Array.from(document.querySelectorAll('#pf-list .item-card'));
      const dynCard = cards.find((c) => c.textContent.includes('dynamic-export'));
      if (dynCard) dynCard.querySelector('.pf-one-dl-btn').click();
    })();
  `);
  const dynDl = await waitFor(
    () => browserDataStore.listDownloads().find((d) => d.state === 'completed' && d.filename.includes('dynamic-marksheet')),
    10000,
    80,
    'dynamic ERP PDF instant single-stream completed'
  );
  assert.equal(dynDl.partsCount, 1);
  assert.equal(fs.existsSync(dynDl.savePath), true);

  // Also test Download All button (queues all page files non-blocking and switches to Downloads)
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-dl-page-files').click();`);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`!document.getElementById('btn-pf-download-all').disabled`),
    3000,
    50,
    'Download All button enabled'
  );
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-pf-download-all').click();`);
  await waitFor(
    () => {
      const list = browserDataStore.listDownloads();
      return (
        list.some((d) => d.state === 'completed' && d.filename.includes('handbook.docx')) &&
        list.some((d) => d.state === 'completed' && d.filename.includes('bundle.zip')) &&
        list.filter((d) => d.state === 'completed' && d.filename.includes('client-export')).length >= 2
      );
    },
    12000,
    80,
    'Download All saved queued portal docs and blob CSV'
  );
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);

  // Also test WebView <a download> click interception via sess.on('will-download')
  await filesTab.view.webContents.executeJavaScript(`
    document.querySelector('a[href="/files/grades.xlsx"]').click();
  `);
  const webviewInterceptedDl = await waitFor(
    () => {
      const list = browserDataStore.listDownloads();
      return list.find((d) => d.state === 'completed' && d.filename.includes('grades'));
    },
    10000,
    80,
    'WebView will-download intercepted grades.xlsx completed'
  );
  assert.equal(webviewInterceptedDl.partsCount, 1);
  assert.equal(fs.existsSync(webviewInterceptedDl.savePath), true);

  // 12. Verify Wide Table, Sticky Footer & Floating Pill Non-Overlap at 360x800 and 412x915
  console.log('[E2E] 12. Verifying Wide Table, Sticky Footer & Non-Overlapping Controls on 360x800 and 412x915...');
  const wideTab = createTab(`${demoServer.baseUrl}/portal/mobile-wide`, true, { desktopMode: false });
  await resizeAndSync(360, 800);
  await waitFor(() => !wideTab.isLoading && wideTab.url.includes('/portal/mobile-wide'), 10000, 80, 'wide portal load');
  await waitFor(
    () => wideTab.view.webContents.executeJavaScript(`Boolean(document.getElementById('__autodom-mobile-fit'))`),
    5000,
    60,
    'Fit Mobile injected on wide portal'
  );

  // Enter Immersive Mode so floating exit pill renders alongside fixed header (#meu-header-menu) & fixed footer (#gn-footer)
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-immersive').click();`);
  await waitFor(() => wideTab.view.getBounds().height >= 795, 4000, 50, 'wideTab immersive height >= 795 at 360x800');
  let lastDiag360 = null;
  const layout360 = await waitFor(
    async () => {
      const val = await wideTab.view.webContents.executeJavaScript(`
        (() => {
          const pill = document.getElementById('__autodom-host')?.shadowRoot?.getElementById('immersive-exit-btn');
          const menu = document.getElementById('meu-header-menu');
          const ftr = document.getElementById('gn-footer');
          const wrap = document.querySelector('.page-wrapper');
          const card = document.getElementById('wide-table-card');
          const tbl = document.getElementById('wide-portal-table');
          if (!pill || !menu || !ftr || !wrap || !card || !tbl) {
            return { __pending: true, reason: 'missing', hasPill: Boolean(pill), hasCard: Boolean(card) };
          }
          if (card.getAttribute('data-autodom-fit') !== 'table-scroll') {
            return {
              __pending: true,
              reason: 'fit-attr',
              fitAttr: card.getAttribute('data-autodom-fit'),
              wrapAttr: wrap.getAttribute('data-autodom-fit'),
              vw: window.innerWidth,
              tblScrollW: tbl.scrollWidth,
              tblRectW: Math.round(tbl.getBoundingClientRect().width),
            };
          }
          const pr = pill.getBoundingClientRect();
          const mr = menu.getBoundingClientRect();
          const fr = ftr.getBoundingClientRect();
          const br = document.body.getBoundingClientRect();
          const wr = wrap.getBoundingClientRect();
          return {
            innerW: window.innerWidth,
            docClientW: document.documentElement.clientWidth,
            docScrollW: document.documentElement.scrollWidth,
            bodyW: Math.round(br.width),
            wrapW: Math.round(wr.width),
            bodyPadBottom: Math.round(parseFloat(getComputedStyle(document.body).paddingBottom) || 0),
            cardFitAttr: card.getAttribute('data-autodom-fit'),
            cardClientW: Math.round(card.clientWidth),
            cardScrollW: Math.round(card.scrollWidth),
            pillTop: Math.round(pr.top),
            pillBottom: Math.round(pr.bottom),
            menuBottom: Math.round(mr.bottom),
            footerTop: Math.round(fr.top),
          };
        })()
      `);
      if (val && val.__pending) {
        lastDiag360 = val;
        return null;
      }
      return val;
    },
    4000,
    60,
    `360x800 wide layout metrics (${JSON.stringify(lastDiag360)})`
  ).catch((err) => {
    throw new Error(`${err.message} | lastDiag=${JSON.stringify(lastDiag360)}`);
  });
  assert.ok(layout360.docClientW >= 340 && layout360.docClientW <= 360, `Expected full viewport width, got ${layout360.docClientW}`);
  assert.equal(layout360.bodyW, layout360.docClientW, `Expected body width (${layout360.bodyW}) to fill 100% of ${layout360.docClientW} (no right strip)`);
  assert.equal(layout360.wrapW, layout360.docClientW, `Expected wrapper width (${layout360.wrapW}) to fill 100% of ${layout360.docClientW}`);
  assert.ok(layout360.docScrollW <= layout360.docClientW, `Outer document overflows horizontally: ${layout360.docScrollW} > ${layout360.docClientW}`);
  assert.equal(layout360.cardFitAttr, 'table-scroll');
  assert.ok(layout360.cardScrollW >= 800 && layout360.cardClientW <= layout360.docClientW, 'Wide table must scroll smoothly inside card');
  assert.ok(layout360.bodyPadBottom >= 50, `Expected body bottom padding >= 50px for fixed footer, got ${layout360.bodyPadBottom}px`);
  assert.ok(layout360.pillTop > layout360.menuBottom, `Floating pill (${layout360.pillTop}) overlapped top header (${layout360.menuBottom})`);
  assert.ok(layout360.pillBottom <= layout360.footerTop, `Floating pill (${layout360.pillBottom}) overlapped fixed footer (${layout360.footerTop})`);

  // Exit Immersive smoothly & verify bounds restore
  await wideTab.view.webContents.executeJavaScript(`
    document.getElementById('__autodom-host').shadowRoot.getElementById('immersive-exit-btn').click();
  `);
  await waitFor(
    () => !wideTab.isLoading && wideTab.view.getBounds().height <= 715 && wideTab.view.getBounds().height >= 680,
    4000,
    50,
    '360x800 bounds restored smoothly'
  );

  // Repeat at 412x915 portrait phone viewport + verify AutoDOM Inspect still captures wide table fields
  await resizeAndSync(412, 915);
  let lastDiag412 = null;
  await waitFor(
    async () => {
      const v = await wideTab.view.webContents.executeJavaScript(
        `({ vw: window.innerWidth, cw: document.documentElement.clientWidth, sw: document.documentElement.scrollWidth, bw: Math.round(document.body.getBoundingClientRect().width), fit: document.getElementById('wide-table-card')?.getAttribute('data-autodom-fit') })`
      );
      lastDiag412 = v;
      return v.vw === 412 && v.sw <= v.cw && v.bw === v.cw && v.fit === 'table-scroll';
    },
    4000,
    60,
    '412x915 full width zero overflow'
  ).catch((err) => {
    throw new Error(`${err.message} | lastDiag412=${JSON.stringify(lastDiag412)}`);
  });
  const inspWide = await inspectTab(wideTab.id, { showXRay: false });
  assert.ok(inspWide.frames[0].fields.some((f) => String(f.name || '').startsWith('wide_')));
  assert.ok(inspWide.compactBlueprint.tables.some((t) => t.selector && t.selector.includes('wide-portal-table')));

  // 13. Verify Full-Height Rendering (Zero Half-Screen Clamp) on History, Bookmarks, Downloads, Page Files, Shields, Saved Logins & Start Page
  console.log('[E2E] 13. Verifying Full-Height Rendering on History, Bookmarks, Downloads, Page Files, Shields, Saved Logins & Start Page...');
  for (let i = 1; i <= 16; i++) {
    browserDataStore.recordVisit({ url: `https://portal.example.edu/page-${i}`, title: `Portal Page ${i}`, isPrivate: false });
    browserDataStore.addBookmark({ url: `https://portal.example.edu/bm-${i}`, title: `Bookmark ${i}`, folder: 'Portals' });
  }
  await resizeAndSync(360, 800);

  for (const [hubTab, listId] of [
    ['history', 'hist-list'],
    ['bookmarks', 'bm-list'],
    ['downloads', 'dl-list'],
    ['page-files', 'pf-list'],
    ['shields', ''],
  ]) {
    await mainWindow.webContents.executeJavaScript(`
      document.getElementById('btn-browser-menu').click();
      document.querySelector('.htab[data-hub="${hubTab}"]').click();
    `);
    const hubMetrics = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const hub = document.getElementById('browser-hub');
            const body = hub.querySelector('.hub-body');
            if (hub.classList.contains('hidden')) return null;
            const hr = hub.getBoundingClientRect();
            const br = body.getBoundingClientRect();
            const listEl = ${listId ? `document.getElementById('${listId}')` : 'null'};
            const cs = listEl ? getComputedStyle(listEl) : null;
            return {
              hubH: Math.round(hr.height),
              bodyBottom: Math.round(br.bottom),
              listMaxH: cs ? cs.maxHeight : 'none',
              listH: listEl ? Math.round(listEl.getBoundingClientRect().height) : 0,
            };
          })()
        `),
      4000,
      50,
      `hub ${hubTab} full-height layout`
    );
    assert.ok(hubMetrics.hubH >= 795, `Expected ${hubTab} hub height >= 795, got ${hubMetrics.hubH}`);
    assert.ok(hubMetrics.bodyBottom >= 790, `Expected ${hubTab} body bottom >= 790, got ${hubMetrics.bodyBottom}`);
    assert.equal(hubMetrics.listMaxH, 'none', `List #${listId} must not be capped (found max-height: ${hubMetrics.listMaxH})`);
    if (hubTab === 'history' || hubTab === 'bookmarks') {
      assert.ok(hubMetrics.listH > 400, `Expected #${listId} height > 400 with 16 items (was capped at ~220px), got ${hubMetrics.listH}`);
    }
  }

  // Verify Saved Logins opens full-height on mobile from Menu & list is uncapped
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-menu-passwords').click();`);
  const loginsMetrics = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const dr = document.getElementById('automation-drawer');
          const pl = document.getElementById('panel-logins');
          const vl = document.getElementById('vault-list');
          if (dr.classList.contains('collapsed') || !pl.classList.contains('active')) return null;
          return {
            snap: dr.dataset.snap,
            drawerH: Math.round(dr.getBoundingClientRect().height),
            vaultMaxH: getComputedStyle(vl).maxHeight,
          };
        })()
      `),
    4000,
    50,
    'Saved Logins full-height layout'
  );
  assert.equal(loginsMetrics.snap, 'full');
  assert.ok(loginsMetrics.drawerH >= 790, `Expected Saved Logins drawer height >= 790 at 360x800, got ${loginsMetrics.drawerH}`);
  assert.equal(loginsMetrics.vaultMaxH, 'none', 'Vault list must not be capped inside full drawer');
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-sheet-close').click();`);

  // Verify Start Page spans full 100dvh at 360x800, 412x915, and Desktop 1440x920 (and History/Hub scrolls full height on 412x915 & Desktop)
  const homeTab = createTab(demoServer.baseUrl, true);
  await waitFor(() => !homeTab.isLoading && homeTab.url.startsWith(demoServer.baseUrl), 10000, 80, 'Start Page load');
  for (const [vw, vh] of [[360, 800], [412, 915], [1440, 920]]) {
    await resizeAndSync(vw, vh);
    const startMetrics = await waitFor(
      async () => {
        const m = await homeTab.view.webContents.executeJavaScript(`
          ({
            bodyH: Math.round(document.body.getBoundingClientRect().height),
            viewH: window.innerHeight,
            viewW: window.innerWidth,
          })
        `);
        return m.viewW === vw ? m : null;
      },
      4000,
      50,
      `Start Page full viewport ${vw}x${vh}`
    );
    assert.ok(startMetrics.bodyH >= startMetrics.viewH - 2, `Start Page at ${vw}x${vh} should span full viewport height (${startMetrics.bodyH} vs ${startMetrics.viewH})`);

    await mainWindow.webContents.executeJavaScript(`
      document.getElementById('btn-browser-menu').click();
      document.querySelector('.htab[data-hub="history"]').click();
    `);
    const hCheck = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const hub = document.getElementById('browser-hub');
            const body = hub.querySelector('.hub-body');
            if (hub.classList.contains('hidden')) return null;
            return {
              hubH: Math.round(hub.getBoundingClientRect().height),
              bodyBottom: Math.round(body.getBoundingClientRect().bottom),
              listMaxH: getComputedStyle(document.getElementById('hist-list')).maxHeight,
            };
          })()
        `),
      3000,
      50,
      `History full height at ${vw}x${vh}`
    );
    assert.ok(hCheck.hubH >= vh - 5, `History hub should span ${vh}px at ${vw}x${vh}, got ${hCheck.hubH}`);
    assert.ok(hCheck.bodyBottom >= vh - 10, `History body bottom should reach ~${vh}px at ${vw}x${vh}, got ${hCheck.bodyBottom}`);
    assert.equal(hCheck.listMaxH, 'none');
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);
  }

  console.log('[E2E] 14. Verifying clean History, Page Files formatting, zero containers, Saved Scripts 1-click Run, Adaptive Injected UI & Session Restore...');
  // Zero unused container controls
  const containerNodesCount = await mainWindow.webContents.executeJavaScript(`
    document.querySelectorAll('#sel-tab-container, #btn-hub-container-tab, #btn-shield-open-work').length
  `);
  assert.equal(containerNodesCount, 0, 'Unused container controls must be removed from UI');

  // Localhost/start URLs must not pollute History
  assert.equal(browserDataStore.searchHistory('127.0.0.1').length, 0, 'Loopback test server URLs must not appear in History');

  // History clean layout & click-to-navigate feedback
  browserDataStore.recordVisit({ url: `${filesTab.url.replace(/^http:\/\/127\.0\.0\.1:\d+/, 'https://erp.example.edu')}`, title: 'ERP Records Portal', isPrivate: false });
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-browser-menu').click();
    document.querySelector('.htab[data-hub="history"]').click();
  `);
  const histCheck = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const cards = document.querySelectorAll('#hist-list .item-card.clickable-card');
          if (!cards.length) return null;
          const sub = cards[0].querySelector('.hist-sub')?.textContent || '';
          return { count: cards.length, sub };
        })()
      `),
    4000,
    50,
    'clean history card rendered'
  );
  assert.ok(histCheck.count >= 1);
  assert.match(histCheck.sub, /erp\.example\.edu/);
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);

  // Page Files hides raw data:/blob: URI walls cleanly
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.switchTab(${JSON.stringify(filesTab.id)});`);
  await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-browser-menu').click();
    document.getElementById('btn-menu-page-files').click();
  `);
  const pfCleanSub = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const subs = Array.from(document.querySelectorAll('#pf-list .pf-sub-ellipsis')).map((el) => el.textContent || '');
          return subs.length ? subs : null;
        })()
      `),
    4000,
    50,
    'clean page files list'
  );
  assert.ok(pfCleanSub.every((s) => !s.includes('base64,') && !s.startsWith('data:text/')), `Raw data URI should never appear in Page Files UI: ${JSON.stringify(pfCleanSub)}`);
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);

  // Saved Scripts: Save -> Toggle Auto-Resume -> Edit -> 1-Click Run
  await mainWindow.webContents.executeJavaScript(`
    if (document.getElementById('automation-drawer').classList.contains('collapsed')) {
      document.getElementById('btn-toggle-drawer').click();
    }
    document.getElementById('script-input').value = 'await autodom.log("Saved 1-click executed");';
    document.getElementById('data-input').value = '';
    document.querySelector('[data-panel="recipes"]').click();
    document.getElementById('recipe-name').value = 'Quick Script Test';
    document.getElementById('btn-save-recipe').click();
  `);
  await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        document.querySelectorAll('#recipes-list .run-btn').length > 0
      `),
    4000,
    50,
    'Saved script card rendered'
  );
  // Toggle persistent ON/OFF directly on card, then click 1-click Run
  await mainWindow.webContents.executeJavaScript(`
    document.querySelector('#recipes-list .persist-toggle-pill').click();
  `);
  await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        document.querySelector('#recipes-list .persist-toggle-pill')?.classList.contains('on')
      `),
    3000,
    50,
    'Auto-Resume toggled directly on saved script card'
  );
  await mainWindow.webContents.executeJavaScript(`
    document.querySelector('#recipes-list .run-btn').click();
  `);
  await waitFor(
    () => (jobStore.listJobs()[0]?.logs || []).some((l) => l.message.includes('Saved 1-click executed')),
    5000,
    50,
    '1-click Run executed saved script'
  );

  // Adaptive Layout for Injected JS Fixed Floating Panel inside active tab
  await filesTab.view.webContents.executeJavaScript(`
    (() => {
      const box = document.createElement('div');
      box.id = 'e2e-injected-panel';
      box.style.cssText = 'position:fixed;bottom:10px;left:12px;right:12px;height:64px;background:#fff;z-index:9999;';
      const btn = document.createElement('button');
      btn.textContent = 'Injected Action';
      box.appendChild(btn);
      document.body.appendChild(box);
      return true;
    })();
  `);
  const adapted = await waitFor(
    async () => {
      const st = await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`);
      return st.activeTab && st.activeTab.hasInjectedBottomUi ? st.activeTab : null;
    },
    4000,
    60,
    'Adaptive layout detected injected JS bottom panel'
  );
  assert.equal(adapted.hasInjectedBottomUi, true);

  // Session persistence writes non-private tabs & scroll state to autodom-session.json
  const sessionFile = path.join(app.getPath('userData'), 'autodom-session.json');
  assert.ok(fs.existsSync(sessionFile), 'autodom-session.json must exist on disk');
  const savedSessJson = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
  assert.ok(Array.isArray(savedSessJson.tabs) && savedSessJson.tabs.length >= 1);
  assert.equal(savedSessJson.tabs.some((t) => String(t.url).includes('incognito_check')), false, 'Private tab must never be persisted to session');

  console.log('[E2E] 15. Verifying Hide Distracting Element, Force Dark/AMOLED, Swipe Tab Switch, Clean Fullscreen & Tab Sleep Checkpoint Safety...');
  const uxTab = createTab(`${demoServer.baseUrl}/portal/marks`, true);
  await waitFor(() => !uxTab.isLoading && uxTab.url.includes('/portal/marks'), 10000, 80, 'uxTab loaded');

  // A. Hide Distracting Element + Reload persistence + Restore
  await uxTab.view.webContents.executeJavaScript(`
    (() => {
      const b = document.createElement('div');
      b.id = 'e2e-annoying-overlay';
      b.style.cssText = 'position:fixed;top:0;left:0;right:0;height:80px;background:#f00;z-index:5000;';
      b.textContent = 'Blocking Promo Banner';
      document.body.appendChild(b);
      return true;
    })();
  `);
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.toggleDistractionPicker(true);`);
  await waitFor(
    () =>
      uxTab.view.webContents.executeJavaScript(
        `Boolean(document.getElementById('__autodom-host')?.shadowRoot?.getElementById('zap-picker-bar'))`
      ),
    4000,
    50,
    'Distraction Picker rendered'
  );
  await uxTab.view.webContents.executeJavaScript(`
    document.getElementById('e2e-annoying-overlay').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    document.getElementById('__autodom-host').shadowRoot.querySelector('#zap-picker-bar .xray-pill-btn.primary').click();
  `);
  await waitFor(
    async () => {
      const disp = await uxTab.view.webContents.executeJavaScript(`getComputedStyle(document.getElementById('e2e-annoying-overlay')).display`);
      const st = await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`);
      return disp === 'none' && (st.activeTab?.hiddenCount || 0) >= 1;
    },
    4000,
    50,
    'Element hidden in session'
  );
  // Restore clears hidden selectors cleanly
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.clearHiddenElements();`);
  await waitFor(
    async () => {
      const disp = await uxTab.view.webContents.executeJavaScript(`getComputedStyle(document.getElementById('e2e-annoying-overlay')).display`);
      const st = await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`);
      return disp !== 'none' && (st.activeTab?.hiddenCount || 0) === 0;
    },
    4000,
    50,
    'Hidden element restored'
  );

  // B. End-to-End Dark / AMOLED Mode (Webpage + Shell UI + Start Page + Per-Site Override)
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.setDarkMode('amoled');`);
  const amoledMetrics = await waitFor(
    async () => {
      const pageDark = await uxTab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark')`);
      const shell = await mainWindow.webContents.executeJavaScript(`
        (() => ({
          theme: document.documentElement.getAttribute('data-theme'),
          bodyBg: getComputedStyle(document.body).backgroundColor,
          headerBg: getComputedStyle(document.getElementById('chrome-header')).backgroundColor,
          drawerBg: getComputedStyle(document.getElementById('automation-drawer')).backgroundColor,
          menuText: document.getElementById('btn-menu-dark-mode')?.textContent || '',
        }))()
      `);
      const st = await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`);
      if (pageDark === 'amoled' && shell.theme === 'amoled' && st.appTheme === 'amoled' && st.activeTab?.darkMode === 'amoled') {
        return { pageDark, shell, st };
      }
      return null;
    },
    4000,
    50,
    'AMOLED dark mode applied to webpage and entire app shell'
  );
  assert.equal(amoledMetrics.shell.bodyBg, 'rgb(0, 0, 0)', 'Shell body background must be pure AMOLED black');
  assert.equal(amoledMetrics.shell.headerBg, 'rgb(0, 0, 0)', 'Shell chrome header must be pure AMOLED black');
  assert.equal(amoledMetrics.shell.drawerBg, 'rgb(0, 0, 0)', 'Shell drawer must be pure AMOLED black');
  assert.match(amoledMetrics.shell.menuText, /AMOLED/);

  // Start Page renders natively in AMOLED without invert filter
  const { pathToFileURL } = require('url');
  const startFileUrl = pathToFileURL(path.join(__dirname, '../src/renderer/start.html')).href;
  const startDarkTab = createTab(startFileUrl, true);
  await waitFor(() => !startDarkTab.isLoading && getActiveTab().id === startDarkTab.id, 6000, 50, 'Start Page loaded in AMOLED mode');
  const startThemeCheck = await waitFor(
    async () => {
      const m = await startDarkTab.view.webContents.executeJavaScript(`
        ({
          theme: document.documentElement.getAttribute('data-theme'),
          darkInvert: document.documentElement.getAttribute('data-autodom-dark'),
          bodyBg: getComputedStyle(document.body).backgroundColor,
        })
      `);
      return m.theme === 'amoled' ? m : null;
    },
    4000,
    50,
    'Start Page native AMOLED theme active'
  );
  assert.equal(startThemeCheck.darkInvert, null, 'Start Page should use native CSS theme without invert filter');
  assert.equal(startThemeCheck.bodyBg, 'rgb(0, 0, 0)', 'Start Page background must be pure AMOLED black');

  // Switch back to uxTab, close helper start tab, test Soft Dark + per-site override keeping shell dark
  switchTab(uxTab.id);
  await waitFor(() => getActiveTab().id === uxTab.id, 3000, 50, 'Switched back to uxTab');
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.closeTab(${JSON.stringify(startDarkTab.id)});`);
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.setDarkMode('dark');`);
  await waitFor(
    async () => {
      const pageDark = await uxTab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark')`);
      const shellTheme = await mainWindow.webContents.executeJavaScript(`document.documentElement.getAttribute('data-theme')`);
      return pageDark === 'dark' && shellTheme === 'dark';
    },
    4000,
    50,
    'Soft Dark mode applied across app and webpage'
  );
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.setShields(${JSON.stringify(uxTab.url)}, { darkMode: 'off' });`);
  await waitFor(
    async () => {
      const pageDark = await uxTab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark')`);
      const shellTheme = await mainWindow.webContents.executeJavaScript(`document.documentElement.getAttribute('data-theme')`);
      return pageDark === null && shellTheme === 'dark';
    },
    4000,
    50,
    'Per-site override disables page invert while preserving dark app shell'
  );

  // Restore full Light mode cleanly
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.setDarkMode('off');`);
  await waitFor(
    async () => {
      const attr = await uxTab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark')`);
      const shellTheme = await mainWindow.webContents.executeJavaScript(`document.documentElement.getAttribute('data-theme')`);
      return attr === null && shellTheme === null;
    },
    3000,
    50,
    'Force dark and app theme restored to Light'
  );

  // C. Swipe-to-Switch Tabs & Clean Fullscreen
  const secondTab = createTab(`${demoServer.baseUrl}/`, true);
  await waitFor(() => !secondTab.isLoading && getActiveTab().id === secondTab.id, 6000, 50, 'secondTab active');
  await mainWindow.webContents.executeJavaScript(`
    (() => {
      const bar = document.getElementById('chrome-header');
      const startTouch = new Touch({ identifier: 1, target: bar, clientX: 40, clientY: 20 });
      const endTouch = new Touch({ identifier: 1, target: bar, clientX: 190, clientY: 22 });
      bar.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, changedTouches: [startTouch], touches: [startTouch] }));
      bar.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, changedTouches: [endTouch], touches: [] }));
    })();
  `);
  await waitFor(() => getActiveTab().id === uxTab.id, 4000, 50, 'Swipe right switched to previous tab');
  await new Promise((r) => setTimeout(r, 360));

  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-immersive').click();`);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`document.getElementById('chrome-header').classList.contains('chrome-hidden')`),
    4000,
    50,
    'Immersive fullscreen hid chrome cleanly'
  );
  await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.setImmersive(false);`);
  await waitFor(
    () => mainWindow.webContents.executeJavaScript(`!document.getElementById('chrome-header').classList.contains('chrome-hidden')`),
    4000,
    50,
    'Exited immersive cleanly'
  );

  // D. Tab Sleep & Checkpoint Safety
  const guardedJob = jobStore.createJob({
    tabId: uxTab.id,
    url: uxTab.url,
    scopeMode: 'exact',
    script: 'await autodom.log("cp");',
    persistent: true,
  });
  uxTab.activeJobId = guardedJob.id;
  jobStore.markCompleted(guardedJob.id, 'CS101', { row: 1 });
  jobStore.setStatus(guardedJob.id, 'running', { active: true, currentStep: 'Running batch' });

  // Switch away while uxTab has active running job -> MUST NOT sleep
  switchTab(secondTab.id);
  const blockedSleep = sleepTab(uxTab.id);
  assert.equal(blockedSleep, false, 'Background tab with running job MUST NOT sleep');
  assert.equal(getTabById(uxTab.id).isSleeping, false);

  // Pause job at checkpoint -> idle background tab CAN sleep without losing checkpoint, and wakes cleanly
  jobStore.setStatus(guardedJob.id, 'paused', { active: true, currentStep: 'Paused at checkpoint' });
  const sleptIds = sleepIdleTabs(0);
  assert.ok(Array.isArray(sleptIds) && sleptIds.includes(uxTab.id), 'Idle background tab with paused checkpoint should sleep');
  assert.equal(getTabById(uxTab.id).isSleeping, true);
  assert.equal(getTabById(uxTab.id).view, null);
  const cpBeforeWake = jobStore.getJob(guardedJob.id);
  assert.equal(cpBeforeWake.status, 'paused');
  assert.deepEqual(cpBeforeWake.completedKeys, ['CS101']);

  // Switching back to uxTab wakes it cleanly with checkpoint intact
  switchTab(uxTab.id);
  await waitFor(
    () => {
      const t = getTabById(uxTab.id);
      return t && !t.isSleeping && t.view !== null && !t.isLoading;
    },
    10000,
    80,
    'Sleeping tab woke on switch'
  );
  assert.equal(getTabById(uxTab.id).activeJobId, guardedJob.id);
  assert.deepEqual(jobStore.getJob(guardedJob.id).completedKeys, ['CS101']);

  console.log('[E2E] 16. Verifying Shield deduplication, Page/Download thumbnails, Bookmark groups, intent:// fallback & HTML5 fullscreen...');
  const MINI_PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  let s16Base = '';
  const stage16Server = http.createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/gallery.png' || pathname === '/thumb.png') {
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': String(MINI_PNG.length),
      });
      res.end(MINI_PNG);
      return;
    }
    if (pathname === '/clip.mp4') {
      const stubMp4 = Buffer.from('00000018667479706d703432', 'hex');
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': String(stubMp4.length),
      });
      res.end(stubMp4);
      return;
    }
    if (pathname === '/intent-landed') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html><head><title>Intent Landed</title></head><body><h1>Fallback Reached</h1></body></html>');
      return;
    }
    if (pathname === '/video-fs') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(`<!DOCTYPE html><html><head><title>Video FS</title></head><body>
        <video id="fs-vid" style="max-width:100%" poster="/thumb.png" src="/clip.mp4"></video>
        <button id="go-fs" onclick="document.getElementById('fs-vid').requestFullscreen()">FS</button>
      </body></html>`);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    const intentHref = `intent://watch?v=99#Intent;scheme=https;package=com.missing.app;S.browser_fallback_url=${encodeURIComponent(`${s16Base}/intent-landed`)};end`;
    res.end(`<!DOCTYPE html><html><head><title>Media &amp; Shields</title></head><body>
      <img src="/gallery.png" width="120" height="80" alt="Gallery Image" />
      <video src="/clip.mp4" poster="/thumb.png" width="160" height="90"></video>
      <a id="intent-fb-link" href="${intentHref}">Open App</a>
      <script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?cb=1"></script>
      <script src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?cb=2"></script>
      <img src="https://www.google-analytics.com/collect?t=1" width="1" height="1" />
      <img src="https://www.google-analytics.com/collect?t=2" width="1" height="1" />
    </body></html>`);
  });

  await new Promise((r) => stage16Server.listen(0, '127.0.0.1', r));
  s16Base = `http://127.0.0.1:${stage16Server.address().port}`;
  try {
    const s16Tab = createTab(`${s16Base}/media-and-trackers`, true);
    await waitFor(() => !s16Tab.isLoading && getActiveTab().id === s16Tab.id, 10000, 60, 'stage16 media page loaded');

    // Trigger duplicate blocked telemetry hits with varying query params (Shorts polling scenario)
    await s16Tab.view.webContents.executeJavaScript(`
      fetch('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?cb=999').catch(() => {});
      fetch('https://www.google-analytics.com/collect?t=999').catch(() => {});
    `);
    await new Promise((r) => setTimeout(r, 200));

    assert.equal(getTabById(s16Tab.id).blockedCount, 2, 'Duplicate blocked tracker hits must deduplicate to 2 unique paths');
    const shieldBadgeText = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const b = document.getElementById('shields-count-badge');
            return b && !b.classList.contains('hidden') ? b.textContent.trim() : null;
          })()
        `),
      4000,
      50,
      'Shield count badge shows 2'
    );
    assert.equal(shieldBadgeText, '2');

    // Open Page Files & verify image/video thumbnails load cleanly
    await mainWindow.webContents.executeJavaScript(`
      document.getElementById('btn-browser-menu').click();
      document.getElementById('btn-menu-page-files').click();
    `);
    const pfThumbs = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const imgs = Array.from(document.querySelectorAll('#pf-list img.media-thumb-img'));
            const loaded = imgs.filter((im) => !im.classList.contains('hidden') && im.complete && im.naturalWidth > 0);
            const hasPlay = Boolean(document.querySelector('#pf-list .media-thumb-play'));
            return loaded.length >= 2 && hasPlay ? { count: loaded.length, hasPlay } : null;
          })()
        `),
      6000,
      60,
      'Page Files thumbnails loaded for image and video poster'
    );
    assert.ok(pfThumbs.count >= 2 && pfThumbs.hasPlay);

    // Download Gallery Image.png from Page Files & check Downloads thumbnail
    await mainWindow.webContents.executeJavaScript(`
      (() => {
        const cards = Array.from(document.querySelectorAll('#pf-list .item-card'));
        const imgCard = cards.find((c) => /gallery/i.test(c.textContent));
        if (!imgCard) throw new Error('Expected Gallery Image card in #pf-list');
        imgCard.querySelector('.pf-one-dl-btn').click();
      })();
    `);
    await waitFor(
      () => browserDataStore.listDownloads().some((d) => d.state === 'completed' && /gallery/i.test(d.filename)),
      6000,
      60,
      'Gallery Image download completed'
    );
    await mainWindow.webContents.executeJavaScript(`document.querySelector('.htab[data-hub="downloads"]').click();`);
    const dlThumbLoaded = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const cards = Array.from(document.querySelectorAll('#dl-list .item-card'));
            const card = cards.find((c) => /gallery/i.test(c.textContent));
            const im = card ? card.querySelector('img.media-thumb-img') : null;
            return im && !im.classList.contains('hidden') && im.complete && im.naturalWidth > 0;
          })()
        `),
      5000,
      50,
      'Downloads view shows gallery.png thumbnail'
    );
    assert.equal(dlThumbLoaded, true);

    // Bookmark Group Selector (+ New group..., Edit, All + group views)
    await mainWindow.webContents.executeJavaScript(`document.querySelector('.htab[data-hub="bookmarks"]').click();`);
    await waitFor(
      () => mainWindow.webContents.executeJavaScript(`document.getElementById('bm-folder-select')?.options?.length >= 3`),
      4000,
      50,
      'Bookmark folder select populated'
    );
    const customInputShown = await mainWindow.webContents.executeJavaScript(`
      (() => {
        const sel = document.getElementById('bm-folder-select');
        sel.value = '__new__';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        document.getElementById('bm-title').value = 'Stage16 Gallery';
        document.getElementById('bm-url').value = ${JSON.stringify(`${s16Base}/media-and-trackers`)};
        const inp = document.getElementById('bm-folder');
        inp.value = 'Research Archive';
        return !inp.classList.contains('hidden');
      })()
    `);
    assert.equal(customInputShown, true, 'Selecting + New group should reveal new group input');
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-bm-save').click();`);

    await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const chip = document.querySelector('#bm-folders [data-bm-folder="Research Archive"]');
            const hasCard = Array.from(document.querySelectorAll('#bm-list .item-card')).some((c) => c.textContent.includes('Stage16 Gallery'));
            return Boolean(chip && hasCard);
          })()
        `),
      5000,
      50,
      'Bookmark saved in new Research Archive group and visible in All'
    );

    // Click Research Archive chip filter -> visible, then Edit group to General -> moves cleanly
    await mainWindow.webContents.executeJavaScript(`
      document.querySelector('#bm-folders [data-bm-folder="Research Archive"]').click();
    `);
    await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          Array.from(document.querySelectorAll('#bm-list .item-card')).some((c) => c.textContent.includes('Stage16 Gallery'))
        `),
      4000,
      50,
      'Bookmark visible in assigned group filter'
    );
    const customInputHiddenAfterSelect = await mainWindow.webContents.executeJavaScript(`
      (() => {
        const cards = Array.from(document.querySelectorAll('#bm-list .item-card'));
        const card = cards.find((c) => c.textContent.includes('Stage16 Gallery'));
        card.querySelector('.edit-bm-btn').click();
        const sel = document.getElementById('bm-folder-select');
        sel.value = 'General';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return document.getElementById('bm-folder').classList.contains('hidden');
      })()
    `);
    assert.equal(customInputHiddenAfterSelect, true, 'Selecting existing group should hide custom input');
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-bm-save').click();`);
    await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const chip = document.querySelector('#bm-folders [data-bm-folder="General"]');
            return chip && chip.classList.contains('active') &&
              Array.from(document.querySelectorAll('#bm-list .item-card')).some((c) => c.textContent.includes('Stage16 Gallery'));
          })()
        `),
      4000,
      50,
      'Edited bookmark moved to General group'
    );
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);

    // Click intent:// link -> fallback S.browser_fallback_url loads & Shield counter resets to 0
    await s16Tab.view.webContents.executeJavaScript(`document.getElementById('intent-fb-link').click();`, true);
    await waitFor(
      () => getTabById(s16Tab.id).url.includes('/intent-landed') && !getTabById(s16Tab.id).isLoading,
      8000,
      60,
      'intent:// fallback URL loaded in WebView'
    );
    assert.equal(getTabById(s16Tab.id).blockedCount, 0, 'Shield count must reset on top-level navigation');
    const shieldHiddenAfterNav = await waitFor(
      () => mainWindow.webContents.executeJavaScript(`document.getElementById('shields-count-badge').classList.contains('hidden')`),
      4000,
      50,
      'Shield badge hidden after top-level navigation'
    );
    assert.equal(shieldHiddenAfterNav, true);

    // HTML5 Fullscreen Video (enter-html-full-screen / leave-html-full-screen)
    await s16Tab.view.webContents.loadURL(`${s16Base}/video-fs`);
    await waitFor(() => getTabById(s16Tab.id).url.includes('/video-fs') && !getTabById(s16Tab.id).isLoading, 8000, 60, 'video-fs loaded');
    const normalY = s16Tab.view.getBounds().y;
    assert.ok(normalY > 0, 'Expected non-zero top chrome bar before HTML5 fullscreen');

    await s16Tab.view.webContents.executeJavaScript(`document.getElementById('go-fs').click();`, true);
    const fsEntered = await waitFor(
      async () => {
        const fsId = await s16Tab.view.webContents.executeJavaScript(`document.fullscreenElement ? document.fullscreenElement.id : null`);
        const b = getTabById(s16Tab.id).view.getBounds();
        return fsId === 'fs-vid' && b.y === 0 ? { fsId, bounds: b } : null;
      },
      6000,
      50,
      'HTML5 video fullscreen expanded bounds cleanly'
    );
    assert.equal(fsEntered.fsId, 'fs-vid');
    assert.equal(fsEntered.bounds.y, 0);

    await s16Tab.view.webContents.executeJavaScript(`if (document.fullscreenElement) document.exitFullscreen();`, true);
    await waitFor(
      async () => {
        const fsEl = await s16Tab.view.webContents.executeJavaScript(`document.fullscreenElement !== null`);
        const b = getTabById(s16Tab.id).view.getBounds();
        return !fsEl && b.y > 0;
      },
      6000,
      50,
      'HTML5 video exited fullscreen and restored chrome bounds'
    );
  } finally {
    await new Promise((r) => stage16Server.close(r));
  }

  console.log('[E2E] 17. Verifying URL full-select + clear button, front-and-center + New Tab, Delete File vs Remove, Page Files 360px layout, Logins non-file:// origin & Darken Pages...');
  // A. Address bar select-all on tap/click + Clear button
  await mainWindow.webContents.executeJavaScript(`
    (() => {
      const inp = document.getElementById('url-input');
      inp.blur();
      inp.value = 'https://portal.example.edu/some/long/path?tab=1';
      inp.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      inp.focus();
      if (!document.hasFocus()) {
        inp.dispatchEvent(new FocusEvent('focus', { bubbles: false }));
      }
      inp.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      inp.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    })();
  `);
  const urlSelState = await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(`
        (() => {
          const inp = document.getElementById('url-input');
          const clr = document.getElementById('btn-url-clear');
          if (!inp || !clr || document.activeElement !== inp) return null;
          if (inp.selectionStart !== 0 || inp.selectionEnd !== inp.value.length) return null;
          return {
            len: inp.value.length,
            start: inp.selectionStart,
            end: inp.selectionEnd,
            clearVisible: !clr.classList.contains('hidden'),
          };
        })()
      `),
    4000,
    40,
    'URL full text selected & clear button visible'
  );
  assert.equal(urlSelState.start, 0);
  assert.equal(urlSelState.end, urlSelState.len);
  assert.equal(urlSelState.clearVisible, true);

  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-url-clear').click();`);
  const afterUrlClear = await mainWindow.webContents.executeJavaScript(`
    ({
      val: document.getElementById('url-input').value,
      focused: document.activeElement === document.getElementById('url-input'),
      clearHidden: document.getElementById('btn-url-clear').classList.contains('hidden'),
    })
  `);
  assert.equal(afterUrlClear.val, '');
  assert.equal(afterUrlClear.focused, true);
  assert.equal(afterUrlClear.clearHidden, true);

  // B. Logins #vault-origin never prefills file:// on Start Page
  const fileStartUrl = require('url').pathToFileURL(path.join(__dirname, '../src/renderer/start.html')).href;
  const s17StartTab = createTab(fileStartUrl, true);
  await waitFor(() => !s17StartTab.isLoading && getActiveTab().id === s17StartTab.id, 8000, 50, 'file:// Start Page active');
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-passwords').click();`);
  await new Promise((r) => setTimeout(r, 150));
  const vaultValOnStart = await mainWindow.webContents.executeJavaScript(`document.getElementById('vault-origin').value`);
  assert.equal(vaultValOnStart, '', `Expected blank #vault-origin on file:// Start Page, got "${vaultValOnStart}"`);

  // C. One-tap + New Tab on 360x800 mobile bottom bar + non-overlapping Page Files 360px layout
  await resizeAndSync(360, 800);
  await mainWindow.webContents.executeJavaScript(`
    if (!document.getElementById('automation-drawer').classList.contains('collapsed')) {
      document.getElementById('btn-sheet-close').click();
    }
  `);
  await new Promise((r) => setTimeout(r, 100));
  const tabsBeforeTap = await mainWindow.webContents.executeJavaScript(`document.getElementById('tabs-count-num').textContent`);
  const newTabVisible360 = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const btn = document.getElementById('btn-new-tab');
      const r = btn.getBoundingClientRect();
      return {
        inBottomBar: btn.parentElement?.id === 'mobile-thumb-bar',
        w: Math.round(r.width),
        h: Math.round(r.height),
        right: Math.round(r.right),
      };
    })()
  `);
  assert.equal(newTabVisible360.inBottomBar, true);
  assert.ok(newTabVisible360.w >= 44 && newTabVisible360.h >= 44 && newTabVisible360.right <= 360);
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-new-tab').click();`);
  await waitFor(
    () =>
      mainWindow.webContents.executeJavaScript(
        `Number(document.getElementById('tabs-count-num').textContent) > ${Number(tabsBeforeTap)}`
      ),
    4000,
    50,
    'One-tap New Tab created new tab on 360x800 bottom bar'
  );

  // Page Files long filename layout at 360x800 + Remove vs Delete File check
  let s17Base = '';
  const stage17Server = http.createServer((req, res) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/super-long-semester-examination-consolidated-marks-sheet-2026-final.pdf') {
      const pdf = Buffer.from('%PDF-1.4\nLONG FILENAME PDF FILE\n');
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': String(pdf.length) });
      res.end(pdf);
      return;
    }
    if (pathname === '/secondary-report-archive.csv') {
      const csv = Buffer.from('id,name\n1,Test\n');
      res.writeHead(200, { 'Content-Type': 'text/csv', 'Content-Length': String(csv.length) });
      res.end(csv);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html><head><title>Long Files &amp; Dark Test</title></head><body>
      <a href="/super-long-semester-examination-consolidated-marks-sheet-2026-final.pdf">
        super-long-semester-examination-consolidated-marks-sheet-2026-final.pdf
      </a>
      <a href="/secondary-report-archive.csv">secondary-report-archive.csv</a>
    </body></html>`);
  });
  await new Promise((r) => stage17Server.listen(0, '127.0.0.1', r));
  s17Base = `http://127.0.0.1:${stage17Server.address().port}`;
  try {
    const s17Tab = getActiveTab();
    await s17Tab.view.webContents.loadURL(`${s17Base}/`);
    await waitFor(() => getTabById(s17Tab.id).url.startsWith(s17Base) && !getTabById(s17Tab.id).isLoading, 8000, 60, 's17 page loaded');

    // Prefill http(s) origin in Logins panel works on real site
    await mainWindow.webContents.executeJavaScript(`
      document.getElementById('btn-browser-menu').click();
      document.getElementById('btn-menu-page-files').click();
    `);
    const pfLayout360 = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const card = Array.from(document.querySelectorAll('#pf-list .item-card')).find((c) =>
              c.textContent.includes('super-long-semester-examination')
            );
            const dlAllBtn = document.getElementById('btn-pf-download-all');
            if (!card || !dlAllBtn) return null;
            const titleEl = card.querySelector('.pf-title-ellipsis');
            const dlBtn = card.querySelector('.pf-one-dl-btn');
            const cardRect = card.getBoundingClientRect();
            const titleRect = titleEl.getBoundingClientRect();
            const btnRect = dlBtn.getBoundingClientRect();
            const allRect = dlAllBtn.getBoundingClientRect();
            return {
              hasEllipsisClass: Boolean(titleEl),
              noVerticalOverlap: btnRect.top >= titleRect.bottom - 1,
              btnFitsInsideCard: btnRect.right <= cardRect.right + 1 && cardRect.right <= window.innerWidth + 1,
              allBtnFitsViewport: allRect.right <= window.innerWidth + 1,
              titleTruncated: titleEl.scrollWidth > titleEl.clientWidth || titleRect.right <= cardRect.right,
            };
          })()
        `),
      5000,
      60,
      'Page Files 360px non-overlapping layout verified'
    );
    assert.equal(pfLayout360.hasEllipsisClass, true);
    assert.equal(pfLayout360.noVerticalOverlap, true, 'Download button must not overlap filename on 360px');
    assert.equal(pfLayout360.btnFitsInsideCard, true, 'Download button must not clip past card/viewport');
    assert.equal(pfLayout360.allBtnFitsViewport, true, 'Download All button must fit within 360px viewport');

    // Download both files via Page Files, then test Remove (keeps file on disk) vs Delete File (deletes file on disk)
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-pf-download-all').click();`);
    await waitFor(
      () => {
        const list = browserDataStore.listDownloads();
        const donePdf = list.find((d) => d.state === 'completed' && d.filename.includes('consolidated-marks-sheet'));
        const doneCsv = list.find((d) => d.state === 'completed' && d.filename.includes('secondary-report'));
        return donePdf && doneCsv ? { donePdf, doneCsv } : null;
      },
      8000,
      60,
      'Stage 17 both downloads completed'
    );
    const completedList = browserDataStore.listDownloads();
    const keepRec = completedList.find((d) => d.filename.includes('secondary-report'));
    const wipeRec = completedList.find((d) => d.filename.includes('consolidated-marks-sheet'));
    assert.equal(fs.existsSync(keepRec.savePath), true);
    assert.equal(fs.existsSync(wipeRec.savePath), true);

    await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(
          `Boolean(document.querySelector('#dl-list .del-dl-btn')) && Boolean(document.querySelector('#dl-list .del-file-dl-btn'))`
        ),
      4000,
      50,
      'Downloads cards render Remove and Delete File buttons'
    );

    // Click Remove on secondary-report.csv -> list entry gone, disk file kept!
    await mainWindow.webContents.executeJavaScript(`
      (() => {
        const card = Array.from(document.querySelectorAll('#dl-list .item-card')).find((c) => c.dataset.dlId === ${JSON.stringify(keepRec.id)});
        card.querySelector('.del-dl-btn').click();
      })();
    `);
    await waitFor(() => !browserDataStore.getDownload(keepRec.id), 4000, 50, 'Remove cleared list record');
    assert.equal(fs.existsSync(keepRec.savePath), true, 'Remove from list MUST NOT delete file from disk');

    // Click Delete File (1st tap arms -> 2nd tap deletes disk file + list record)
    await mainWindow.webContents.executeJavaScript(`
      (() => {
        const card = Array.from(document.querySelectorAll('#dl-list .item-card')).find((c) => c.dataset.dlId === ${JSON.stringify(wipeRec.id)});
        const btn = card.querySelector('.del-file-dl-btn');
        btn.click();
        if (btn.textContent !== 'Confirm Delete?') throw new Error('Expected arming confirm text');
        btn.click();
      })();
    `);
    await waitFor(
      () => !browserDataStore.getDownload(wipeRec.id) && !fs.existsSync(wipeRec.savePath),
      5000,
      50,
      'Delete File permanently deleted file from disk and removed entry'
    );

    // Darken Pages global toggle in Shields: chrome stays Dark while webpage returns light when toggled off
    await mainWindow.webContents.executeJavaScript(`
      document.querySelector('.app-theme-btn[data-app-theme="dark"]')?.click();
      document.querySelector('.htab[data-hub="shields"]').click();
    `);
    await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`document.documentElement.getAttribute('data-theme') === 'dark'`),
      4000,
      50,
      'Dark app theme activated'
    );
    await waitFor(
      () => s17Tab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark') === 'dark'`),
      4000,
      50,
      'Page darkened when Darken Pages ON'
    );

    await mainWindow.webContents.executeJavaScript(`document.getElementById('chk-darken-pages').click();`);
    await waitFor(
      async () => {
        const shellDark = await mainWindow.webContents.executeJavaScript(`document.documentElement.getAttribute('data-theme')`);
        const pageDark = await s17Tab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark')`);
        return shellDark === 'dark' && pageDark === null;
      },
      4000,
      50,
      'Darken Pages OFF leaves page bright while keeping dark app chrome'
    );

    // Re-enable Darken Pages & restore Light mode cleanly
    await mainWindow.webContents.executeJavaScript(`document.getElementById('chk-darken-pages').click();`);
    await waitFor(
      () => s17Tab.view.webContents.executeJavaScript(`document.documentElement.getAttribute('data-autodom-dark') === 'dark'`),
      4000,
      50,
      'Darken Pages re-enabled'
    );
    await mainWindow.webContents.executeJavaScript(`
      window.AutoDomBridge.setDarkMode('off');
      document.getElementById('btn-hub-close').click();
    `);
  } finally {
    await resizeAndSync(1280, 860);
    await new Promise((r) => stage17Server.close(r));
  }

  console.log('[E2E] 18. Verifying zero right-side gutter, phone landscape chrome, blank close/toast guard, hub scroll & conditional Stop emphasis...');
  let s18Base = '';
  const stage18Server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (req.url && req.url.startsWith('/responsive')) {
      res.end(`<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0" /><title>Responsive App</title></head><body><main id="resp-main">Responsive</main></body></html>`);
      return;
    }
    res.end(`<!DOCTYPE html><html><head><title>Portal Fit Check</title></head><body>
      <header id="sticky-full" style="position:fixed;top:0;left:0;width:100%;height:46px;background:#fff;">Top Bar</header>
      <main id="content-main" style="margin-top:52px;width:100%;">Full Width Body</main>
    </body></html>`);
  });
  await new Promise((r) => stage18Server.listen(0, '127.0.0.1', r));
  s18Base = `http://127.0.0.1:${stage18Server.address().port}`;
  try {
    // A. Right-side zero blank gutter at 360x800 + Landscape compact mobile chrome at 800x360
    const s18Tab = createTab(`${s18Base}/portal`, true, { desktopMode: false });
    await waitFor(() => getTabById(s18Tab.id).url.startsWith(s18Base) && !getTabById(s18Tab.id).isLoading, 8000, 60, 's18 portal loaded');

    await resizeAndSync(360, 800);
    await waitFor(
      () => s18Tab.view.webContents.executeJavaScript(`Boolean(document.getElementById('__autodom-mobile-fit'))`),
      4000,
      50,
      'mobile fit active on s18 portal'
    );
    const fullWidth360 = await s18Tab.view.webContents.executeJavaScript(`
      (() => {
        const hdr = document.getElementById('sticky-full');
        const main = document.getElementById('content-main');
        return {
          hdrFitAttr: hdr.getAttribute('data-autodom-fit'),
          hdrRight: Math.round(hdr.getBoundingClientRect().right),
          mainRight: Math.round(main.getBoundingClientRect().right),
          winW: window.innerWidth,
        };
      })()
    `);
    assert.equal(fullWidth360.hdrFitAttr, null, 'Full-width sticky header must not be shrunk as floating-panel');
    assert.ok(fullWidth360.hdrRight >= 359 && fullWidth360.mainRight >= 359, `Expected full width without right gutter: ${JSON.stringify(fullWidth360)}`);

    // Pages with responsive <meta name="viewport"> must NOT auto-inject Fit Mobile width CSS
    const respTab = createTab(`${s18Base}/responsive`, true, { desktopMode: false });
    await waitFor(() => getTabById(respTab.id).url.includes('/responsive') && !getTabById(respTab.id).isLoading, 8000, 60, 'responsive page loaded');
    await new Promise((r) => setTimeout(r, 150));
    const respHasFit = await respTab.view.webContents.executeJavaScript(`Boolean(document.getElementById('__autodom-mobile-fit'))`);
    assert.equal(respHasFit, false, 'Fit Mobile CSS must NOT auto-inject on pages with responsive meta viewport');
    await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.closeTab(${JSON.stringify(respTab.id)});`);
    await waitFor(() => getActiveTab()?.id === s18Tab.id, 4000, 40, 'returned to s18Tab');

    // Rotate to phone landscape (800x360): stays compact mobile chrome, NO desktop tab bar or Ctrl+L pill
    await resizeAndSync(800, 360);
    const landscapeUi = await mainWindow.webContents.executeJavaScript(`
      (() => {
        const hdr = document.getElementById('chrome-header');
        const tabStrip = document.querySelector('.tab-strip');
        const kbd = document.querySelector('.omnibox-kbd');
        const thumbBar = document.getElementById('mobile-thumb-bar');
        return {
          isMobileClass: document.documentElement.classList.contains('is-mobile-shell'),
          hdrH: Math.round(hdr.getBoundingClientRect().height),
          tabStripDisplay: window.getComputedStyle(tabStrip).display,
          kbdDisplay: window.getComputedStyle(kbd).display,
          thumbBarVisible: !thumbBar.classList.contains('hidden') && window.getComputedStyle(thumbBar).display !== 'none',
        };
      })()
    `);
    assert.equal(landscapeUi.isMobileClass, true);
    assert.ok(landscapeUi.hdrH <= 54, `Landscape top chrome must stay compact (<= 54px), got ${landscapeUi.hdrH}px`);
    assert.equal(landscapeUi.tabStripDisplay, 'none', 'Desktop tab bar must stay hidden in phone landscape');
    assert.equal(landscapeUi.kbdDisplay, 'none', 'Ctrl+L hint must stay hidden in phone landscape');
    assert.equal(landscapeUi.thumbBarVisible, true, 'Bottom thumb bar must remain active in phone landscape');

    // B. Hub nav scrollable horizontally so Downloads never clips on 360x800
    await resizeAndSync(360, 800);
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-browser-menu').click();`);
    const hubNavScroll = await waitFor(
      () =>
        mainWindow.webContents.executeJavaScript(`
          (() => {
            const nav = document.querySelector('.hub-nav');
            const dlTab = document.querySelector('.htab[data-hub="downloads"]');
            if (!nav || !dlTab) return null;
            const navCs = window.getComputedStyle(nav);
            dlTab.scrollIntoView({ inline: 'end' });
            const nr = nav.getBoundingClientRect();
            const dr = dlTab.getBoundingClientRect();
            return {
              overflowX: navCs.overflowX,
              scrollWidth: nav.scrollWidth,
              clientWidth: nav.clientWidth,
              flexShrink: window.getComputedStyle(dlTab).flexShrink,
              dlVisibleInNav: dr.left >= nr.left - 1 && dr.right <= nr.right + 1,
            };
          })()
        `),
      4000,
      50,
      'Hub nav horizontally scrollable with Downloads accessible'
    );
    assert.equal(hubNavScroll.overflowX, 'auto');
    assert.equal(hubNavScroll.flexShrink, '0');
    assert.equal(hubNavScroll.dlVisibleInNav, true);
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-hub-close').click();`);

    // C. Blank tab close skips closedTabs & does NOT show "All automation stopped" toast when idle
    await resizeAndSync(1280, 860);
    const closedBefore = (await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`)).closedTabsCount || 0;
    const blankFileUrl = require('url').pathToFileURL(path.join(__dirname, '../src/renderer/start.html')).href;
    const blankTab = createTab(blankFileUrl, true);
    await waitFor(() => !blankTab.isLoading && getActiveTab().id === blankTab.id, 6000, 50, 'blank Start tab ready');

    // Clear toast bar cleanly before closing idle tabs
    await mainWindow.webContents.executeJavaScript(`
      (() => {
        const tb = document.getElementById('toast-bar');
        if (tb) { tb.classList.add('hidden'); tb.textContent = ''; }
      })();
    `);
    await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.closeTab(${JSON.stringify(blankTab.id)});`);
    await new Promise((r) => setTimeout(r, 150));

    const afterBlankClose = await mainWindow.webContents.executeJavaScript(`
      ({
        state: window.AutoDomBridge.getState ? null : null,
        toastHidden: document.getElementById('toast-bar').classList.contains('hidden'),
        toastText: document.getElementById('toast-bar').textContent || '',
      })
    `);
    const stateAfterBlank = await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`);
    assert.equal(stateAfterBlank.closedTabsCount, closedBefore, 'Closing Start Page must NOT push to Reopen closedTabs');
    assert.equal(afterBlankClose.toastHidden, true, `Unexpected toast on idle blank tab close: ${afterBlankClose.toastText}`);

    // Closing real http(s) tab with no running job STILL avoids kill-switch toast AND pushes to Reopen stack
    await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.closeTab(${JSON.stringify(s18Tab.id)});`);
    await new Promise((r) => setTimeout(r, 150));
    const stateAfterHttp = await mainWindow.webContents.executeJavaScript(`window.AutoDomBridge.getState()`);
    const toastAfterHttp = await mainWindow.webContents.executeJavaScript(`document.getElementById('toast-bar').textContent || ''`);
    assert.equal(stateAfterHttp.closedTabsCount, closedBefore + 1, 'Real http(s) tab close must push to Reopen closedTabs');
    assert.doesNotMatch(toastAfterHttp, /automation stopped|Kill Switch/i);

    // D. Conditional bottom Stop button emphasis (only .is-active when job is actively running)
    const activeTabNow = getActiveTab();
    const idleStopCheck = await mainWindow.webContents.executeJavaScript(`
      document.getElementById('btn-kill-switch').classList.contains('is-active')
    `);
    assert.equal(idleStopCheck, false, 'Stop button must not be emphasized when no job is running');

    const s18Job = jobStore.createJob({
      tabId: activeTabNow.id,
      url: activeTabNow.url,
      scopeMode: 'origin',
      script: 'await new Promise(r => setTimeout(r, 500));',
      persistent: false,
    });
    activeTabNow.activeJobId = s18Job.id;
    jobStore.setStatus(s18Job.id, 'running', { active: true, currentStep: 'Running' });
    mainWindow.webContents.send('autodom:job-updated', jobStore.getJob(s18Job.id));

    await waitFor(
      () => mainWindow.webContents.executeJavaScript(`document.getElementById('btn-kill-switch').classList.contains('is-active')`),
      3000,
      40,
      'Stop button emphasized while job running'
    );
    await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-kill-switch').click();`);
    await waitFor(
      () => mainWindow.webContents.executeJavaScript(`!document.getElementById('btn-kill-switch').classList.contains('is-active')`),
      4000,
      40,
      'Stop emphasis cleared after stopping job'
    );
  } finally {
    await resizeAndSync(1280, 860);
    await new Promise((r) => stage18Server.close(r));
  }

  // Verify ArianFlow branding, title, tagline, and bundled logo image
  const brandCheck = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const img = document.querySelector('.window-brand img');
      return {
        title: document.title,
        brandTitle: document.querySelector('.window-brand')?.getAttribute('title') || '',
        logoLoaded: Boolean(img && img.complete && img.naturalWidth > 0),
      };
    })()
  `);
  assert.equal(brandCheck.title, 'ArianFlow: Browser Automator');
  assert.equal(brandCheck.brandTitle, 'ArianFlow: Browser Automator');
  assert.equal(brandCheck.logoLoaded, true, 'Shell toolbar logo PNG must load cleanly');

  const brandStartUrl = pathToFileURL(path.join(__dirname, '../src/renderer/start.html')).href;
  const brandStartTab = createTab(brandStartUrl, true);
  await waitFor(
    () =>
      brandStartTab.view.webContents.executeJavaScript(
        `Boolean(document.querySelector('.brand-logo')?.complete && document.querySelector('.brand-logo')?.naturalWidth > 0)`
      ).catch(() => false),
    5000,
    50,
    'Start Page logo loaded'
  );
  const startBrandInfo = await brandStartTab.view.webContents.executeJavaScript(`
    ({
      title: document.title,
      brand: document.querySelector('.brand-mark')?.textContent?.trim() || '',
      tagline: document.querySelector('.hero-sub')?.textContent?.trim() || '',
      logoWidth: document.querySelector('.brand-logo')?.naturalWidth || 0,
    })
  `);
  assert.equal(startBrandInfo.title, 'New Tab · ArianFlow: Browser Automator');
  assert.equal(startBrandInfo.brand, 'ArianFlow');
  assert.equal(startBrandInfo.tagline, 'Inspect. Automate. Resume.');
  assert.ok(startBrandInfo.logoWidth > 0, 'Start Page logo naturalWidth > 0');

  assert.deepEqual(shellErrors, [], `Unexpected console errors in Shell UI: ${shellErrors.join('; ')}`);

  console.log('[E2E] ALL ELECTRON + SHELL UI SELF-TESTS PASSED!');
  await demoServer.close().catch(() => {});
  app.exit(0);
}

module.exports = { runElectronSelfTest };
