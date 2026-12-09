'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { BrowserDataStore, isHistoryExcludedUrl } = require('../src/core/browser-data-store');
const {
  shouldBlockRequest,
  isThirdPartyRequest,
  normalizeBlockedRequestKey,
  recordBlockedRequestForTab,
} = require('../src/core/content-blocker');

test('BrowserDataStore manages bookmarks with folders, search, pinned portals, and toggle', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-bdata-'));
  const store = new BrowserDataStore(path.join(tmpDir, 'browser-data.json'));

  const b1 = store.addBookmark({
    title: 'ERP Marks Portal',
    url: 'https://portal.example.edu/marks',
    folder: 'University',
  });
  const b2 = store.addBookmark({
    title: 'HR Dashboard',
    url: 'https://hr.example.com/',
    folder: 'Work',
  });

  assert.ok(store.listFolders().includes('University'));
  assert.equal(store.listBookmarks({ folder: 'University' }).length, 1);
  assert.equal(store.listBookmarks({ query: 'marks' }).length, 1);
  assert.equal(store.findBookmarkByUrl('https://portal.example.edu/marks').id, b1.id);

  // Toggle removes existing bookmark
  const toggledOff = store.toggleBookmark({ url: 'https://portal.example.edu/marks' });
  assert.equal(toggledOff.bookmarked, false);
  assert.equal(store.listBookmarks().length, 1);

  // Pinned portals
  store.pinPortal({ title: 'HR', url: 'https://hr.example.com/' });
  assert.equal(store.listPinned().length, 1);
  store.unpinPortal('https://hr.example.com/');
  assert.equal(store.listPinned().length, 0);
  assert.equal(store.deleteBookmark(b2.id), true);
});

test('BrowserDataStore records normal history, ignores Private/Incognito visits, and supports downloads + per-site Shields', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-bdata2-'));
  const store = new BrowserDataStore(path.join(tmpDir, 'browser-data.json'));

  // Incognito visit MUST NOT be saved
  const priv = store.recordVisit({ url: 'https://secret.example.com/bank', title: 'Private', isPrivate: true });
  assert.equal(priv, null);
  assert.equal(store.searchHistory().length, 0);

  // Excludes internal, file, data/blob, and localhost/127.0.0.1 placeholder URLs from History
  assert.equal(isHistoryExcludedUrl('http://127.0.0.1:41234/portal/marks'), true);
  assert.equal(isHistoryExcludedUrl('http://localhost:3000/'), true);
  assert.equal(isHistoryExcludedUrl('file:///android_asset/autodom/renderer/start.html'), true);
  assert.equal(isHistoryExcludedUrl('autodom://home'), true);
  assert.equal(isHistoryExcludedUrl('https://portal.example.edu/marks'), false);

  assert.equal(store.recordVisit({ url: 'http://127.0.0.1:41234/', title: 'Local', isPrivate: false }), null);
  assert.equal(store.recordVisit({ url: 'http://localhost:5173/test', title: 'Dev', isPrivate: false }), null);
  assert.equal(store.recordVisit({ url: 'file:///tmp/start.html', title: 'Start Page', isPrivate: false }), null);
  assert.equal(store.recordVisit({ url: 'autodom://start', title: 'Start', isPrivate: false }), null);
  assert.equal(store.searchHistory().length, 0);

  // Normal visits persist and search cleanly
  store.recordVisit({ url: 'https://portal.example.edu/login', title: 'Staff Login', isPrivate: false });
  store.recordVisit({ url: 'https://portal.example.edu/marks', title: 'Marks Entry', isPrivate: false });
  assert.equal(store.searchHistory('marks').length, 1);

  // Downloads tracking
  const dl = store.addDownload({
    filename: 'marks-report.csv',
    url: 'https://portal.example.edu/report.csv',
    totalBytes: 2048,
    state: 'in_progress',
  });
  store.updateDownload(dl.id, { receivedBytes: 2048, state: 'completed', savePath: '/tmp/marks-report.csv' });
  assert.equal(store.listDownloads()[0].state, 'completed');

  // Shields per-origin override inherits defaults cleanly
  const defaultShield = store.getShieldsForOrigin('https://portal.example.edu/marks');
  assert.equal(defaultShield.shieldsEnabled, true);
  assert.equal(defaultShield.blockAdsTrackers, true);

  store.setShieldsForOrigin('https://portal.example.edu', { blockPopups: false, isolateThirdParty: false, darkMode: 'amoled' });
  const reloaded = new BrowserDataStore(path.join(tmpDir, 'browser-data.json'));
  const siteShield = reloaded.getShieldsForOrigin('https://portal.example.edu/other');
  assert.equal(siteShield.blockAdsTrackers, true);
  assert.equal(siteShield.blockPopups, false);
  assert.equal(siteShield.isolateThirdParty, false);
  assert.equal(siteShield.darkMode, 'amoled');
  assert.equal(siteShield.siteDarkMode, 'amoled');
  assert.equal(reloaded.getShieldsForOrigin('https://other.example.com/').darkMode, 'off');
  assert.equal(reloaded.getShieldsForOrigin('https://other.example.com/').siteDarkMode, 'auto');

  // App theme switches default dark mode for shell, start page, and 'auto' sites while preserving explicit per-site overrides
  reloaded.setAppTheme('dark');
  assert.equal(reloaded.getAppTheme(), 'dark');
  assert.equal(reloaded.getShieldsForOrigin('https://other.example.com/').darkMode, 'dark');
  assert.equal(reloaded.getShieldsForOrigin('https://portal.example.edu/other').darkMode, 'amoled');
  reloaded.setShieldsForOrigin('https://portal.example.edu', { darkMode: 'auto' });
  assert.equal(reloaded.getShieldsForOrigin('https://portal.example.edu/other').darkMode, 'dark');
  assert.equal(reloaded.getShieldsForOrigin('https://portal.example.edu/other').siteDarkMode, 'auto');
  reloaded.setAppTheme('off');
  assert.equal(reloaded.getAppTheme(), 'off');

  reloaded.clearHistory('all');
  assert.equal(reloaded.searchHistory().length, 0);
});

