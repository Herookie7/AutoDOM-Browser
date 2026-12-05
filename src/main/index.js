'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  app,
  BrowserWindow,
  WebContentsView,
  ipcMain,
  clipboard,
  dialog,
  session,
  safeStorage,
} = require('electron');

if (process.env.AUTODOM_DATA_DIR) {
  app.setPath('userData', process.env.AUTODOM_DATA_DIR);
}

const { buildCompactBlueprint, buildAiPrompt } = require('../core/prompt-builder');
const { getDemoPreset: buildDemoPreset } = require('../core/presets');
const { JobStore } = require('../core/job-store');
const { RecipeStore } = require('../core/recipe-store');
const { VaultStore } = require('../core/vault-store');
const { startDemoServer } = require('./demo-server');

const DISTILLER_SOURCE = fs.readFileSync(path.join(__dirname, '../core/distiller.js'), 'utf8');
const RUNTIME_SOURCE = fs.readFileSync(path.join(__dirname, '../core/runtime-bridge.js'), 'utf8');
const OVERLAY_SOURCE = fs.readFileSync(path.join(__dirname, '../core/overlay.js'), 'utf8');
const AUTOFILL_SOURCE = fs.readFileSync(path.join(__dirname, '../core/autofill.js'), 'utf8');
const VIEWPORT_FIT_SOURCE = fs.readFileSync(path.join(__dirname, '../core/viewport-fit.js'), 'utf8');

const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
let DESKTOP_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

let chromeHeight = 86;
let bottomInset = 0;

let mainWindow = null;
let demoServer = null;
let jobStore = null;
let recipeStore = null;
let vaultStore = null;

const tabs = new Map();
let tabOrder = [];
let activeTabId = null;
let drawerOpen = true;
let drawerWidth = 450;
let drawerSnap = 'half';
let pendingSaveCredential = null;

function normalizeNavigationUrl(rawInput, homeUrl) {
  const input = String(rawInput || '').trim();
  if (!input || input === 'autodom://home') return homeUrl;
  if (input === 'autodom://marks') return `${homeUrl}/portal/marks`;
  if (input === 'autodom://spa') return `${homeUrl}/portal/spa-form`;
  if (/^https?:\/\//i.test(input)) return input;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/i.test(input)) {
    return `http://${input}`;
  }
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(input)) {
    return `https://${input}`;
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(input)}`;
}

function sendToShell(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function getShellState() {
  const activeTab = activeTabId ? tabs.get(activeTabId) : null;
  const tabSummaries = tabOrder
    .map((id) => tabs.get(id))
    .filter(Boolean)
    .map((t) => ({
      id: t.id,
      title: t.title || 'New Tab',
      url: t.url || '',
      isLoading: t.isLoading,
      desktopMode: t.desktopMode,
      canGoBack: t.view.webContents.navigationHistory.canGoBack(),
      canGoForward: t.view.webContents.navigationHistory.canGoForward(),
      hasActiveJob: Boolean(t.activeJobId && jobStore.getJob(t.activeJobId)?.active),
    }));

  const currentJob = activeTab && activeTab.activeJobId ? jobStore.getJob(activeTab.activeJobId) : null;
  const fallbackJob =
    !currentJob && activeTab ? jobStore.findLatestJobForScope(activeTab.url) : null;

  const siteCreds = activeTab && vaultStore ? vaultStore.findForOrigin(activeTab.url) : [];

  return {
    homeUrl: demoServer ? demoServer.baseUrl : '',
    drawerOpen,
    drawerWidth,
    drawerSnap,
    activeTabId,
    tabs: tabSummaries,
    activeTab: activeTab
      ? {
          id: activeTab.id,
          url: activeTab.url,
          title: activeTab.title,
          isLoading: activeTab.isLoading,
          desktopMode: activeTab.desktopMode,
          xrayVisible: activeTab.xrayVisible,
          lastInspection: activeTab.lastInspection,
          siteCredentialsCount: siteCreds.length,
        }
      : null,
    activeJob: currentJob || fallbackJob,
    pendingSaveCredential: pendingSaveCredential
      ? {
          origin: pendingSaveCredential.origin,
          username: pendingSaveCredential.username,
          label: pendingSaveCredential.label,
        }
      : null,
  };
}

function emitStateUpdate() {
  sendToShell('shell:state-updated', getShellState());
}

function layoutActiveTab() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [width, height] = mainWindow.getContentSize();
  const isMobile = width < 768;
  const rightMargin = !isMobile && drawerOpen ? drawerWidth : 0;
  const bottomMargin = isMobile ? bottomInset : 0;
  const bounds = {
    x: 0,
    y: chromeHeight,
    width: Math.max(120, width - rightMargin),
    height: Math.max(0, height - chromeHeight - bottomMargin),
  };

  for (const tab of tabs.values()) {
    if (tab.id === activeTabId) {
      if (bounds.height < 24) {
        tab.view.setVisible(false);
      } else {
        tab.view.setVisible(true);
        tab.view.setBounds(bounds);
      }
    } else {
      tab.view.setVisible(false);
    }
  }
}

async function applyViewportMode(tab) {
  if (!tab || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  const winWidth = mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentSize()[0] : 1440;
  try {
    if (!tab.desktopMode) {
      await wc.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomViewportFit) { ${VIEWPORT_FIT_SOURCE} }
          return globalThis.__AutoDomViewportFit.applyFitMobile(document);
        })();
      `);
    } else if (winWidth < 768) {
      await wc.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomViewportFit) { ${VIEWPORT_FIT_SOURCE} }
          return globalThis.__AutoDomViewportFit.applyDesktopViewport(document, 1280);
        })();
      `);
    } else {
      await wc.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomViewportFit) { ${VIEWPORT_FIT_SOURCE} }
          return globalThis.__AutoDomViewportFit.removeFitMobile(document);
        })();
      `);
    }
  } catch {
    // ignore mid-navigation
  }
}

