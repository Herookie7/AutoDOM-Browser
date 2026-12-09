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
  isClientGeneratedUrl,
  canonicalizeDownloadKey,
  classifyDownloadableResource,
  computeChunkRanges,
  computeSmartChunkRanges,
  extractPageFilesFromDocument,
  installPageFileCaptureHooks,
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

  assert.equal(isClientGeneratedUrl('blob:https://portal.example.edu/123'), true);
  const blobRes = classifyDownloadableResource({
    url: 'blob:https://portal.example.edu/123',
    mimeType: 'text/csv',
    filenameHint: 'marks-export.csv',
    forceAttachment: true,
    allowClientUrls: true,
  });
  assert.equal(blobRes.downloadable, true);
  assert.equal(blobRes.ext, 'csv');
  assert.equal(canonicalizeDownloadKey('https://Portal.EDU/file.pdf#top'), 'https://portal.edu/file.pdf');
});

test('extractPageFilesFromDocument and hooks capture DOM buttons, blob URLs, and anchor clicks', () => {
  const dom = new JSDOM(
    `<!DOCTYPE html><body>
      <a href="/docs/fee.pdf">Fee Receipt</a>
      <a href="https://cdn.example.com/marks.csv">Marks CSV</a>
      <button id="exp-btn" data-download="/api/export?id=7">Download Receipt</button>
      <img src="/assets/campus.png" width="400" height="200" alt="Campus" />
      <img src="https://tracker.example.com/pixel.png" width="1" height="1" />
      <video src="/media/lecture.mp4"></video>
      <a href="magnet:?xt=urn:btih:abc">Magnet</a>
      <a href="https://youtube.com/watch?v=123">Video</a>
      <div id="__autodom-host"><a href="/ignore.pdf">Internal</a></div>
    </body>`,
    { url: 'https://portal.example.edu/home' }
  );
  const win = dom.window;
  const captured = [];
  win.URL.createObjectURL = () => 'blob:https://portal.example.edu/blob-1';
  installPageFileCaptureHooks(win, (item) => captured.push(item));

  const blobUrl = win.URL.createObjectURL({ size: 24, type: 'text/csv', name: 'students.csv' });
  const a = win.document.createElement('a');
  a.href = blobUrl;
  a.download = 'students.csv';
  a.click();

  const files = extractPageFilesFromDocument(win.document, 'https://portal.example.edu/home');
  const urls = files.map((f) => f.url);
  assert.deepEqual(urls, [
    'https://portal.example.edu/docs/fee.pdf',
    'https://cdn.example.com/marks.csv',
    'https://portal.example.edu/api/export?id=7',
    'https://portal.example.edu/assets/campus.png',
    'https://portal.example.edu/media/lecture.mp4',
    'blob:https://portal.example.edu/blob-1',
  ]);
  assert.ok(captured.some((c) => c.url === 'blob:https://portal.example.edu/blob-1' && c.filename === 'students.csv'));
});

test('computeSmartChunkRanges uses 1 stream <= 2MB and 4-6 chunks > 2MB when Accept-Ranges is bytes', () => {
  const small = computeSmartChunkRanges(512 * 1024, true);
  assert.equal(small.canMultiPart, false);
  assert.equal(small.parts.length, 1);

  const noRange = computeSmartChunkRanges(5 * 1024 * 1024, false);
  assert.equal(noRange.canMultiPart, false);
  assert.equal(noRange.parts.length, 1);

  const med = computeSmartChunkRanges(4 * 1024 * 1024, true);
  assert.equal(med.canMultiPart, true);
  assert.equal(med.parts.length, 4);

  const big = computeSmartChunkRanges(12 * 1024 * 1024, true);
  assert.equal(big.canMultiPart, true);
  assert.equal(big.parts.length, 6);

  const parts = computeChunkRanges(256 * 1024, 8, 16 * 1024);
  assert.equal(parts.length, 8);
});