test('ContentBlocker blocks ad/tracker hosts and 3rd-party telemetry without touching first-party portal requests', () => {
  const pageUrl = 'https://portal.example.edu/marks';
  const shieldsOn = { shieldsEnabled: true, blockAdsTrackers: true };
  const shieldsOff = { shieldsEnabled: false, blockAdsTrackers: true };

  assert.equal(isThirdPartyRequest('https://www.google-analytics.com/analytics.js', pageUrl), true);
  assert.equal(isThirdPartyRequest('https://api.portal.example.edu/marks', pageUrl), false);

  // Blocks known ad & tracker requests when enabled
  assert.equal(shouldBlockRequest('https://www.google-analytics.com/analytics.js', pageUrl, shieldsOn).blocked, true);
  assert.equal(shouldBlockRequest('https://stats.doubleclick.net/pixel', pageUrl, shieldsOn).blocked, true);
  assert.equal(shouldBlockRequest('https://metrics.vendor.com/beacon', pageUrl, shieldsOn).blocked, true);

  // Allows first-party scripts and localhost sandbox
  assert.equal(shouldBlockRequest('https://portal.example.edu/assets/analytics.js', pageUrl, shieldsOn).blocked, false);
  assert.equal(shouldBlockRequest('http://127.0.0.1:4512/portal/marks', pageUrl, shieldsOn).blocked, false);

  // Respects per-site Shields toggle off
  assert.equal(shouldBlockRequest('https://www.google-analytics.com/analytics.js', pageUrl, shieldsOff).blocked, false);
});