async function ensureInjected(webContents, options = {}) {
  const { includeDistiller = true, includeRuntime = true, includeOverlay = true } = options;
  const frames = webContents.mainFrame.framesInSubtree;
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    try {
      if (includeDistiller) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomDistiller) { ${DISTILLER_SOURCE} } true;`
        );
      }
      if (includeRuntime && i === 0) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomRuntime) { ${RUNTIME_SOURCE} } true;`
        );
      } else if (includeRuntime && i > 0) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomRuntime) { ${RUNTIME_SOURCE} } true;`
        );
      }
      if (includeOverlay && i === 0) {
        await frame.executeJavaScript(
          `if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} } true;`
        );
      }
    } catch {
      // Frame may be navigating or unreachable
    }
  }
}

async function renderPageHud(tab, hudState) {
  if (!tab || tab.view.webContents.isDestroyed()) return;
  try {
    await ensureInjected(tab.view.webContents, {
      includeDistiller: false,
      includeRuntime: false,
      includeOverlay: true,
    });
    const token = tab.hudToken || crypto.randomUUID();
    tab.hudToken = token;
    await tab.view.webContents.executeJavaScript(`
      (() => {
        globalThis.__autodomHudCallback = (action, payload) => {
          if (window.__autodomNativeBridge) {
            return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
          }
        };
        if (globalThis.__AutoDomOverlay) {
          globalThis.__AutoDomOverlay.renderHud(${JSON.stringify(hudState)}, document);
        }
      })();
    `);
  } catch {
    // Ignore if page is currently mid-navigation
  }
}

function scheduleJobResume(tab, jobId, delayMs = 280) {
  if (tab.resumeTimer) {
    clearTimeout(tab.resumeTimer);
    tab.resumeTimer = null;
  }
  tab.pendingResumeJobId = null;
  tab.resumeTimer = setTimeout(() => {
    tab.resumeTimer = null;
    const latest = jobStore.getJob(jobId);
    if (latest && latest.active && !tab.executingJob && !(tab.activeRun && tab.activeRun.aborted)) {
      executeTabJob(tab.id, jobId);
    }
  }, delayMs);
}

async function inspectTab(tabId, opts = {}) {
  const tab = tabs.get(tabId);
  if (!tab) throw new Error('Tab not found');

  const wc = tab.view.webContents;
  await ensureInjected(wc, { includeDistiller: true, includeRuntime: false, includeOverlay: true });

  const frames = wc.mainFrame.framesInSubtree;
  const frameResults = [];
  for (let i = 0; i < frames.length; i++) {
    const frame = frames[i];
    try {
      const res = await frame.executeJavaScript(`
        (() => {
          if (!globalThis.__AutoDomDistiller) return null;
          return globalThis.__AutoDomDistiller.distillDocument(document, {
            url: location.href
          });
        })();
      `);
      if (res) {
        res.frameIndex = i;
        res.isMainFrame = i === 0;
        res.frameName = frame.name || '';
        res.frameUrl = frame.url || res.url || '';
        frameResults.push(res);
      }
    } catch {
      // Skip restricted/closed frame
    }
  }

  const compactBlueprint = buildCompactBlueprint(frameResults);
  const inspection = {
    url: tab.url,
    title: tab.title,
    inspectedAt: new Date().toISOString(),
    frames: frameResults,
    compactBlueprint,
  };

  tab.lastInspection = inspection;
  if (opts.showXRay !== false) {
    tab.xrayVisible = true;
    const mainFrame = frameResults.find((f) => f.isMainFrame) || frameResults[0];
    if (mainFrame) {
      const token = tab.hudToken || crypto.randomUUID();
      tab.hudToken = token;
      await wc.executeJavaScript(`
        (() => {
          globalThis.__autodomHudCallback = (action, payload) => {
            if (window.__autodomNativeBridge) {
              return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
            }
          };
          if (globalThis.__AutoDomOverlay) {
            globalThis.__AutoDomOverlay.renderXRay(
              ${JSON.stringify(mainFrame.fields)},
              ${JSON.stringify(mainFrame.tables)},
              document
            );
          }
        })();
      `);
    }
  }

  emitStateUpdate();
  return inspection;
}

async function toggleXRay(tabId, show) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  tab.xrayVisible = Boolean(show);
  if (!tab.xrayVisible) {
    try {
      await tab.view.webContents.executeJavaScript(
        `if (globalThis.__AutoDomOverlay) globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);`
      );
    } catch {
      // ignore
    }
    emitStateUpdate();
  } else {
    await inspectTab(tabId, { showXRay: true });
  }
}

async function runDryRun(tabId, { script, rawData, submitGuard = true }) {
  const tab = tabs.get(tabId);
  if (!tab) throw new Error('Tab not found');
  const wc = tab.view.webContents;

  await ensureInjected(wc, { includeDistiller: false, includeRuntime: true, includeOverlay: true });

  const token = crypto.randomUUID();
  tab.hudToken = token;
  tab.activeRun = { token, aborted: false, isDryRun: true };

  const execResult = await wc.executeJavaScript(`
    (async () => {
      globalThis.__autodomAbortSignal = false;
      globalThis.__autodomHudCallback = (action, payload) => {
        if (window.__autodomNativeBridge) {
          return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
        }
      };
      const res = await globalThis.__AutoDomRuntime.executeScript(${JSON.stringify(script)}, {
        doc: document,
        isDryRun: true,
        submitGuard: ${JSON.stringify(Boolean(submitGuard))},
        rawData: ${JSON.stringify(String(rawData || ''))},
      });
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.renderDryRun(res.actions || [], document);
        const setCount = (res.actions || []).filter((a) => a.kind === 'setValue' && a.valid).length;
        const warnCount = (res.actions || []).filter((a) => !a.valid).length;
        globalThis.__AutoDomOverlay.renderHud({
          status: 'dry_run',
          completedCount: setCount,
          totalCount: (res.actions || []).length,
          failedCount: warnCount,
          message: warnCount > 0 ? warnCount + ' warning(s) detected in preview' : 'Dry-Run ready: review highlighted targets',
        }, document);
      }
      return res;
    })();
  `);

  return execResult;
}

async function clearOverlays(tabId) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  tab.xrayVisible = false;
  try {
    await tab.view.webContents.executeJavaScript(`
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);
        globalThis.__AutoDomOverlay.clearLayer('dryrun-layer', document);
        globalThis.__AutoDomOverlay.clearLayer('hud-layer', document);
      }
    `);
  } catch {
    // ignore
  }
  emitStateUpdate();
}

async function executeTabJob(tabId, jobId) {
  const tab = tabs.get(tabId);
  const job = jobStore.getJob(jobId);
  if (!tab || !job) return null;
  if (tab.executingJob) return null;

  const wc = tab.view.webContents;
  tab.executingJob = true;
  tab.navigatedDuringRun = false;
  tab.reloadedDuringRun = false;
  tab.pendingResumeJobId = null;

  const token = crypto.randomUUID();
  tab.hudToken = token;
  tab.activeRun = {
    token,
    jobId,
    aborted: false,
    paused: false,
    submitGuardResolver: null,
  };

  jobStore.setStatus(jobId, 'running', {
    active: Boolean(job.persistent),
    currentStep: job.runCount > 1 ? `Resumed after reload (pass #${job.runCount})` : 'Running script…',
    lastRunAt: Date.now(),
  });
  emitStateUpdate();
  sendToShell('autodom:job-updated', jobStore.getJob(jobId));

  try {
    wc.focus();
    await ensureInjected(wc, { includeDistiller: false, includeRuntime: true, includeOverlay: true });
    await renderPageHud(tab, jobStore.getHudSnapshot(jobId));

    const currentJobSnapshot = jobStore.getJob(jobId);
    const res = await wc.executeJavaScript(`
      (async () => {
        globalThis.__autodomAbortSignal = false;
        globalThis.__autodomPauseSignal = false;
        globalThis.__autodomHudCallback = (action, payload) => {
          if (window.__autodomNativeBridge) {
            return window.__autodomNativeBridge.hudAction(${JSON.stringify(token)}, action, payload);
          }
        };
        const hostRpc = (action, payload) => {
          if (!window.__autodomNativeBridge) return Promise.resolve(null);
          return window.__autodomNativeBridge.rpc(${JSON.stringify(token)}, action, payload);
        };
        if (globalThis.__AutoDomOverlay) {
          globalThis.__AutoDomOverlay.clearLayer('dryrun-layer', document);
          globalThis.__AutoDomOverlay.clearLayer('xray-layer', document);
        }
        return await globalThis.__AutoDomRuntime.executeScript(${JSON.stringify(currentJobSnapshot.script)}, {
          doc: document,
          isDryRun: false,
          submitGuard: ${JSON.stringify(currentJobSnapshot.submitGuard)},
          rawData: ${JSON.stringify(currentJobSnapshot.rawData || '')},
          initialState: ${JSON.stringify({
            currentStep: currentJobSnapshot.currentStep,
            totalCount: currentJobSnapshot.totalCount,
            completedKeys: currentJobSnapshot.completedKeys,
            failedKeys: currentJobSnapshot.failedKeys,
            custom: currentJobSnapshot.custom,
          })},
          hostRpc,
        });
      })();
    `);

    const latest = jobStore.getJob(jobId);
    if (!latest) return res;

    // Poll briefly to see if a click/submit queued navigation
    if (!tab.navigatedDuringRun && !tab.reloadedDuringRun && !wc.isLoading()) {
      await new Promise((r) => setTimeout(r, 150));
    }

    if (tab.activeRun && tab.activeRun.aborted) {
      return res;
    }

    if (tab.navigatedDuringRun || tab.reloadedDuringRun || wc.isLoading()) {
      if (latest.persistent) {
        if (!tab.reloadedDuringRun) {
          jobStore.setStatus(jobId, 'waiting_reload', {
            active: true,
            currentStep: 'Waiting for page reload…',
          });
          emitStateUpdate();
          sendToShell('autodom:job-updated', jobStore.getJob(jobId));
        }
      }
      return res;
    }

    if (res && res.aborted) {
      jobStore.stopJob(jobId, res.error || 'Stopped by user');
    } else if (res && res.ok === false) {
      jobStore.setStatus(jobId, 'error', {
        active: false,
        currentStep: `Error: ${res.error}`,
        logMessage: `❌ Script error: ${res.error}`,
      });
    } else {
      const updated = jobStore.getJob(jobId);
      jobStore.setStatus(jobId, 'completed', {
        active: false,
        currentStep: `Completed (${updated.completedKeys.length}${updated.totalCount ? ` / ${updated.totalCount}` : ''} records)`,
        logMessage: `✓ Finished cleanly (${updated.completedKeys.length} completed, ${updated.failedKeys.length} failed)`,
      });
    }

    const finalJob = jobStore.getJob(jobId);
    if (finalJob) {
      await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', finalJob);
    }
    return res;
  } catch (err) {
    const latest = jobStore.getJob(jobId);
    const msg = err && err.message ? err.message : String(err);
    if (
      latest &&
      latest.persistent &&
      latest.active &&
      (tab.navigatedDuringRun || tab.reloadedDuringRun || /destroyed|navigated|aborted/i.test(msg)) &&
      !(tab.activeRun && tab.activeRun.aborted)
    ) {
      if (!tab.reloadedDuringRun) {
        jobStore.setStatus(jobId, 'waiting_reload', {
          active: true,
          currentStep: 'Navigating / reloading page…',
        });
        emitStateUpdate();
        sendToShell('autodom:job-updated', jobStore.getJob(jobId));
      }
      return { ok: true, reloading: true };
    }

    if (latest && !(tab.activeRun && tab.activeRun.aborted)) {
      jobStore.setStatus(jobId, 'error', {
        active: false,
        currentStep: `Error: ${msg}`,
        logMessage: `❌ Execution error: ${msg}`,
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', jobStore.getJob(jobId));
    }
    return { ok: false, error: msg };
  } finally {
    tab.executingJob = false;
    if (tab.pendingResumeJobId) {
      const nextJobId = tab.pendingResumeJobId;
      scheduleJobResume(tab, nextJobId, 260);
    }
  }
}

async function emergencyStop(targetTabId = null) {
  const targetTabs = targetTabId ? [tabs.get(targetTabId)].filter(Boolean) : Array.from(tabs.values());
  for (const tab of targetTabs) {
    if (tab.activeRun) {
      tab.activeRun.aborted = true;
      if (tab.activeRun.submitGuardResolver) {
        tab.activeRun.submitGuardResolver('abort');
        tab.activeRun.submitGuardResolver = null;
      }
    }
    if (tab.resumeTimer) {
      clearTimeout(tab.resumeTimer);
      tab.resumeTimer = null;
    }
    const stopped = jobStore.stopAllActiveForTab(tab.id, 'Stopped by Emergency Kill Switch (Esc)');
    try {
      await tab.view.webContents.executeJavaScript(`
        (() => {
          globalThis.__autodomAbortSignal = true;
          if (globalThis.__autodomActiveTimers) {
            for (const t of globalThis.__autodomActiveTimers) clearTimeout(t);
            globalThis.__autodomActiveTimers.clear();
          }
        })();
      `);
      if (stopped.length > 0) {
        await renderPageHud(tab, jobStore.getHudSnapshot(stopped[0].id));
      }
    } catch {
      // ignore if view closed
    }
  }
  emitStateUpdate();
  sendToShell('autodom:toast', { type: 'warn', message: 'Kill Switch activated — all automation stopped.' });
}

function createTab(initialUrl, makeActive = true) {
  const id = crypto.randomUUID();
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload-page.js'),
      partition: 'persist:autodom-browser',
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const targetUrl = normalizeNavigationUrl(initialUrl, demoServer.baseUrl);
  const tab = {
    id,
    view,
    url: targetUrl,
    title: 'Loading…',
    isLoading: true,
    desktopMode: true,
    xrayVisible: false,
    lastInspection: null,
    activeJobId: null,
    activeRun: null,
    hudToken: null,
    loginToken: null,
    executingJob: false,
    navigatedDuringRun: false,
    resumeTimer: null,
  };

  tabs.set(id, tab);
  tabOrder.push(id);

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.addChildView(view);
  }

  const wc = view.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    createTab(url, true);
    return { action: 'deny' };
  });

  wc.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      const hasActive =
        (tab.activeRun && !tab.activeRun.aborted) ||
        Boolean(tab.activeJobId && jobStore.getJob(tab.activeJobId)?.active);
      if (hasActive) {
        emergencyStop(tab.id);
      }
    }
  });

  wc.on('did-start-loading', () => {
    tab.isLoading = true;
    tab.navigatedDuringRun = true;
    if (tab.resumeTimer) {
      clearTimeout(tab.resumeTimer);
      tab.resumeTimer = null;
    }
    emitStateUpdate();
  });

  wc.on('did-navigate', (_event, url) => {
    tab.url = url;
    tab.xrayVisible = false;
    tab.lastInspection = null;
    emitStateUpdate();
  });

  wc.on('did-navigate-in-page', (_event, url) => {
    tab.url = url;
    emitStateUpdate();
  });

  wc.on('page-title-updated', (_event, title) => {
    tab.title = title;
    emitStateUpdate();
  });

  wc.on('dom-ready', () => {
    applyViewportMode(tab);
  });

  wc.on('did-finish-load', async () => {
    tab.isLoading = false;
    tab.url = wc.getURL();
    tab.title = wc.getTitle() || tab.url;
    if (tab.executingJob) {
      tab.reloadedDuringRun = true;
    }
    await applyViewportMode(tab);
    emitStateUpdate();

    // Attach login capture & autofill prompt for password forms
    try {
      await setupAutofillForTab(tab);
    } catch {
      // ignore on mid-navigation pages
    }

    // Check if an active Persistent Job should auto-resume on this page!
    const matchingJob = jobStore.findActiveJobForTabAndUrl(tab.id, tab.url);
    if (matchingJob && matchingJob.active && matchingJob.persistent) {
      tab.activeJobId = matchingJob.id;
      jobStore.setStatus(matchingJob.id, 'resuming', {
        active: true,
        incrementRunCount: true,
        currentStep: `Reload detected — resuming from checkpoint (${matchingJob.completedKeys.length} done)…`,
        logMessage: `↻ Reload detected on ${tab.url}; auto-resuming…`,
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(matchingJob.id));
      emitStateUpdate();
      sendToShell('autodom:job-updated', jobStore.getJob(matchingJob.id));

      if (tab.executingJob) {
        tab.pendingResumeJobId = matchingJob.id;
      } else {
        scheduleJobResume(tab, matchingJob.id, 260);
      }
    }
  });

  if (makeActive) {
    activeTabId = id;
    layoutActiveTab();
  } else {
    view.setVisible(false);
  }

  wc.loadURL(targetUrl).catch(() => {});
  emitStateUpdate();
  return tab;
}

