'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const {
  classifyDownloadableResource,
  computeChunkRanges,
  isStoreCompliantDownloadUrl,
  sanitizeFilename,
} = require('../core/download-utils');

class DownloadEngine {
  constructor(options = {}) {
    this.store = options.browserDataStore;
    this.downloadsDir = options.downloadsDir || process.cwd();
    this.maxParts = Math.max(1, Math.min(8, Number(options.maxParts) || 8));
    this.minChunkSize = Math.max(1024, Number(options.minChunkSize) || 16 * 1024);
    this.getRequestHeaders = options.getRequestHeaders || (async () => ({}));
    this.onUpdated = options.onUpdated || (() => {});
    this.onToast = options.onToast || (() => {});
    this.activeRuns = new Map();

    if (this.store && typeof this.store.normalizeInterruptedDownloadsOnBoot === 'function') {
      this.store.normalizeInterruptedDownloadsOnBoot();
    }
  }

  emitUpdate(throttledRun = null) {
    const now = Date.now();
    if (throttledRun) {
      if (now - (throttledRun.lastEmitAt || 0) < 120) return;
      throttledRun.lastEmitAt = now;
    }
    this.onUpdated(this.store.listDownloads());
  }

  ensureDownloadsDir() {
    fs.mkdirSync(this.downloadsDir, { recursive: true });
  }

  allocateUniquePath(desiredFilename) {
    this.ensureDownloadsDir();
    const safe = sanitizeFilename(desiredFilename, 'download');
    const ext = path.extname(safe);
    const stem = ext ? safe.slice(0, -ext.length) : safe;
    let candidate = path.join(this.downloadsDir, safe);
    let idx = 1;
    while (fs.existsSync(candidate) || fs.existsSync(`${candidate}.part`)) {
      candidate = path.join(this.downloadsDir, `${stem} (${idx})${ext}`);
      idx += 1;
    }
    return candidate;
  }

  async resolveHeaders(url, { referer = '', cookie = '', userAgent = '', extraHeaders = {}, isPrivate = false, partition = '', containerId = '' } = {}) {
    const dyn = await this.getRequestHeaders({ url, referer, isPrivate, partition, containerId });
    const merged = {
      ...(dyn || {}),
      ...(extraHeaders || {}),
    };
    if (cookie && !merged.Cookie && !merged.cookie) merged.Cookie = cookie;
    if (referer && !merged.Referer && !merged.referer) merged.Referer = referer;
    if (userAgent && !merged['User-Agent'] && !merged['user-agent']) merged['User-Agent'] = userAgent;
    return merged;
  }