test('ContentBlocker deduplicates Shorts/telemetry polling per navigation session and resets cleanly', () => {
  assert.equal(
    normalizeBlockedRequestKey('https://www.youtube.com/api/stats/playback/?docid=abc&ei=111&cpn=x1'),
    'www.youtube.com/api/stats/playback'
  );
  assert.equal(
    normalizeBlockedRequestKey('https://www.youtube.com/api/stats/playback?docid=def&ei=222&cpn=x2'),
    'www.youtube.com/api/stats/playback'
  );

  const tabState = { blockedCount: 0, blockedTrackerKeys: new Set() };
  assert.equal(recordBlockedRequestForTab(tabState, 'https://www.youtube.com/api/stats/qoe?ei=1&seq=1'), true);
  assert.equal(recordBlockedRequestForTab(tabState, 'https://www.youtube.com/api/stats/qoe?ei=2&seq=2'), false);
  assert.equal(recordBlockedRequestForTab(tabState, 'https://www.youtube.com/api/stats/qoe/?ei=3&seq=3'), false);
  assert.equal(recordBlockedRequestForTab(tabState, 'https://doubleclick.net/pagead/view?cb=1'), true);
  assert.equal(tabState.blockedCount, 2);

  // Respects maxKeys cap
  assert.equal(recordBlockedRequestForTab(tabState, 'https://metrics.vendor.com/beacon?a=1', 2), false);
  assert.equal(tabState.blockedCount, 2);
});

test('BrowserDataStore normalizes bookmark group casing, lists defaults + custom groups, and updates groups cleanly', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-bmgroups-'));
  const store = new BrowserDataStore(path.join(tmpDir, 'browser-data.json'));

  const first = store.addBookmark({
    title: 'Student Results',
    url: 'https://uni.example.edu/results',
    folder: 'University',
  });
  // Case-insensitive match reuses canonical 'University'
  const second = store.addBookmark({
    title: 'Exam Timetable',
    url: 'https://uni.example.edu/timetable',
    folder: '  university ',
  });

  assert.equal(second.folder, 'University');
  const folders = store.listFolders();
  assert.ok(folders.includes('General'));
  assert.ok(folders.includes('Portals'));
  assert.ok(folders.includes('University'));
  assert.equal(folders.filter((f) => f.toLowerCase() === 'university').length, 1);

  assert.equal(store.listBookmarks({ folder: 'All' }).length, 2);
  assert.equal(store.listBookmarks({ folder: 'University' }).length, 2);
  assert.equal(store.listBookmarks({ folder: 'university' }).length, 2);

  // Editing existing bookmark by id moves group consistently
  const updated = store.addBookmark({
    id: first.id,
    title: 'Student Results',
    url: 'https://uni.example.edu/results',
    folder: 'Work Docs',
  });
  assert.equal(updated.id, first.id);
  assert.equal(updated.folder, 'Work Docs');
  assert.equal(store.listBookmarks({ folder: 'University' }).length, 1);
  assert.equal(store.listBookmarks({ folder: 'Work Docs' }).length, 1);
  assert.equal(store.listBookmarks({ folder: 'All' }).length, 2);
});

test('BrowserDataStore supports global darkenPages toggle while preserving per-site overrides', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-darken-'));
  const store = new BrowserDataStore(path.join(tmpDir, 'browser-data.json'));

  store.setAppTheme('dark');
  assert.equal(store.getDefaultShields().darkenPages, true);
  assert.equal(store.getShieldsForOrigin('https://bright.example.com/').darkMode, 'dark');

  // Disabling global darkenPages keeps browser chrome Dark while leaving bright sites light unless overridden
  store.setShieldsForOrigin('', { darkenPages: false });
  assert.equal(store.getAppTheme(), 'dark');
  assert.equal(store.getDefaultShields().darkenPages, false);
  assert.equal(store.getShieldsForOrigin('https://bright.example.com/').darkenPages, false);
  assert.equal(store.getShieldsForOrigin('https://bright.example.com/').darkMode, 'off');

  // Explicit per-site override still works when global darkenPages is off
  store.setShieldsForOrigin('https://forced.example.com/', { darkMode: 'amoled' });
  assert.equal(store.getShieldsForOrigin('https://forced.example.com/').darkMode, 'amoled');

  // Persisted across reload
  const reloaded = new BrowserDataStore(path.join(tmpDir, 'browser-data.json'));
  assert.equal(reloaded.getShieldsForOrigin('https://bright.example.com/').darkMode, 'off');
  assert.equal(reloaded.getShieldsForOrigin('https://forced.example.com/').darkMode, 'amoled');

  // Re-enabling darkenPages resumes dark mode on auto sites
  reloaded.updateDefaultShields({ darkenPages: true });
  assert.equal(reloaded.getShieldsForOrigin('https://bright.example.com/').darkMode, 'dark');
});