function closeTab(tabId) {
  const tab = tabs.get(tabId);
  if (!tab) return;
  emergencyStop(tabId);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.contentView.removeChildView(tab.view);
  }
  tab.view.webContents.close();
  tabs.delete(tabId);
  tabOrder = tabOrder.filter((id) => id !== tabId);

  if (tabOrder.length === 0) {
    createTab(demoServer.baseUrl, true);
  } else if (activeTabId === tabId) {
    activeTabId = tabOrder[tabOrder.length - 1];
    layoutActiveTab();
  }
  emitStateUpdate();
}

function switchTab(tabId) {
  if (!tabs.has(tabId)) return;
  activeTabId = tabId;
  layoutActiveTab();
  emitStateUpdate();
}

function getDemoPreset(kind) {
  return buildDemoPreset(kind, demoServer ? demoServer.baseUrl : '');
}

function createVaultCodec() {
  return {
    encrypt(plain) {
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        return 'enc:' + safeStorage.encryptString(String(plain)).toString('base64');
      }
      return 'b64:' + Buffer.from(String(plain), 'utf8').toString('base64');
    },
    decrypt(raw) {
      if (!raw) return '';
      if (raw.startsWith('enc:') && safeStorage && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(raw.slice(4), 'base64'));
      }
      if (raw.startsWith('b64:')) {
        return Buffer.from(raw.slice(4), 'base64').toString('utf8');
      }
      return raw;
    },
  };
}