test('DownloadEngine uses 4-6 chunks (>2MB+Accept-Ranges), instant 1-GET streaming (dynamic portals), and saves data URLs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-dl-'));
  const storePath = path.join(tmpDir, 'browser-data.json');
  const dlDir = path.join(tmpDir, 'downloads');

  const bigPayload = crypto.randomBytes(2400 * 1024); // > 2MB
  const bigHash = crypto.createHash('sha256').update(bigPayload).digest('hex');
  const dynPayload = Buffer.from('%PDF-1.4\nDYNAMIC PORTAL EXPORT STREAMING\n');

  let rangeCalls = 0;
  let dynamicRangeCalls = 0;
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

    if (req.url.startsWith('/dynamic-export')) {
      if (req.headers.range) dynamicRangeCalls += 1;
      if (req.method === 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain' });
        res.end('HEAD Not Allowed');
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(dynPayload.length),
        'Content-Disposition': 'attachment; filename="dynamic-export.pdf"',
      });
      res.end(dynPayload);
      return;
    }

    if (req.method === 'HEAD') {
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': String(bigPayload.length),
        'Accept-Ranges': 'bytes',
        'Content-Disposition': 'attachment; filename="auth-bundle.zip"',
      });
      res.end();
      return;
    }

    const r = String(req.headers.range || '');
    if (r.startsWith('bytes=')) {
      rangeCalls += 1;
      const m = r.match(/bytes=(\d+)-(\d*)/);
      const start = parseInt(m[1], 10);
      const end = m[2] ? Math.min(bigPayload.length - 1, parseInt(m[2], 10)) : bigPayload.length - 1;
      const slice = bigPayload.subarray(start, end + 1);
      res.writeHead(206, {
        'Content-Type': 'application/zip',
        'Content-Length': String(slice.length),
        'Content-Range': `bytes ${start}-${end}/${bigPayload.length}`,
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

    res.writeHead(200, { 'Content-Length': String(bigPayload.length) });
    res.end(bigPayload);
  });

  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const store1 = new BrowserDataStore(storePath);
    const engine1 = new DownloadEngine({
      browserDataStore: store1,
      downloadsDir: dlDir,
      getRequestHeaders: async () => ({
        Cookie: 'session=valid_auth_cookie',
        Referer: 'https://portal.test/reports',
        'User-Agent': 'AutoDOM-Test/1.0',
      }),
    });

    // 1. >2MB Range-supported download -> 4-6 chunks
    const job1 = await engine1.enqueue({
      url: `${baseUrl}/bundle.zip`,
      filename: 'bundle.zip',
      referer: 'https://portal.test/reports',
    });
    const done1 = await waitForCond(() => {
      const d = store1.getDownload(job1.id);
      return d && d.state === 'completed' ? d : null;
    });
    assert.equal(unauthBlocked, 0);
    assert.ok(done1.partsCount >= 4 && done1.partsCount <= 6, `Expected 4-6 parts, got ${done1.partsCount}`);
    assert.equal(done1.acceptRanges, true);
    assert.equal(rangeCalls, done1.partsCount);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(done1.savePath)).digest('hex'), bigHash);

    // 2. Dynamic ERP endpoint (HEAD 405, no Accept-Ranges) -> immediate single GET without any Range request
    const dynJob = await engine1.enqueue({
      url: `${baseUrl}/dynamic-export?id=99`,
      filename: 'export.pdf',
      referer: 'https://portal.test/reports',
    });
    const dynDone = await waitForCond(() => {
      const d = store1.getDownload(dynJob.id);
      return d && d.state === 'completed' ? d : null;
    });
    assert.equal(dynamicRangeCalls, 0);
    assert.equal(dynDone.partsCount, 1);
    assert.equal(dynDone.filename, 'dynamic-export.pdf');
    assert.deepEqual(fs.readFileSync(dynDone.savePath), dynPayload);

    // 3. Client blob/data URL download
    const dataJob = await engine1.enqueue({
      url: 'blob:https://portal.test/local-csv',
      dataUrl: `data:text/csv;base64,${Buffer.from('id,val\n1,99\n').toString('base64')}`,
      filename: 'client.csv',
    });
    const dataDone = await waitForCond(() => {
      const d = store1.getDownload(dataJob.id);
      return d && d.state === 'completed' ? d : null;
    });
    assert.equal(fs.readFileSync(dataDone.savePath, 'utf8'), 'id,val\n1,99\n');

    // 4. Pause -> Restart -> Resume on >2MB chunked transfer
    throttleChunks = true;
    const job2 = await engine1.enqueue({
      url: `${baseUrl}/resumable.zip`,
      filename: 'resumable.zip',
      referer: 'https://portal.test/reports',
    });
    await waitForCond(() => {
      const d = store1.getDownload(job2.id);
      return d && d.receivedBytes > 1024 ? d : null;
    });
    await engine1.pause(job2.id);
    assert.equal(store1.getDownload(job2.id).state, 'paused');

    throttleChunks = false;
    const store2 = new BrowserDataStore(storePath);
    const engine2 = new DownloadEngine({
      browserDataStore: store2,
      downloadsDir: dlDir,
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
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(done2.savePath)).digest('hex'), bigHash);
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

