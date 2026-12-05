'use strict';

const assert = require('node:assert/strict');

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
    demoServer,
    jobStore,
    recipeStore,
    vaultStore,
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

  // Test Fit Mobile vs Desktop Viewport Toggle & Mobile Responsive 360x800 + 412x915
  console.log('[E2E] 9. Testing Fit Mobile vs Desktop Viewport toggle & 360x800 / 412x915 mobile UI...');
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

  // Switch explicitly to Fit Mobile mode
  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-fit-mobile').click();`);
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

  // Verify Shell UI at 360x800: closed drawer -> thumb bar & >=44x44px touch targets & zero horizontal overflow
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

  const shell360 = await mainWindow.webContents.executeJavaScript(`
    (() => {
      const ids = [
        'btn-fit-mobile', 'btn-desktop-mode', 'btn-reload', 'btn-home', 'btn-passwords',
        'btn-back', 'btn-forward', 'btn-inspect', 'btn-kill-switch', 'btn-toggle-drawer', 'btn-new-tab'
      ];
      const rects = ids.map((id) => {
        const r = document.getElementById(id).getBoundingClientRect();
        return { id, w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
      });
      return {
        innerWidth: window.innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        thumbBarHidden: document.getElementById('mobile-thumb-bar').classList.contains('hidden'),
        fitActive: document.getElementById('btn-fit-mobile').classList.contains('is-active'),
        rects,
      };
    })()
  `);
  assert.equal(shell360.fitActive, true);
  assert.equal(shell360.thumbBarHidden, false);
  assert.ok(shell360.scrollWidth <= shell360.innerWidth, `Shell 360 overflow: ${shell360.scrollWidth} > ${shell360.innerWidth}`);
  for (const b of shell360.rects) {
    assert.ok(b.w >= 44 && b.h >= 44, `Touch target ${b.id} too small at 360x800: ${b.w}x${b.h}`);
    assert.ok(b.right <= 360, `Button ${b.id} clips past 360px: right=${b.right}`);
  }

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
  await new Promise((r) => setTimeout(r, 260));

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
  assert.ok(mobileTab.view.getBounds().height >= 200, `Target form page above Half sheet too small: ${mobileTab.view.getBounds().height}`);
  for (const sb of halfState.snapRects) {
    assert.ok(sb.w >= 44 && sb.h >= 44, `Sheet button "${sb.txt}" too small: ${sb.w}x${sb.h}`);
    assert.ok(sb.right <= 360, `Sheet button "${sb.txt}" clips past 360px: right=${sb.right}`);
  }

  // Snap to Peek (12%)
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
  assert.ok(peekState.h <= 115, `Expected Peek ~12% (~96px), got ${peekState.h}px`);
  assert.equal(peekState.headerHidden, true);
  assert.equal(peekState.peekBarVisible, true);
  assert.equal(peekState.stopVisible, true);

  // Snap to Full (88%)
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
  assert.ok(fullState.h >= 660, `Expected Full ~88% (~704px), got ${fullState.h}px`);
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

  // Switch to 412x915 mobile viewport and verify zero overflow + Desktop Viewport toggle
  console.log('[E2E] 10. Verifying 412x915 viewport + Desktop Viewport switch...');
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

  await mainWindow.webContents.executeJavaScript(`document.getElementById('btn-desktop-mode').click();`);
  await waitFor(
    () => mobileTab.desktopMode === true && !mobileTab.isLoading,
    10000,
    80,
    'Desktop Viewport mode enabled'
  );
  const desktopPageMeta = await mobileTab.view.webContents.executeJavaScript(`
    ({
      hasMobileStyle: Boolean(document.getElementById('__autodom-mobile-fit')),
      viewport: document.querySelector('meta[name="viewport"]')?.getAttribute('content'),
    })
  `);
  assert.equal(desktopPageMeta.hasMobileStyle, false);
  assert.equal(desktopPageMeta.viewport, 'width=1280');

  const desktopActiveClass = await mainWindow.webContents.executeJavaScript(`
    document.getElementById('btn-desktop-mode').classList.contains('is-active')
  `);
  assert.equal(desktopActiveClass, true);

  assert.deepEqual(shellErrors, [], `Unexpected console errors in Shell UI: ${shellErrors.join('; ')}`);

  console.log('[E2E] ALL ELECTRON + SHELL UI SELF-TESTS PASSED!');
  await demoServer.close().catch(() => {});
  app.exit(0);
}

module.exports = { runElectronSelfTest };