async function setupAutofillForTab(tab) {
  if (!tab || !vaultStore || tab.view.webContents.isDestroyed()) return;
  const wc = tab.view.webContents;
  const loginToken = crypto.randomUUID();
  tab.loginToken = loginToken;
  const hudToken = tab.hudToken || crypto.randomUUID();
  tab.hudToken = hudToken;

  const siteCreds = vaultStore.findForOrigin(tab.url);
  const settings = vaultStore.getSettings();
  const safeCreds = siteCreds.map((c) => ({
    id: c.id,
    origin: c.origin,
    label: c.label,
    username: c.username,
  }));

  const hasPasswordForm = await wc.executeJavaScript(`
    (() => {
      if (!globalThis.__AutoDomAutofill) { ${AUTOFILL_SOURCE} }
      if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
      globalThis.__autodomHudCallback = (action, payload) => {
        if (window.__autodomNativeBridge) {
          return window.__autodomNativeBridge.hudAction(${JSON.stringify(hudToken)}, action, payload);
        }
      };
      globalThis.__AutoDomAutofill.attachLoginCapture(document, (captured) => {
        if (window.__autodomNativeBridge && window.__autodomNativeBridge.loginCapture) {
          window.__autodomNativeBridge.loginCapture(${JSON.stringify(loginToken)}, captured);
        }
      });
      const forms = globalThis.__AutoDomAutofill.detectLoginForms(document);
      return forms.length > 0;
    })();
  `);

  if (!hasPasswordForm || safeCreds.length === 0) return;

  if (settings.autoFillSingle && siteCreds.length === 1) {
    await fillTabCredential(tab, siteCreds[0]);
  } else {
    await wc.executeJavaScript(`
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.renderAutofillPrompt(${JSON.stringify(safeCreds)}, document);
      }
    `);
  }
}