test('extractPageFilesFromDocument captures thumbnailUrl for images, wrapped anchor images, and video posters', () => {
  const dom = new JSDOM(
    `<!DOCTYPE html><body>
      <img src="https://cdn.example.com/photo.webp" alt="Photo Preview" width="320" height="200" />
      <a href="/reports/annual.pdf"><img src="/thumbs/annual-cover.png" width="200" height="260" />Annual Report</a>
      <video src="/clips/lecture.webm" poster="/thumbs/lecture-poster.jpg"></video>
    </body>`,
    { url: 'https://portal.example.edu/gallery' }
  );
  const files = extractPageFilesFromDocument(dom.window.document, 'https://portal.example.edu/gallery');
  const byUrl = new Map(files.map((f) => [f.url, f]));

  const imgItem = byUrl.get('https://cdn.example.com/photo.webp');
  assert.ok(imgItem);
  assert.equal(imgItem.kind, 'image');
  assert.equal(imgItem.thumbnailUrl, 'https://cdn.example.com/photo.webp');

  const pdfWithThumb = byUrl.get('https://portal.example.edu/reports/annual.pdf');
  assert.ok(pdfWithThumb);
  assert.equal(pdfWithThumb.thumbnailUrl, 'https://portal.example.edu/thumbs/annual-cover.png');

  const videoWithPoster = byUrl.get('https://portal.example.edu/clips/lecture.webm');
  assert.ok(videoWithPoster);
  assert.equal(videoWithPoster.kind, 'video');
  assert.equal(videoWithPoster.thumbnailUrl, 'https://portal.example.edu/thumbs/lecture-poster.jpg');
});

test('DownloadEngine.cancel keeps disk file (Remove) while deleteFile deletes file from storage and removes entry', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autodom-dl-del-'));
  const storePath = path.join(tmpDir, 'browser-data.json');
  const dlDir = path.join(tmpDir, 'downloads');

  try {
    const store = new BrowserDataStore(storePath);
    const engine = new DownloadEngine({
      browserDataStore: store,
      downloadsDir: dlDir,
    });

    const jobKeep = await engine.enqueue({
      url: 'data:text/plain;base64,a2VlcC1tZQ==',
      filename: 'keep-on-disk.txt',
    });
    const jobDel = await engine.enqueue({
      url: 'data:text/plain;base64,ZGVsZXRlLW1l',
      filename: 'wipe-from-disk.txt',
    });

    const waitDone = async (id) => {
      for (let i = 0; i < 60; i++) {
        const d = store.getDownload(id);
        if (d && d.state === 'completed') return d;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`Download ${id} timed out`);
    };

    const doneKeep = await waitDone(jobKeep.id);
    const doneDel = await waitDone(jobDel.id);
    assert.equal(fs.existsSync(doneKeep.savePath), true);
    assert.equal(fs.existsSync(doneDel.savePath), true);

    // 1. Remove from list only -> file stays on disk
    const removedOnly = await engine.cancel(jobKeep.id);
    assert.equal(removedOnly, true);
    assert.equal(store.getDownload(jobKeep.id), null);
    assert.equal(fs.existsSync(doneKeep.savePath), true);

    // 2. Delete File -> deletes actual file from disk and removes entry
    const delRes = await engine.deleteFile(jobDel.id);
    assert.equal(delRes.ok, true);
    assert.equal(delRes.deleted, true);
    assert.equal(delRes.removedRecord, true);
    assert.equal(fs.existsSync(doneDel.savePath), false);
    assert.equal(store.getDownload(jobDel.id), null);

    // 3. Delete File when underlying file already disappeared -> clears entry gracefully
    const jobGone = await engine.enqueue({
      url: 'data:text/plain;base64,Z29uZQ==',
      filename: 'already-gone.txt',
    });
    const doneGone = await waitDone(jobGone.id);
    fs.unlinkSync(doneGone.savePath);
    const goneRes = await engine.deleteFile(jobGone.id);
    assert.equal(goneRes.ok, true);
    assert.equal(goneRes.deleted, false);
    assert.equal(goneRes.missing, true);
    assert.equal(goneRes.removedRecord, true);
    assert.equal(store.getDownload(jobGone.id), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