  requestOnce(url, { method = 'GET', headers = {}, signal = null, redirectLeft = 5 } = {}) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) {
        return reject(new Error('ABORTED'));
      }
      let parsed;
      try {
        parsed = new URL(url);
      } catch {
        return reject(new Error('Invalid download URL'));
      }
      const mod = parsed.protocol === 'https:' ? https : http;
      const req = mod.request(
        parsed,
        { method, headers },
        async (res) => {
          const status = res.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectLeft > 0) {
            res.resume();
            try {
              const nextUrl = new URL(res.headers.location, parsed).toString();
              if (!isStoreCompliantDownloadUrl(nextUrl)) {
                return reject(new Error('Disallowed redirect URL'));
              }
              const nextHeaders = await this.resolveHeaders(nextUrl, {
                referer: headers.Referer || headers.referer || parsed.toString(),
                userAgent: headers['User-Agent'] || headers['user-agent'] || '',
              });
              // Preserve Range header across redirects if set
              if (headers.Range) nextHeaders.Range = headers.Range;
              const redirected = await this.requestOnce(nextUrl, {
                method: status === 303 ? 'GET' : method,
                headers: nextHeaders,
                signal,
                redirectLeft: redirectLeft - 1,
              });
              resolve(redirected);
            } catch (err) {
              reject(err);
            }
            return;
          }
          resolve({ res, finalUrl: parsed.toString() });
        }
      );

      const onAbort = () => {
        req.destroy(new Error('ABORTED'));
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        req.once('close', () => signal.removeEventListener('abort', onAbort));
      }
      req.on('error', reject);
      req.end();
    });
  }

  async probeResource(url, reqOpts, signal) {
    let headers = await this.resolveHeaders(url, reqOpts);
    try {
      const { res, finalUrl } = await this.requestOnce(url, { method: 'HEAD', headers, signal });
      const status = res.statusCode || 0;
      res.resume();
      if (status >= 200 && status < 300) {
        const len = Number(res.headers['content-length'] || 0);
        const acceptRanges = /bytes/i.test(String(res.headers['accept-ranges'] || ''));
        return {
          finalUrl,
          status,
          totalBytes: Number.isFinite(len) && len > 0 ? len : 0,
          acceptRanges,
          mimeType: String(res.headers['content-type'] || '').split(';')[0].trim(),
          contentDisposition: String(res.headers['content-disposition'] || ''),
        };
      }
    } catch (err) {
      if (err && err.message === 'ABORTED') throw err;
    }

    // Fallback probe using single-byte GET Range
    headers = await this.resolveHeaders(url, reqOpts);
    const { res, finalUrl } = await this.requestOnce(url, {
      method: 'GET',
      headers: { ...headers, Range: 'bytes=0-0' },
      signal,
    });
    const status = res.statusCode || 0;
    const contentRange = String(res.headers['content-range'] || '');
    const acceptHeader = String(res.headers['accept-ranges'] || '');
    const mimeType = String(res.headers['content-type'] || '').split(';')[0].trim();
    const contentDisposition = String(res.headers['content-disposition'] || '');
    let totalBytes = Number(res.headers['content-length'] || 0) || 0;
    let acceptRanges = false;

    if (status === 206) {
      acceptRanges = true;
      const match = contentRange.match(/\/(\d+)\s*$/);
      if (match) totalBytes = Number(match[1]) || totalBytes;
    } else if (/bytes/i.test(acceptHeader) && totalBytes > 0) {
      acceptRanges = true;
    }

    res.destroy();

    if (status >= 400) {
      throw new Error(`HTTP ${status}`);
    }

    return {
      finalUrl,
      status,
      totalBytes,
      acceptRanges,
      mimeType,
      contentDisposition,
    };
  }

  async enqueue({
    url,
    filename = '',
    mimeType = '',
    referer = '',
    cookie = '',
    userAgent = '',
    extraHeaders = {},
    isPrivate = false,
    partition = '',
    containerId = 'default',
  } = {}) {
    if (!isStoreCompliantDownloadUrl(url)) {
      throw new Error('URL rejected by store compliance or scheme filter');
    }

    const classified = classifyDownloadableResource({
      url,
      mimeType,
      filenameHint: filename,
      forceAttachment: true,
    });
    const initialName = filename || classified.filename || 'download';
    const savePath = this.allocateUniquePath(initialName);

    const record = this.store.addDownload({
      filename: path.basename(savePath),
      url,
      referer,
      mimeType: mimeType || classified.mimeType || '',
      totalBytes: 0,
      receivedBytes: 0,
      savePath,
      state: 'in_progress',
      acceptRanges: false,
      partsCount: 1,
      parts: [],
      speedBps: 0,
      error: '',
      isPrivate: Boolean(isPrivate),
      containerId: String(containerId || 'default'),
    });

    this.onToast({ message: `Starting ${record.filename}` });
    this.emitUpdate();

    // Start async without unhandled rejection
    this._startWorker(record.id, { referer, cookie, userAgent, extraHeaders, isPrivate, partition, containerId }).catch(() => {});
    return record;
  }

  async pause(id) {
    const run = this.activeRuns.get(id);
    if (run) {
      run.paused = true;
      run.controller.abort();
    }
    const updated = this.store.updateDownload(id, {
      state: 'paused',
      speedBps: 0,
    });
    this.emitUpdate();
    return updated;
  }

  async resume(id, overrides = {}) {
    const rec = this.store.getDownload(id);
    if (!rec) return null;
    if (rec.state === 'completed') return rec;
    if (this.activeRuns.has(id)) return rec;

    this.store.updateDownload(id, {
      state: 'in_progress',
      error: '',
      speedBps: 0,
    });
    this.emitUpdate();

    this._startWorker(id, {
      referer: overrides.referer || rec.referer,
      cookie: overrides.cookie || '',
      userAgent: overrides.userAgent || '',
      extraHeaders: overrides.extraHeaders || {},
      isPrivate: Boolean(rec.isPrivate),
      partition: overrides.partition || '',
      containerId: rec.containerId || 'default',
      isResume: true,
    }).catch(() => {});
    return this.store.getDownload(id);
  }

  async retry(id, overrides = {}) {
    return this.resume(id, overrides);
  }

  async cancel(id) {
    const run = this.activeRuns.get(id);
    if (run) {
      run.cancelled = true;
      run.controller.abort();
    }
    const rec = this.store.getDownload(id);
    if (rec && rec.savePath) {
      const partPath = `${rec.savePath}.part`;
      if (fs.existsSync(partPath)) {
        try {
          fs.unlinkSync(partPath);
        } catch {
          // ignore
        }
      }
    }
    const ok = this.store.deleteDownload(id);
    this.emitUpdate();
    return ok;
  }

  async _startWorker(id, reqOpts) {
    const rec = this.store.getDownload(id);
    if (!rec) return;

    const controller = new AbortController();
    const runState = {
      id,
      controller,
      paused: false,
      cancelled: false,
      lastEmitAt: 0,
      lastWindowAt: Date.now(),
      lastWindowBytes: 0,
      speedBps: 0,
    };
    this.activeRuns.set(id, runState);

    let fileHandle = null;
    try {
      const probe = await this.probeResource(rec.url, reqOpts, controller.signal);
      if (runState.paused || runState.cancelled) return;

      const effectiveUrl = probe.finalUrl || rec.url;
      let finalSavePath = rec.savePath;
      let parts = Array.isArray(rec.parts) ? rec.parts.map((p) => ({ ...p })) : [];
      const partPath = `${finalSavePath}.part`;

      // Update filename if server sent Content-Disposition on initial fetch
      if (!reqOpts.isResume && probe.contentDisposition) {
        const dispMeta = classifyDownloadableResource({
          url: effectiveUrl,
          mimeType: probe.mimeType,
          contentDisposition: probe.contentDisposition,
          forceAttachment: true,
        });
        if (dispMeta.filename && dispMeta.filename !== path.basename(finalSavePath)) {
          finalSavePath = this.allocateUniquePath(dispMeta.filename);
        }
      }
      const activePartPath = `${finalSavePath}.part`;

      const canMultiPart =
        probe.acceptRanges &&
        probe.totalBytes >= this.minChunkSize * 2;

      const resumingMultiPart =
        reqOpts.isResume &&
        canMultiPart &&
        parts.length > 0 &&
        fs.existsSync(activePartPath) &&
        rec.totalBytes === probe.totalBytes;

      if (!resumingMultiPart) {
        parts = canMultiPart
          ? computeChunkRanges(probe.totalBytes, this.maxParts, this.minChunkSize)
          : [{ index: 0, start: 0, end: probe.totalBytes > 0 ? probe.totalBytes - 1 : -1, downloaded: 0, done: false }];
      }

      const initialReceived = parts.reduce((sum, p) => sum + (Number(p.downloaded) || 0), 0);
      runState.lastWindowBytes = initialReceived;

      this.store.updateDownload(id, {
        filename: path.basename(finalSavePath),
        savePath: finalSavePath,
        mimeType: probe.mimeType || rec.mimeType,
        totalBytes: probe.totalBytes,
        receivedBytes: initialReceived,
        acceptRanges: canMultiPart,
        partsCount: parts.length,
        parts,
        state: 'in_progress',
      });
      this.emitUpdate();

      this.ensureDownloadsDir();
      if (resumingMultiPart) {
        fileHandle = await fs.promises.open(activePartPath, 'r+');
      } else {
        fileHandle = await fs.promises.open(activePartPath, 'w+');
        if (probe.totalBytes > 0) {
          await fileHandle.truncate(probe.totalBytes);
        }
      }

      const updateProgress = () => {
        const receivedBytes = parts.reduce((sum, p) => sum + (Number(p.downloaded) || 0), 0);
        const now = Date.now();
        const dt = Math.max(0.15, (now - runState.lastWindowAt) / 1000);
        if (dt >= 0.4) {
          const delta = Math.max(0, receivedBytes - runState.lastWindowBytes);
          runState.speedBps = Math.round(delta / dt);
          runState.lastWindowAt = now;
          runState.lastWindowBytes = receivedBytes;
        }
        this.store.updateDownload(id, {
          receivedBytes,
          parts,
          speedBps: runState.speedBps,
        });
        this.emitUpdate(runState);
      };

      const runPart = async (part) => {
        if (part.done) return;
        const offset = part.start + (Number(part.downloaded) || 0);
        if (part.end >= 0 && offset > part.end) {
          part.done = true;
          return;
        }
        const headers = await this.resolveHeaders(effectiveUrl, reqOpts);
        if (canMultiPart || (part.end >= 0 && offset > 0)) {
          headers.Range = `bytes=${offset}-${part.end >= 0 ? part.end : ''}`;
        }

        const { res } = await this.requestOnce(effectiveUrl, {
          method: 'GET',
          headers,
          signal: controller.signal,
        });
        const status = res.statusCode || 0;
        if (status >= 400) {
          res.resume();
          throw new Error(`HTTP ${status}`);
        }
        if (headers.Range && status === 200 && offset > 0) {
          if (canMultiPart || part.index > 0) {
            res.resume();
            throw new Error('Range request rejected (200 OK instead of 206)');
          }
          part.downloaded = 0;
        }

        let writePos = part.start + part.downloaded;
        for await (const chunk of res) {
          if (controller.signal.aborted || runState.paused || runState.cancelled) {
            throw new Error('ABORTED');
          }
          const maxWritable =
            part.end >= 0 ? Math.max(0, part.end - writePos + 1) : chunk.length;
          const slice = maxWritable < chunk.length ? chunk.subarray(0, maxWritable) : chunk;
          if (slice.length > 0) {
            await fileHandle.write(slice, 0, slice.length, writePos);
            writePos += slice.length;
            part.downloaded += slice.length;
            updateProgress();
          }
          if (part.end >= 0 && writePos > part.end) {
            break;
          }
        }
        part.done = true;
        updateProgress();
      };

      const partPromises = parts.map((p) => runPart(p));
      try {
        await Promise.all(partPromises);
      } catch (workerErr) {
        controller.abort();
        await Promise.allSettled(partPromises);
        throw workerErr;
      }

      if (runState.paused || runState.cancelled) return;

      await fileHandle.close();
      fileHandle = null;

      // Move completed .part file to final target path
      if (fs.existsSync(activePartPath)) {
        fs.renameSync(activePartPath, finalSavePath);
      }

      const finalReceived = parts.reduce((sum, p) => sum + (Number(p.downloaded) || 0), 0);
      const finalTotal = probe.totalBytes > 0 ? probe.totalBytes : finalReceived;
      this.store.updateDownload(id, {
        receivedBytes: finalTotal,
        totalBytes: finalTotal,
        parts,
        speedBps: 0,
        state: 'completed',
        error: '',
      });
      this.emitUpdate();
      this.onToast({ message: `Downloaded ${path.basename(finalSavePath)}` });
    } catch (err) {
      if (fileHandle) {
        try {
          await fileHandle.close();
        } catch {
          // ignore
        }
        fileHandle = null;
      }
      if (runState.cancelled) return;
      if (runState.paused) {
        const latest = this.store.getDownload(id);
        this.store.updateDownload(id, {
          state: 'paused',
          speedBps: 0,
          parts: latest ? latest.parts : [],
        });
        this.emitUpdate();
        return;
      }
      const msg = err && err.message ? err.message : String(err);
      this.store.updateDownload(id, {
        state: 'error',
        speedBps: 0,
        error: msg === 'ABORTED' ? 'Interrupted' : msg,
      });
      this.emitUpdate();
      this.onToast({ type: 'warn', message: `Download failed (${msg})` });
    } finally {
      if (fileHandle) {
        try {
          await fileHandle.close();
        } catch {
          // ignore
        }
      }
      this.activeRuns.delete(id);
    }
  }
}

module.exports = { DownloadEngine };