async function fillTabCredential(tab, credential) {
  if (!tab || !credential || tab.view.webContents.isDestroyed()) return { filled: false };
  return tab.view.webContents.executeJavaScript(`
    (() => {
      if (!globalThis.__AutoDomAutofill) { ${AUTOFILL_SOURCE} }
      if (globalThis.__AutoDomOverlay) {
        globalThis.__AutoDomOverlay.clearLayer('autofill-layer', document);
      }
      return globalThis.__AutoDomAutofill.autofillCredentials(${JSON.stringify(credential)}, document);
    })();
  `);
}

function registerIpcHandlers() {
  ipcMain.handle('shell:get-state', () => getShellState());
  ipcMain.handle('shell:set-chrome-height', (_e, h) => {
    const num = Math.round(Number(h) || 86);
    if (num >= 44 && num <= 320 && num !== chromeHeight) {
      chromeHeight = num;
      layoutActiveTab();
    }
    return chromeHeight;
  });
  ipcMain.handle('shell:set-layout-insets', (_e, insets = {}) => {
    const nextTop = Math.round(Number(insets.top ?? chromeHeight));
    const nextBottom = Math.round(Number(insets.bottom ?? 0));
    let changed = false;
    if (nextTop >= 44 && nextTop <= 360 && nextTop !== chromeHeight) {
      chromeHeight = nextTop;
      changed = true;
    }
    if (nextBottom >= 0 && nextBottom <= 1400 && nextBottom !== bottomInset) {
      bottomInset = nextBottom;
      changed = true;
    }
    if (changed) layoutActiveTab();
    return { chromeHeight, bottomInset };
  });
  ipcMain.handle('shell:toggle-desktop-mode', () => {
    const tab = tabs.get(activeTabId);
    if (!tab) return false;
    tab.desktopMode = !tab.desktopMode;
    tab.view.webContents.setUserAgent(tab.desktopMode ? DESKTOP_UA : MOBILE_UA);
    tab.view.webContents.reload();
    emitStateUpdate();
    return tab.desktopMode;
  });
  ipcMain.handle('shell:set-desktop-mode', (_e, wantDesktop) => {
    const tab = tabs.get(activeTabId);
    if (!tab) return false;
    const nextDesktop = Boolean(wantDesktop);
    if (tab.desktopMode !== nextDesktop) {
      tab.desktopMode = nextDesktop;
      tab.view.webContents.setUserAgent(tab.desktopMode ? DESKTOP_UA : MOBILE_UA);
      tab.view.webContents.reload();
      emitStateUpdate();
    } else {
      applyViewportMode(tab);
    }
    return tab.desktopMode;
  });
  ipcMain.handle('shell:new-tab', (_e, url) => {
    const tab = createTab(url || demoServer.baseUrl, true);
    return tab.id;
  });
  ipcMain.handle('shell:close-tab', (_e, tabId) => closeTab(tabId));
  ipcMain.handle('shell:switch-tab', (_e, tabId) => switchTab(tabId));
  ipcMain.handle('shell:navigate', (_e, rawUrl) => {
    const tab = tabs.get(activeTabId);
    if (!tab) return;
    const url = normalizeNavigationUrl(rawUrl, demoServer.baseUrl);
    tab.view.webContents.loadURL(url).catch(() => {});
  });
  ipcMain.handle('shell:go-back', () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.view.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack();
    }
  });
  ipcMain.handle('shell:go-forward', () => {
    const tab = tabs.get(activeTabId);
    if (tab && tab.view.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward();
    }
  });
  ipcMain.handle('shell:reload', () => {
    const tab = tabs.get(activeTabId);
    if (tab) tab.view.webContents.reload();
  });
  ipcMain.handle('shell:set-drawer', (_e, { open, width, snap }) => {
    if (open !== undefined) drawerOpen = Boolean(open);
    if (width && Number(width) >= 320 && Number(width) <= 720) drawerWidth = Number(width);
    if (snap && ['peek', 'half', 'full'].includes(snap)) drawerSnap = snap;
    layoutActiveTab();
    emitStateUpdate();
    return { drawerOpen, drawerWidth, drawerSnap };
  });

  ipcMain.handle('autodom:inspect', (_e, opts) => inspectTab(activeTabId, opts));
  ipcMain.handle('autodom:toggle-xray', (_e, show) => toggleXRay(activeTabId, show));
  ipcMain.handle('autodom:flash-field', async (_e, { selector, frameIndex = 0 }) => {
    const tab = tabs.get(activeTabId);
    if (!tab) return false;
    const frames = tab.view.webContents.mainFrame.framesInSubtree;
    const frame = frames[frameIndex] || frames[0];
    if (!frame) return false;
    await frame.executeJavaScript(`
      if (!globalThis.__AutoDomOverlay) { ${OVERLAY_SOURCE} }
      globalThis.__AutoDomOverlay.flashElement(${JSON.stringify(selector)}, document);
    `);
    return true;
  });

  ipcMain.handle('autodom:build-prompt', async (_e, opts = {}) => {
    const tab = tabs.get(activeTabId);
    if (!tab) throw new Error('No active tab');
    const inspection = tab.lastInspection || (await inspectTab(tab.id, { showXRay: false }));
    return buildAiPrompt(inspection.frames, opts);
  });

  ipcMain.handle('autodom:copy-text', (_e, text) => {
    clipboard.writeText(String(text || ''));
    return true;
  });

  ipcMain.handle('autodom:dry-run', (_e, payload) => runDryRun(activeTabId, payload));
  ipcMain.handle('autodom:clear-overlays', () => clearOverlays(activeTabId));

  ipcMain.handle('autodom:start-job', async (_e, payload) => {
    const tab = tabs.get(activeTabId);
    if (!tab) throw new Error('No active tab');
    const job = jobStore.createJob({
      tabId: tab.id,
      url: tab.url,
      scopeMode: payload.scopeMode || 'origin',
      name: payload.name || '',
      script: payload.script || '',
      rawData: payload.rawData || '',
      submitGuard: payload.submitGuard !== false,
      errorMode: payload.errorMode || 'continue',
      persistent: Boolean(payload.persistent),
    });
    tab.activeJobId = job.id;
    emitStateUpdate();
    sendToShell('autodom:job-updated', job);
    // Start asynchronously so IPC call returns job immediately
    executeTabJob(tab.id, job.id);
    return job;
  });

  ipcMain.handle('autodom:pause-job', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.activeJobId) return null;
    try {
      await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = true;');
    } catch {
      // ignore
    }
    const job = jobStore.setStatus(tab.activeJobId, 'paused', {
      active: true,
      currentStep: 'Paused by user',
      logMessage: '⏸ Job paused',
    });
    await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
    emitStateUpdate();
    sendToShell('autodom:job-updated', job);
    return job;
  });

  ipcMain.handle('autodom:resume-job', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.activeJobId) return null;
    const job = jobStore.getJob(tab.activeJobId);
    if (!job) return null;
    try {
      await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = false;');
    } catch {
      // ignore
    }
    if (tab.executingJob) {
      const updated = jobStore.setStatus(tab.activeJobId, 'running', {
        active: true,
        currentStep: 'Resumed…',
        logMessage: '▶ Job resumed',
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', updated);
      return updated;
    }
    executeTabJob(tab.id, job.id);
    return jobStore.getJob(job.id);
  });

  ipcMain.handle('autodom:confirm-submit', async () => {
    const tab = tabs.get(activeTabId);
    if (!tab || !tab.activeRun || !tab.activeRun.submitGuardResolver) return false;
    const resolver = tab.activeRun.submitGuardResolver;
    tab.activeRun.submitGuardResolver = null;
    if (tab.activeJobId) {
      jobStore.setStatus(tab.activeJobId, 'running', {
        active: true,
        currentStep: 'Submit approved — submitting…',
        logMessage: '✓ Submit Guard approved by user',
      });
      await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
      emitStateUpdate();
      sendToShell('autodom:job-updated', jobStore.getJob(tab.activeJobId));
    }
    resolver('proceed');
    return true;
  });

  ipcMain.handle('autodom:stop-all', () => emergencyStop(activeTabId));
  ipcMain.handle('autodom:clear-job', (_e, jobId) => {
    const ok = jobStore.clearJob(jobId);
    emitStateUpdate();
    return ok;
  });

  // Page-to-Main RPC with per-run ephemeral token verification
  ipcMain.handle('autodom:page-rpc', async (event, { token, action, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view.webContents === event.sender);
    if (!tab || !tab.activeRun || tab.activeRun.token !== token) {
      throw new Error('Unauthorized or expired AutoDOM execution token');
    }
    const jobId = tab.activeRun.jobId;
    if (!jobId) return null;

    switch (action) {
      case 'getState':
        return jobStore.getJob(jobId);
      case 'setTotal': {
        const j = jobStore.setTotal(jobId, payload.totalCount);
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'markCompleted': {
        const j = jobStore.markCompleted(jobId, payload.key, payload.meta);
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        emitStateUpdate();
        return j;
      }
      case 'markFailed': {
        let j = jobStore.markFailed(jobId, payload.key, payload.reason);
        if (j && j.errorMode === 'pause') {
          try {
            await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = true;');
          } catch {
            // ignore
          }
          j = jobStore.setStatus(jobId, 'paused', {
            active: true,
            currentStep: `Paused on error (${payload.key})`,
            logMessage: `⏸ Paused because On Row Error = Pause`,
          });
        }
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        emitStateUpdate();
        return j;
      }
      case 'setStep': {
        const j = jobStore.setStep(jobId, payload.currentStep);
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'saveCheckpoint': {
        const j = jobStore.saveCheckpoint(jobId, payload.patch);
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'log': {
        const j = jobStore.appendLog(jobId, payload.message);
        sendToShell('autodom:job-updated', j);
        return j;
      }
      case 'toast': {
        sendToShell('autodom:toast', { message: String(payload.message || '') });
        return true;
      }
      case 'pauseSubmitGuard': {
        const j = jobStore.setStatus(jobId, 'submit_guard', {
          active: true,
          currentStep: `Paused before Submit: ${payload.label || payload.selector}`,
          logMessage: `🛡 Submit Guard paused before clicking "${payload.label || payload.selector}"`,
        });
        await renderPageHud(tab, jobStore.getHudSnapshot(jobId));
        emitStateUpdate();
        sendToShell('autodom:job-updated', j);
        return new Promise((resolve) => {
          tab.activeRun.submitGuardResolver = resolve;
        });
      }
      case 'frameSetValue': {
        const frames = tab.view.webContents.mainFrame.framesInSubtree;
        const targetFrame = frames[payload.frameIndex];
        if (!targetFrame) throw new Error(`Iframe #${payload.frameIndex} not found`);
        await targetFrame.executeJavaScript(`
          if (!globalThis.__AutoDomRuntime) { ${RUNTIME_SOURCE} }
          (() => {
            const el = document.querySelector(${JSON.stringify(payload.selector)});
            if (!el) throw new Error('Element not found in iframe: ' + ${JSON.stringify(payload.selector)});
            return globalThis.__AutoDomRuntime.applyFrameworkSafeValue(el, ${JSON.stringify(payload.value)}, document);
          })();
        `);
        return true;
      }
      case 'frameClick': {
        const frames = tab.view.webContents.mainFrame.framesInSubtree;
        const targetFrame = frames[payload.frameIndex];
        if (!targetFrame) throw new Error(`Iframe #${payload.frameIndex} not found`);
        await targetFrame.executeJavaScript(`
          (() => {
            const el = document.querySelector(${JSON.stringify(payload.selector)});
            if (!el) throw new Error('Element not found in iframe: ' + ${JSON.stringify(payload.selector)});
            el.click();
            return true;
          })();
        `);
        return true;
      }
      default:
        return null;
    }
  });

  ipcMain.handle('autodom:hud-action', async (event, { token, action, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view.webContents === event.sender);
    if (!tab || tab.hudToken !== token) return false;

    if (action === 'stopJob') {
      await emergencyStop(tab.id);
    } else if (action === 'confirmSubmit') {
      if (tab.activeRun && tab.activeRun.submitGuardResolver) {
        const resolver = tab.activeRun.submitGuardResolver;
        tab.activeRun.submitGuardResolver = null;
        if (tab.activeJobId) {
          jobStore.setStatus(tab.activeJobId, 'running', {
            active: true,
            currentStep: 'Submit approved — submitting…',
            logMessage: '✓ Submit Guard approved via HUD',
          });
          await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
          emitStateUpdate();
        }
        resolver('proceed');
      }
    } else if (action === 'xraySelect') {
      sendToShell('autodom:xray-selected', payload);
    } else if (action === 'copyText') {
      clipboard.writeText(String(payload?.text || ''));
    } else if (action === 'pauseJob') {
      if (tab.activeJobId) {
        try {
          await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = true;');
        } catch {
          // ignore
        }
        const j = jobStore.setStatus(tab.activeJobId, 'paused', {
          active: true,
          currentStep: 'Paused by user',
          logMessage: '⏸ Paused via HUD',
        });
        await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
        emitStateUpdate();
        sendToShell('autodom:job-updated', j);
      }
    } else if (action === 'resumeJob') {
      if (tab.activeJobId) {
        try {
          await tab.view.webContents.executeJavaScript('globalThis.__autodomPauseSignal = false;');
        } catch {
          // ignore
        }
        if (tab.executingJob) {
          const j = jobStore.setStatus(tab.activeJobId, 'running', {
            active: true,
            currentStep: 'Resumed via HUD…',
          });
          await renderPageHud(tab, jobStore.getHudSnapshot(tab.activeJobId));
          emitStateUpdate();
          sendToShell('autodom:job-updated', j);
        } else {
          executeTabJob(tab.id, tab.activeJobId);
        }
      }
    } else if (action === 'autofillCredential') {
      const cred = vaultStore.listCredentials().find((c) => c.id === payload?.id);
      if (cred) {
        await fillTabCredential(tab, cred);
      }
    }
    return true;
  });

  ipcMain.handle('autodom:login-capture', (_e, { token, payload }) => {
    const tab = Array.from(tabs.values()).find((t) => t.view.webContents === _e.sender);
    if (!tab || tab.loginToken !== token || !payload || !payload.password) return false;
    if (!vaultStore.getSettings().offerSave) return false;
    if (vaultStore.hasMatchingCredential(payload.origin, payload.username, payload.password)) {
      return false;
    }
    pendingSaveCredential = {
      origin: payload.origin,
      label: payload.label || '',
      username: payload.username || '',
      password: payload.password,
      usernameSelector: payload.usernameSelector || '',
      passwordSelector: payload.passwordSelector || '',
    };
    emitStateUpdate();
    return true;
  });

  // Password Vault
  ipcMain.handle('vault:list', (_e, origin) => vaultStore.listCredentials(origin));
  ipcMain.handle('vault:save', (_e, cred) => {
    const saved = vaultStore.saveCredential(cred);
    emitStateUpdate();
    return saved;
  });
  ipcMain.handle('vault:delete', (_e, id) => {
    const ok = vaultStore.deleteCredential(id);
    emitStateUpdate();
    return ok;
  });
  ipcMain.handle('vault:get-settings', () => vaultStore.getSettings());
  ipcMain.handle('vault:update-settings', (_e, patch) => vaultStore.updateSettings(patch));
  ipcMain.handle('vault:autofill', async (_e, id) => {
    const tab = tabs.get(activeTabId);
    const cred = vaultStore.listCredentials().find((c) => c.id === id);
    if (!tab || !cred) return { filled: false };
    return fillTabCredential(tab, cred);
  });
  ipcMain.handle('vault:save-pending', () => {
    if (!pendingSaveCredential) return null;
    const saved = vaultStore.saveCredential(pendingSaveCredential);
    pendingSaveCredential = null;
    emitStateUpdate();
    return saved;
  });
  ipcMain.handle('vault:dismiss-pending', () => {
    pendingSaveCredential = null;
    emitStateUpdate();
    return true;
  });

  // Recipes
  ipcMain.handle('recipes:list', () => recipeStore.listRecipes());
  ipcMain.handle('recipes:save', (_e, recipe) => recipeStore.saveRecipe(recipe));
  ipcMain.handle('recipes:delete', (_e, id) => recipeStore.deleteRecipe(id));
  ipcMain.handle('recipes:export-file', async (_e, recipe) => {
    const json = recipeStore.exportRecipeJson(recipe);
    const slug = String(recipe.name || 'workflow')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Export AutoDOM Recipe',
      defaultPath: `${slug || 'workflow'}.autodom.json`,
      filters: [{ name: 'AutoDOM Recipe', extensions: ['autodom.json', 'json'] }],
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    fs.writeFileSync(res.filePath, json, 'utf8');
    return { canceled: false, filePath: res.filePath };
  });
  ipcMain.handle('recipes:import-file', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Import AutoDOM Recipe',
      filters: [{ name: 'AutoDOM Recipe', extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const content = fs.readFileSync(res.filePaths[0], 'utf8');
    const saved = recipeStore.importRecipeJson(content);
    return { canceled: false, recipe: saved };
  });

  ipcMain.handle('autodom:demo-preset', (_e, kind) => getDemoPreset(kind));
}

async function createAppWindow() {
  const userDataDir = process.env.AUTODOM_DATA_DIR || app.getPath('userData');
  jobStore = new JobStore(path.join(userDataDir, 'autodom-jobs.json'));
  recipeStore = new RecipeStore(path.join(userDataDir, 'autodom-recipes.json'));
  vaultStore = new VaultStore(path.join(userDataDir, 'autodom-vault.json'), createVaultCodec());
  demoServer = await startDemoServer();

  const browserSession = session.fromPartition('persist:autodom-browser');
  const cleanUa = browserSession
    .getUserAgent()
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s*autodom-browser\/[^\s]+/gi, '');
  DESKTOP_UA = cleanUa;
  browserSession.setUserAgent(cleanUa);

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 320,
    minHeight: 480,
    show: process.env.AUTODOM_HEADLESS !== '1',
    title: 'AutoDOM Browser',
    backgroundColor: '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, 'preload-shell.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.on('resize', () => layoutActiveTab());
  mainWindow.on('show', () => layoutActiveTab());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.on('before-input-event', (_event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape') {
      emergencyStop(activeTabId);
    }
  });

  registerIpcHandlers();
  await mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  createTab(demoServer.baseUrl, true);
}

app.whenReady().then(async () => {
  await createAppWindow();

  // Optional automated E2E driver when launched with AUTODOM_E2E=1
  if (process.env.AUTODOM_E2E === '1') {
    const { runElectronSelfTest } = require('../../tests/electron-driver');
    runElectronSelfTest({
      app,
      mainWindow,
      getActiveTab: () => tabs.get(activeTabId),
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
    }).catch((err) => {
      console.error('E2E FAILED:', err);
      app.exit(1);
    });
  }
});

app.on('window-all-closed', async () => {
  if (demoServer) {
    await demoServer.close().catch(() => {});
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
