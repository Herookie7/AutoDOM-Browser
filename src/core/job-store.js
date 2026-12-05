(function (root, factory) {
  const storage =
    typeof module === 'object' && module.exports
      ? require('./storage-adapter')
      : root.__AutoDomStorage;
  const api = factory(storage);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomJobStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (storage) {
  'use strict';

  function computeScopeKey(urlString, scopeMode = 'origin') {
    if (!urlString) return 'unknown';
    try {
      const u = new URL(urlString);
      if (scopeMode === 'origin_path') {
        return `${u.origin}${u.pathname}`;
      }
      return u.origin;
    } catch {
      return String(urlString).slice(0, 120);
    }
  }

  function formatEta(startedAt, completedCount, totalCount) {
    if (!startedAt || completedCount <= 0 || totalCount <= completedCount) return '';
    const elapsedMs = Date.now() - startedAt;
    if (elapsedMs < 300) return '';
    const perItemMs = elapsedMs / completedCount;
    const remainingSec = Math.ceil(((totalCount - completedCount) * perItemMs) / 1000);
    if (remainingSec < 60) return `~${remainingSec}s left`;
    const mins = Math.ceil(remainingSec / 60);
    return `~${mins}m left`;
  }

  class JobStore {
    constructor(filePathOrAdapter) {
      this.adapter = storage.resolveAdapter(filePathOrAdapter, 'autodom_jobs_v1');
      this.jobs = new Map();
      this.load();
    }

    load() {
      const parsed = this.adapter.read();
      if (parsed && Array.isArray(parsed.jobs)) {
        for (const job of parsed.jobs) {
          if (job && job.id) {
            this.jobs.set(job.id, job);
          }
        }
      }
    }

    save() {
      this.adapter.write({ version: 1, jobs: Array.from(this.jobs.values()) });
    }

    createJob({
      tabId,
      url,
      scopeMode = 'origin',
      name = '',
      script = '',
      rawData = '',
      totalCount = 0,
      submitGuard = true,
      errorMode = 'continue',
      persistent = true,
    }) {
      const scopeKey = computeScopeKey(url, scopeMode);
      for (const existing of this.jobs.values()) {
        if (existing.tabId === tabId && existing.active) {
          existing.active = false;
          if (['running', 'waiting_reload', 'resuming', 'submit_guard', 'paused'].includes(existing.status)) {
            existing.status = 'stopped';
          }
        }
      }

      const now = Date.now();
      const job = {
        id: storage.generateId(),
        tabId: tabId || null,
        url: url || '',
        scopeKey,
        scopeMode,
        name: name || `Job @ ${scopeKey}`,
        script,
        rawData,
        submitGuard: Boolean(submitGuard),
        errorMode: errorMode === 'pause' ? 'pause' : 'continue',
        persistent: Boolean(persistent),
        status: 'running',
        active: Boolean(persistent),
        currentStep: 'Starting…',
        totalCount: Number(totalCount) || 0,
        completedKeys: [],
        failedKeys: [],
        custom: {},
        logs: [{ ts: now, message: `Job started (${persistent ? 'Persistent Auto-Resume' : 'Single Run'})` }],
        startedAt: now,
        updatedAt: now,
        lastRunAt: now,
        runCount: 1,
      };

      this.jobs.set(job.id, job);
      this.save();
      return this.clone(job);
    }

    getJob(jobId) {
      const job = this.jobs.get(jobId);
      return job ? this.clone(job) : null;
    }

    findActiveJobForTabAndUrl(tabId, url) {
      for (const job of this.jobs.values()) {
        if (!job.active) continue;
        if (job.tabId !== tabId) continue;
        const currentScope = computeScopeKey(url, job.scopeMode);
        if (currentScope === job.scopeKey) {
          return this.clone(job);
        }
      }
      return null;
    }

    findLatestJobForScope(url, scopeMode = 'origin') {
      const scopeKey = computeScopeKey(url, scopeMode);
      const matches = Array.from(this.jobs.values())
        .filter((j) => j.scopeKey === scopeKey)
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
      return matches.length ? this.clone(matches[0]) : null;
    }

    listJobs() {
      return Array.from(this.jobs.values())
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .map((j) => this.clone(j));
    }

    markCompleted(jobId, key, meta) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      const k = String(key);
      if (!job.completedKeys.includes(k)) {
        job.completedKeys.push(k);
      }
      job.failedKeys = job.failedKeys.filter((f) => f.key !== k);
      if (meta && typeof meta === 'object') {
        job.custom = { ...job.custom, [`last_${k}`]: meta };
      }
      job.updatedAt = Date.now();
      this.save();
      return this.clone(job);
    }

    markFailed(jobId, key, reason) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      const k = String(key);
      const entry = { key: k, reason: String(reason || 'Failed'), ts: Date.now() };
      job.failedKeys = job.failedKeys.filter((f) => f.key !== k);
      job.failedKeys.push(entry);
      job.logs.push({ ts: entry.ts, message: `Failed [${k}]: ${entry.reason}` });
      if (job.logs.length > 200) job.logs = job.logs.slice(-200);
      job.updatedAt = entry.ts;
      this.save();
      return this.clone(job);
    }

    setStep(jobId, currentStep) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      job.currentStep = String(currentStep || '');
      job.updatedAt = Date.now();
      this.save();
      return this.clone(job);
    }

    setTotal(jobId, totalCount) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      job.totalCount = Math.max(0, Number(totalCount) || 0);
      job.updatedAt = Date.now();
      this.save();
      return this.clone(job);
    }

    saveCheckpoint(jobId, patch) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      job.custom = { ...job.custom, ...(patch || {}) };
      job.updatedAt = Date.now();
      this.save();
      return this.clone(job);
    }

    appendLog(jobId, message) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      const ts = Date.now();
      job.logs.push({ ts, message: String(message || '') });
      if (job.logs.length > 200) job.logs = job.logs.slice(-200);
      job.updatedAt = ts;
      this.save();
      return this.clone(job);
    }

    setStatus(jobId, status, extra = {}) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      job.status = status;
      if (['stopped', 'completed', 'error'].includes(status)) {
        job.active = false;
      } else if (extra.active !== undefined) {
        job.active = Boolean(extra.active);
      }
      if (extra.currentStep !== undefined) job.currentStep = String(extra.currentStep);
      if (extra.incrementRunCount) job.runCount = (job.runCount || 0) + 1;
      if (extra.lastRunAt) job.lastRunAt = extra.lastRunAt;
      if (extra.logMessage) {
        job.logs.push({ ts: Date.now(), message: extra.logMessage });
        if (job.logs.length > 200) job.logs = job.logs.slice(-200);
      }
      job.updatedAt = Date.now();
      this.save();
      return this.clone(job);
    }

    stopJob(jobId, reason = 'Stopped by user') {
      return this.setStatus(jobId, 'stopped', {
        active: false,
        currentStep: reason,
        logMessage: reason,
      });
    }

    stopAllActiveForTab(tabId, reason = 'Stopped by Kill Switch (Esc)') {
      const stopped = [];
      for (const job of this.jobs.values()) {
        if (job.tabId === tabId && (job.active || ['running', 'waiting_reload', 'resuming', 'submit_guard', 'paused'].includes(job.status))) {
          stopped.push(this.stopJob(job.id, reason));
        }
      }
      return stopped;
    }

    stopAllActive(reason = 'Stopped by Kill Switch (Esc)') {
      const stopped = [];
      for (const job of this.jobs.values()) {
        if (job.active || ['running', 'waiting_reload', 'resuming', 'submit_guard', 'paused'].includes(job.status)) {
          stopped.push(this.stopJob(job.id, reason));
        }
      }
      return stopped;
    }

    clearJob(jobId) {
      const deleted = this.jobs.delete(jobId);
      if (deleted) this.save();
      return deleted;
    }

    getHudSnapshot(jobId) {
      const job = this.jobs.get(jobId);
      if (!job) return null;
      const completedCount = job.completedKeys.length;
      const lastLog = job.logs.length ? job.logs[job.logs.length - 1].message : '';
      return {
        jobId: job.id,
        status: job.status,
        completedCount,
        totalCount: job.totalCount,
        failedCount: job.failedKeys.length,
        currentStep: job.currentStep,
        message: job.currentStep || lastLog,
        etaText: formatEta(job.startedAt, completedCount, job.totalCount),
      };
    }

    clone(job) {
      return JSON.parse(JSON.stringify(job));
    }
  }

  return {
    JobStore,
    computeScopeKey,
    formatEta,
  };
});
