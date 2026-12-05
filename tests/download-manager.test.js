'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const http = require('http');
const { JSDOM } = require('jsdom');

const {
  isStoreCompliantDownloadUrl,
  classifyDownloadableResource,
  computeChunkRanges,
  extractPageFilesFromDocument,
} = require('../src/core/download-utils');
const { BrowserDataStore } = require('../src/core/browser-data-store');
const { DownloadEngine } = require('../src/main/download-engine');
const { shouldBlockRequest } = require('../src/core/content-blocker');
const { distillDocument } = require('../src/core/distiller');

function waitForCond(fn, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      const val = fn();
      if (val) return resolve(val);
      if (Date.now() - start > timeoutMs) return reject(new Error('Timeout waiting for condition'));
      setTimeout(tick, 20);
    };
    tick();
  });
}

test('download-utils enforces store compliance and classifies all 8 target formats', () => {
  assert.equal(isStoreCompliantDownloadUrl('https://portal.example.edu/files/report.pdf'), true);
  assert.equal(isStoreCompliantDownloadUrl('magnet:?xt=urn:btih:123456'), false);
  assert.equal(isStoreCompliantDownloadUrl('https://example.org/linux.iso.torrent'), false);
  assert.equal(isStoreCompliantDownloadUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), false);
  assert.equal(isStoreCompliantDownloadUrl('https://youtu.be/dQw4w9WgXcQ'), false);

  for (const ext of ['pdf', 'xlsx', 'csv', 'docx', 'zip', 'png', 'jpg', 'mp4']) {
    const res = classifyDownloadableResource({ url: `https://erp.example.com/export/file.${ext}` });
    assert.equal(res.downloadable, true, `Should accept .${ext}`);
    assert.equal(res.ext, ext);
  }

  const dispRes = classifyDownloadableResource({
    url: 'https://erp.example.com/download?id=42',
    mimeType: 'application/octet-stream',
    contentDisposition: 'attachment; filename="Q3-Marks.xlsx"',
  });
  assert.equal(dispRes.downloadable, true);
  assert.equal(dispRes.filename, 'Q3-Marks.xlsx');
  assert.equal(dispRes.ext, 'xlsx');
});

test('extractPageFilesFromDocument finds portal documents & media while ignoring tracking pixels & AutoDOM UI', () => {
  const dom = new JSDOM(
    `<!DOCTYPE html><body>
      <a href="/docs/fee.pdf">Fee Receipt</a>
      <a href="https://cdn.example.com/marks.csv">Marks CSV</a>
      <img src="/assets/campus.png" width="400" height="200" alt="Campus" />
      <img src="https://tracker.example.com/pixel.png" width="1" height="1" />
      <video src="/media/lecture.mp4"></video>
      <a href="magnet:?xt=urn:btih:abc">Magnet</a>
      <a href="https://youtube.com/watch?v=123">Video</a>
      <div id="__autodom-host"><a href="/ignore.pdf">Internal</a></div>
    </body>`,
    { url: 'https://portal.example.edu/home' }
  );
  const files = extractPageFilesFromDocument(dom.window.document, 'https://portal.example.edu/home');
  const urls = files.map((f) => f.url);
  assert.deepEqual(urls, [
    'https://portal.example.edu/docs/fee.pdf',
    'https://cdn.example.com/marks.csv',
    'https://portal.example.edu/assets/campus.png',
    'https://portal.example.edu/media/lecture.mp4',
  ]);
});

test('computeChunkRanges plans contiguous disjoint 8-part byte ranges', () => {
  const parts = computeChunkRanges(256 * 1024, 8, 16 * 1024);
  assert.equal(parts.length, 8);
  let cursor = 0;
  for (const p of parts) {
    assert.equal(p.start, cursor);
    assert.ok(p.end >= p.start);
    cursor = p.end + 1;
  }
  assert.equal(cursor, 256 * 1024);
});

