'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const {
  classifyDownloadableResource,
  computeChunkRanges,
  computeSmartChunkRanges,
  DEFAULT_MULTIPART_THRESHOLD_BYTES,
  isClientGeneratedUrl,
  isStoreCompliantDownloadUrl,
  sanitizeFilename,
} = require('../core/download-utils');

class DownloadEngine {
  constructor(options = {}) {
    this.store = options.browserDataStore;
    this.downloadsDir = options.downloadsDir || process.cwd();
    this.multiPartThresholdBytes =
      options.multiPartThresholdBytes !== undefined
        ? Math.max(0, Number(options.multiPartThresholdBytes) || 0)
        : DEFAULT_MULTIPART_THRESHOLD_BYTES;
    this.maxParts = Math.max(1, Math.min(8, Number(options.maxParts) || 6));
    this.minChunkSize = Math.max(1024, Number(options.minChunkSize) || 64 * 1024);
    this.maxConcurrentDownloads = Math.max(1, Number(options.maxConcurrentDownloads) || 3);
    this.getRequestHeaders = options.getRequestHeaders || (async () => ({}));
    this.onUpdated = options.onUpdated || (() => {});
    this.onToast = options.onToast || (() => {});
    this.activeRuns = new Map();
    this.pendingQueue = [];
    this.runningCount = 0;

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

  async resolveHeaders(url, { referer = '', cookie = '', userAgent = '', extraHeaders = {}, isPrivate = false, partition = '' } = {}) {
    const dyn = await this.getRequestHeaders({ url, referer, isPrivate, partition });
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

  decodeDataUrlBuffer(rawDataUrl) {
    const str = String(rawDataUrl || '');
    const commaIdx = str.indexOf(',');
    if (commaIdx < 0) throw new Error('Invalid data URL payload');
    const meta = str.slice(0, commaIdx);
    const body = str.slice(commaIdx + 1);
    if (/;base64/i.test(meta)) {
      return Buffer.from(body, 'base64');
    }
    try {
      return Buffer.from(decodeURIComponent(body), 'utf8');
    } catch {
      return Buffer.from(body, 'utf8');
    }
  }

  async probeResource(url, reqOpts, signal) {
    const knownSize = Number(reqOpts.knownSizeBytes) || 0;
    if (
      reqOpts.skipProbe ||
      reqOpts.knownAcceptRanges === false ||
      (knownSize > 0 && knownSize <= this.multiPartThresholdBytes)
    ) {
      return {
        finalUrl: url,
        status: 0,
        totalBytes: knownSize,
        acceptRanges: Boolean(reqOpts.knownAcceptRanges),
        mimeType: '',
        contentDisposition: '',
        skippedProbe: true,
      };
    }

    const headers = await this.resolveHeaders(url, reqOpts);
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
          skippedProbe: false,
        };
      }
    } catch (err) {
      if (err && err.message === 'ABORTED') throw err;
    }

    // Dynamic portals often reject HEAD (405/403) or consume tokens; fall back immediately
    // to a single persistent GET connection rather than issuing a Range 0-0 probe.
    return {
      finalUrl: url,
      status: 0,
      totalBytes: 0,
      acceptRanges: false,
      mimeType: '',
      contentDisposition: '',
      skippedProbe: true,
    };
  }

  _enqueueTask(task) {
    this.pendingQueue.push(task);
    this._drainQueue();
  }

  _drainQueue() {
    while (this.runningCount < this.maxConcurrentDownloads && this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift();
      const rec = this.store.getDownload(next.id);
      if (!rec || rec.state === 'paused' || rec.state === 'completed') continue;
      this.runningCount += 1;
      Promise.resolve()
        .then(() => next.run())
        .catch(() => {})
        .finally(() => {
          this.runningCount = Math.max(0, this.runningCount - 1);
          this._drainQueue();
        });
    }
  }

  async enqueue({
    url,
    filename = '',
    mimeType = '',
    referer = '',
    cookie = '',
    userAgent = '',
    extraHeaders = {},
    sizeBytes = 0,
    acceptRanges = undefined,
    dataUrl = '',
    isPrivate = false,
    partition = '',
  } = {}) {
    const rawUrl = String(url || '').trim();
    const isClient = isClientGeneratedUrl(rawUrl) || Boolean(dataUrl);
    if (!isClient && !isStoreCompliantDownloadUrl(rawUrl)) {
      throw new Error('URL rejected by store compliance or scheme filter');
    }

    const classified = classifyDownloadableResource({
      url: rawUrl,
      mimeType,
      filenameHint: filename,
      forceAttachment: true,
      allowClientUrls: isClient,
    });
    const initialName = filename || classified.filename || 'download';
    const savePath = this.allocateUniquePath(initialName);

    const record = this.store.addDownload({
      filename: path.basename(savePath),
      url: rawUrl,
      referer,
      mimeType: mimeType || classified.mimeType || '',
      totalBytes: Number(sizeBytes) || 0,
      receivedBytes: 0,
      savePath,
      state: 'queued',
      acceptRanges: Boolean(acceptRanges),
      partsCount: 1,
      parts: [],
      speedBps: 0,
      error: '',
      isPrivate: Boolean(isPrivate),
    });

    this.onToast({ message: `Starting ${record.filename}` });
    this.emitUpdate();

    const reqOpts = {
      referer,
      cookie,
      userAgent,
      extraHeaders,
      knownSizeBytes: Number(sizeBytes) || 0,
      knownAcceptRanges: acceptRanges,
      dataUrl: dataUrl || (rawUrl.startsWith('data:') ? rawUrl : ''),
      isPrivate,
      partition,
    };

    this._enqueueTask({
      id: record.id,
      run: () => this._startWorker(record.id, reqOpts),
    });
    return record;
  }

  async pause(id) {
    this.pendingQueue = this.pendingQueue.filter((t) => t.id !== id);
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
    if (this.activeRuns.has(id) || this.pendingQueue.some((t) => t.id === id)) return rec;

    this.store.updateDownload(id, {
      state: 'queued',
      error: '',
      speedBps: 0,
    });
    this.emitUpdate();

    this._enqueueTask({
      id,
      run: () =>
        this._startWorker(id, {
          referer: overrides.referer || rec.referer,
          cookie: overrides.cookie || '',
          userAgent: overrides.userAgent || '',
          extraHeaders: overrides.extraHeaders || {},
          isPrivate: Boolean(rec.isPrivate),
          partition: overrides.partition || '',
          isResume: true,
        }),
    });
    return this.store.getDownload(id);
  }

  async retry(id, overrides = {}) {
    return this.resume(id, overrides);
  }

  async cancel(id) {
    this.pendingQueue = this.pendingQueue.filter((t) => t.id !== id);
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

  async deleteFile(id) {
    this.pendingQueue = this.pendingQueue.filter((t) => t.id !== id);
    const run = this.activeRuns.get(id);
    if (run) {
      run.cancelled = true;
      run.controller.abort();
      await new Promise((r) => setTimeout(r, 40));
    }
    const rec = this.store.getDownload(id);
    if (!rec) {
      return { ok: false, deleted: false, missing: true, removedRecord: false, message: 'Download item not found' };
    }

    const filename = rec.filename || 'file';
    let deleted = false;
    let missing = true;

    if (rec.savePath) {
      const partPath = `${rec.savePath}.part`;
      if (fs.existsSync(partPath)) {
        try {
          fs.unlinkSync(partPath);
        } catch {
          // ignore part cleanup errors
        }
      }
      if (fs.existsSync(rec.savePath)) {
        missing = false;
        try {
          await fs.promises.unlink(rec.savePath);
          deleted = true;
        } catch (err) {
          const msg = err && err.message ? err.message : 'Unable to delete file';
          return { ok: false, deleted: false, missing: false, removedRecord: false, error: msg };
        }
      }
    }

    const removedRecord = this.store.deleteDownload(id);
    this.emitUpdate();
    return {
      ok: true,
      deleted,
      missing,
      removedRecord,
      message: deleted
        ? `Deleted ${filename} from device`
        : `${filename} was already deleted from storage; removed entry`,
    };
  }

  async _startWorker(id, reqOpts) {
    const rec = this.store.getDownload(id);
    if (!rec || rec.state === 'paused') return;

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
      // Handle client-generated data:/blob: payloads directly without HTTP round-trips
      const clientPayloadUrl = reqOpts.dataUrl || (String(rec.url || '').startsWith('data:') ? rec.url : '');
      if (isClientGeneratedUrl(rec.url) && !clientPayloadUrl) {
        throw new Error('Blob download expired or unreadable before save');
      }
      if (clientPayloadUrl) {
        this.ensureDownloadsDir();
        const buf = this.decodeDataUrlBuffer(clientPayloadUrl);
        await fs.promises.writeFile(rec.savePath, buf);
        this.store.updateDownload(id, {
          receivedBytes: buf.length,
          totalBytes: buf.length,
          acceptRanges: false,
          partsCount: 1,
          parts: [{ index: 0, start: 0, end: Math.max(0, buf.length - 1), downloaded: buf.length, done: true }],
          speedBps: 0,
          state: 'completed',
          error: '',
        });
        this.emitUpdate();
        this.onToast({ message: `Downloaded ${path.basename(rec.savePath)}` });
        return;
      }

      const probe = await this.probeResource(rec.url, reqOpts, controller.signal);
      if (runState.paused || runState.cancelled) return;

      const effectiveUrl = probe.finalUrl || rec.url;
      let finalSavePath = rec.savePath;
      let parts = Array.isArray(rec.parts) ? rec.parts.map((p) => ({ ...p })) : [];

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

      const canMultiPart =
        probe.acceptRanges &&
        probe.totalBytes > this.multiPartThresholdBytes;

      const resumingMultiPart =
        reqOpts.isResume &&
        canMultiPart &&
        parts.length > 1 &&
        fs.existsSync(`${finalSavePath}.part`) &&
        rec.totalBytes === probe.totalBytes;

      if (!resumingMultiPart) {
        if (canMultiPart) {
          parts =
            this.multiPartThresholdBytes > 0
              ? computeSmartChunkRanges(probe.totalBytes, true, {
                  thresholdBytes: this.multiPartThresholdBytes,
                  minParts: Math.min(4, this.maxParts),
                  maxParts: Math.min(6, this.maxParts),
                }).parts
              : computeChunkRanges(probe.totalBytes, this.maxParts, this.minChunkSize);
        } else {
          const singlePartPath = `${finalSavePath}.part`;
          const canResumeSingle =
            reqOpts.isResume &&
            rec.acceptRanges &&
            rec.receivedBytes > 0 &&
            fs.existsSync(singlePartPath);
          parts = [
            {
              index: 0,
              start: 0,
              end: probe.totalBytes > 0 ? probe.totalBytes - 1 : -1,
              downloaded: canResumeSingle ? Number(rec.receivedBytes) || 0 : 0,
              done: false,
            },
          ];
        }
      }

      let activePartPath = `${finalSavePath}.part`;
      const initialReceived = parts.reduce((sum, p) => sum + (Number(p.downloaded) || 0), 0);
      runState.lastWindowBytes = initialReceived;

      this.store.updateDownload(id, {
        filename: path.basename(finalSavePath),
        savePath: finalSavePath,
        mimeType: probe.mimeType || rec.mimeType,
        totalBytes: probe.totalBytes,
        receivedBytes: initialReceived,
        acceptRanges: canMultiPart || probe.acceptRanges,
        partsCount: parts.length,
        parts,
        state: 'in_progress',
      });
      this.emitUpdate();

      this.ensureDownloadsDir();
      if (resumingMultiPart || (reqOpts.isResume && initialReceived > 0 && fs.existsSync(activePartPath))) {
        fileHandle = await fs.promises.open(activePartPath, 'r+');
      } else {
        fileHandle = await fs.promises.open(activePartPath, 'w+');
        if (probe.totalBytes > 0 && canMultiPart) {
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
        if (canMultiPart || (part.index === 0 && offset > 0)) {
          headers.Range = `bytes=${offset}-${part.end >= 0 ? part.end : ''}`;
        }

        const { res, finalUrl: resolvedGetUrl } = await this.requestOnce(effectiveUrl, {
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
          await fileHandle.truncate(0);
        }

        // Capture real response headers when single-GET skipped HEAD
        if (!canMultiPart && part.index === 0) {
          const respLen = Number(res.headers['content-length'] || 0) || 0;
          const respMime = String(res.headers['content-type'] || '').split(';')[0].trim();
          const respDisp = String(res.headers['content-disposition'] || '');
          const respAcceptRanges = /bytes/i.test(String(res.headers['accept-ranges'] || ''));
          const patch = {};
          if (respLen > 0 && probe.totalBytes <= 0) {
            probe.totalBytes = status === 206 ? respLen + offset : respLen;
            part.end = probe.totalBytes - 1;
            patch.totalBytes = probe.totalBytes;
          }
          if (respMime) patch.mimeType = respMime;
          if (respAcceptRanges) patch.acceptRanges = true;
          if (!reqOpts.isResume && respDisp) {
            const dispMeta = classifyDownloadableResource({
              url: resolvedGetUrl || effectiveUrl,
              mimeType: respMime || probe.mimeType,
              contentDisposition: respDisp,
              forceAttachment: true,
            });
            if (dispMeta.filename && dispMeta.filename !== path.basename(finalSavePath)) {
              const nextSavePath = this.allocateUniquePath(dispMeta.filename);
              patch.filename = path.basename(nextSavePath);
              finalSavePath = nextSavePath;
            }
          }
          if (Object.keys(patch).length > 0) {
            this.store.updateDownload(id, patch);
            this.emitUpdate();
          }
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

      if (fs.existsSync(activePartPath)) {
        fs.renameSync(activePartPath, finalSavePath);
      }

      const finalReceived = parts.reduce((sum, p) => sum + (Number(p.downloaded) || 0), 0);
      const finalTotal = probe.totalBytes > 0 ? probe.totalBytes : finalReceived;
      this.store.updateDownload(id, {
        savePath: finalSavePath,
        filename: path.basename(finalSavePath),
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