test('DownloadEngine attaches Cookie/Referer/UA, downloads in 8 parallel chunks, and supports Pause + Restart + Resume', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-dl-'));
  const storePath = path.join(tmpDir, 'browser-data.json');
  const dlDir = path.join(tmpDir, 'downloads');

  const payload = crypto.randomBytes(256 * 1024);
  const expectedHash = crypto.createHash('sha256').update(payload).digest('hex');

  let rangeCalls = 0;
  let unauthBlocked = 0;
  let throttleChunks = false;

  const server = http.createServer((req, res) => {
    const cookie = req.headers.cookie || '';
    const referer = req.headers.referer || '';
    const ua = req.headers['user-agent'] || '';

    if (!cookie.includes('session=valid_auth_cookie') || !referer.includes('portal.test') || !ua.includes('AutoDOM')) {
      unauthBlocked += 1;
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }

    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(payload.length),
        'Accept-Ranges': 'bytes',
        'Content-Disposition': 'attachment; filename="auth-report.pdf"',
      });
      res.end();
      return;
    }

    const r = String(req.headers.range || '');
    if (r.startsWith('bytes=')) {
      rangeCalls += 1;
      const m = r.match(/bytes=(\d+)-(\d*)/);
      const start = parseInt(m[1], 10);
      const end = m[2] ? Math.min(payload.length - 1, parseInt(m[2], 10)) : payload.length - 1;
      const slice = payload.subarray(start, end + 1);
      res.writeHead(206, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${end}/${payload.length}`,
        'Accept-Ranges': 'bytes',
      });
      if (!throttleChunks) {
        res.end(slice);
      } else {
        const mid = Math.floor(slice.length / 2);
        res.write(slice.subarray(0, mid));
        setTimeout(() => {
          if (!res.destroyed) res.end(slice.subarray(mid));
        }, 120);
      }
      return;
    }

    res.writeHead(200, { 'Content-Length': String(payload.length) });
    res.end(payload);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const store1 = new BrowserDataStore(storePath);
    const engine1 = new DownloadEngine({
      browserDataStore: store1,
      downloadsDir: dlDir,
      maxParts: 8,
      minChunkSize: 16 * 1024,
      getRequestHeaders: async () => ({
        Cookie: 'session=valid_auth_cookie',
        Referer: 'https://portal.test/reports',
        'User-Agent': 'AutoDOM-Test/1.0',
      }),
    });

    // 1. Concurrent 8-part authenticated download
    const job1 = await engine1.enqueue({
      url: `${baseUrl}/report.pdf`,
      filename: 'report.pdf',
      referer: 'https://portal.test/reports',
    });
    const done1 = await waitForCond(() => {
      const d = store1.getDownload(job1.id);
      return d && d.state === 'completed' ? d : null;
    });
    assert.equal(unauthBlocked, 0);
    assert.equal(done1.partsCount, 8);
    assert.equal(done1.acceptRanges, true);
    assert.equal(rangeCalls, 8);
    const gotHash1 = crypto.createHash('sha256').update(fs.readFileSync(done1.savePath)).digest('hex');
    assert.equal(gotHash1, expectedHash);

    // 2. Pause -> Simulate App Restart (new BrowserDataStore & DownloadEngine) -> Resume
    throttleChunks = true;
    const job2 = await engine1.enqueue({
      url: `${baseUrl}/resumable.pdf`,
      filename: 'resumable.pdf',
      referer: 'https://portal.test/reports',
    });
    await waitForCond(() => {
      const d = store1.getDownload(job2.id);
      return d && d.receivedBytes > 1024 ? d : null;
    });
    await engine1.pause(job2.id);
    const pausedRec = store1.getDownload(job2.id);
    assert.equal(pausedRec.state, 'paused');

    // Re-open store & engine (simulating app restart)
    throttleChunks = false;
    const store2 = new BrowserDataStore(storePath);
    const engine2 = new DownloadEngine({
      browserDataStore: store2,
      downloadsDir: dlDir,
      maxParts: 8,
      minChunkSize: 16 * 1024,
      getRequestHeaders: async () => ({
        Cookie: 'session=valid_auth_cookie',
        Referer: 'https://portal.test/reports',
        'User-Agent': 'AutoDOM-Test/1.0',
      }),
    });
    await engine2.resume(job2.id);
    const done2 = await waitForCond(() => {
      const d = store2.getDownload(job2.id);
      return d && d.state === 'completed' ? d : null;
    });
    const gotHash2 = crypto.createHash('sha256').update(fs.readFileSync(done2.savePath)).digest('hex');
    assert.equal(gotHash2, expectedHash);
  } finally {
    await new Promise((r) => server.close(r));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Host-based Shields block ad hosts cleanly and distillDocument strips ad DOM containers', () => {
  const shieldsOn = { shieldsEnabled: true, blockAdsTrackers: true };
  assert.equal(shouldBlockRequest('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js', 'https://portal.edu', shieldsOn).blocked, true);
  assert.equal(shouldBlockRequest('https://sub.analytics.tiktok.com/i18n/pixel/events.js', 'https://portal.edu', shieldsOn).blocked, true);
  assert.equal(shouldBlockRequest('https://portal.edu/api/marks', 'https://portal.edu', shieldsOn).blocked, false);

  const dom = new JSDOM(`<!DOCTYPE html><body>
    <form><label for="mark">Internal Marks</label><input id="mark" name="mark" type="text" /></form>
    <ins class="adsbygoogle" data-ad-slot="12345"><a href="https://ads.doubleclick.net/click" class="btn">Sponsored</a></ins>
  </body>`);

  const clean = distillDocument(dom.window.document, { url: 'https://portal.edu', stripAdsTrackers: true });
  assert.equal(clean.fields.length, 1);
  assert.equal(clean.fields[0].name, 'mark');

  const unfiltered = distillDocument(dom.window.document, { url: 'https://portal.edu', stripAdsTrackers: false });
  assert.equal(unfiltered.fields.length, 2);
});
