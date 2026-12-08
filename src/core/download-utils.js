(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomDownloadUtils = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const DOWNLOADABLE_EXTENSIONS = new Set([
    'pdf',
    'xlsx',
    'xls',
    'csv',
    'docx',
    'doc',
    'zip',
    'png',
    'jpg',
    'jpeg',
    'webp',
    'gif',
    'mp4',
    'webm',
    'mov',
  ]);

  const DOC_EXTENSIONS = new Set(['pdf', 'xlsx', 'xls', 'csv', 'docx', 'doc', 'zip']);
  const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);
  const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mov']);
  const MEDIA_EXTENSIONS = new Set([...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS]);
  const DEFAULT_MULTIPART_THRESHOLD_BYTES = 2 * 1024 * 1024; // 2 MB

  const MIME_TO_EXT = {
    'application/pdf': 'pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
    'application/vnd.ms-excel': 'xls',
    'text/csv': 'csv',
    'application/csv': 'csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/msword': 'doc',
    'application/zip': 'zip',
    'application/x-zip-compressed': 'zip',
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
  };

  // Explicit compliance guard: reject torrent / magnet / YouTube stream extraction URLs
  const DISALLOWED_SCHEMES = new Set(['magnet:', 'bittorrent:']);
  const DISALLOWED_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
    'googlevideo.com',
  ]);

  function parseUrlSafe(raw) {
    try {
      return new URL(String(raw || ''));
    } catch {
      return null;
    }
  }

  function isClientGeneratedUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim().toLowerCase();
    return trimmed.startsWith('blob:') || trimmed.startsWith('data:');
  }

  function isDisallowedHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    if (!h) return false;
    const parts = h.split('.').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      if (DISALLOWED_HOSTS.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  }

  function isStoreCompliantDownloadUrl(rawUrl, options = {}) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    for (const scheme of DISALLOWED_SCHEMES) {
      if (lower.startsWith(scheme)) return false;
    }
    if (options && options.allowClientUrls && (lower.startsWith('blob:') || lower.startsWith('data:'))) {
      return true;
    }
    const u = parseUrlSafe(trimmed);
    if (!u) return false;
    if (!/^https?:$/i.test(u.protocol)) return false;
    if (isDisallowedHost(u.hostname)) return false;
    if (/\.torrent(?:$|\?|#)/i.test(u.pathname)) return false;
    return true;
  }

  function canonicalizeDownloadKey(rawUrl, redirectAliases = null) {
    const raw = String(rawUrl || '').trim();
    if (!raw) return '';
    const lower = raw.toLowerCase();
    if (lower.startsWith('blob:') || lower.startsWith('data:')) {
      return raw.split('#')[0];
    }
    const normalizeHttp = (input) => {
      const u = parseUrlSafe(input);
      if (!u) return String(input || '').split('#')[0];
      u.hash = '';
      if (u.search === '?') u.search = '';
      return u.toString();
    };
    let current = normalizeHttp(raw);
    if (redirectAliases) {
      const visited = new Set([current]);
      for (let hop = 0; hop < 6; hop++) {
        const next =
          redirectAliases instanceof Map
            ? redirectAliases.get(current)
            : redirectAliases[current];
        if (!next || visited.has(next)) break;
        visited.add(next);
        current = normalizeHttp(next);
      }
    }
    return current;
  }

  function sanitizeFilename(name, fallback = 'download') {
    const cleaned = String(name || '')
      .replace(/[/\\?%*:|"<>]/g, '_')
      .replace(/[\r\n\t]+/g, ' ')
      .trim();
    return cleaned || fallback;
  }

  function parseContentDispositionFilename(header) {
    const raw = String(header || '');
    if (!raw) return '';
    const utfMatch = raw.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\r\n]+)/i);
    if (utfMatch && utfMatch[1]) {
      try {
        return sanitizeFilename(decodeURIComponent(utfMatch[1].replace(/^["']|["']$/g, '')));
      } catch {
        return sanitizeFilename(utfMatch[1]);
      }
    }
    const basicMatch = raw.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
    const val = (basicMatch && (basicMatch[1] || basicMatch[2])) || '';
    return val ? sanitizeFilename(val.trim().replace(/^["']|["']$/g, '')) : '';
  }

  function getExtensionFromUrl(rawUrl) {
    const u = parseUrlSafe(rawUrl);
    if (!u) return '';
    const pathPart = u.pathname || '';
    const match = pathPart.match(/\.([a-z0-9]{2,6})$/i);
    return match ? match[1].toLowerCase() : '';
  }

  function getExtensionFromFilename(filename) {
    const match = String(filename || '').match(/\.([a-z0-9]{2,6})$/i);
    return match ? match[1].toLowerCase() : '';
  }

  function parseDataUrlMeta(rawUrl) {
    const m = String(rawUrl || '').match(/^data:([^;,]+)?(?:;base64)?,/i);
    if (!m) return { mimeType: '' };
    return { mimeType: String(m[1] || '').trim().toLowerCase() };
  }

  function classifyDownloadableResource({
    url = '',
    mimeType = '',
    contentDisposition = '',
    filenameHint = '',
    forceAttachment = false,
    allowClientUrls = false,
  } = {}) {
    const trimmed = String(url || '').trim();
    const isClientUrl = isClientGeneratedUrl(trimmed);
    if (!isStoreCompliantDownloadUrl(trimmed, { allowClientUrls: allowClientUrls || isClientUrl })) {
      return { downloadable: false, reason: 'disallowed-or-non-http', ext: '', kind: '', filename: '' };
    }
    if (isClientUrl && !allowClientUrls && !forceAttachment) {
      // data:/blob: URLs still pass if they carry a known document/archive/spreadsheet/video/image MIME or filename extension
      const dataMeta = trimmed.toLowerCase().startsWith('data:') ? parseDataUrlMeta(trimmed) : { mimeType: '' };
      const probeMime = String(mimeType || dataMeta.mimeType || '').split(';')[0].trim().toLowerCase();
      const probeExt = MIME_TO_EXT[probeMime] || getExtensionFromFilename(filenameHint);
      if (!probeExt && probeMime !== 'application/octet-stream') {
        return { downloadable: false, reason: 'non-download-client-url', ext: '', kind: '', filename: '' };
      }
    }

    const dataMeta = trimmed.toLowerCase().startsWith('data:') ? parseDataUrlMeta(trimmed) : { mimeType: '' };
    const dispName = parseContentDispositionFilename(contentDisposition);
    const isAttachment = /attachment/i.test(String(contentDisposition || '')) || Boolean(forceAttachment);
    const cleanMime = String(mimeType || dataMeta.mimeType || '').split(';')[0].trim().toLowerCase();
    const mimeExt = MIME_TO_EXT[cleanMime] || '';
    const urlExt = isClientUrl ? '' : getExtensionFromUrl(trimmed);
    const hintExt = getExtensionFromFilename(dispName || filenameHint);

    let ext = '';
    if (hintExt && DOWNLOADABLE_EXTENSIONS.has(hintExt)) ext = hintExt;
    else if (urlExt && DOWNLOADABLE_EXTENSIONS.has(urlExt)) ext = urlExt;
    else if (mimeExt && DOWNLOADABLE_EXTENSIONS.has(mimeExt)) ext = mimeExt;

    if (!ext && !isAttachment) {
      return { downloadable: false, reason: 'unsupported-type', ext: '', kind: '', filename: '' };
    }

    const u = isClientUrl ? null : parseUrlSafe(trimmed);
    let rawSeg = '';
    if (u) {
      try {
        rawSeg = decodeURIComponent((u.pathname || '').split('/').pop() || '');
      } catch {
        rawSeg = (u.pathname || '').split('/').pop() || '';
      }
    }
    let filename = sanitizeFilename(dispName || filenameHint || rawSeg || 'portal-file');
    const resolvedExt = ext || hintExt || urlExt || mimeExt;
    if (resolvedExt && !getExtensionFromFilename(filename)) {
      filename = `${filename}.${resolvedExt}`;
    }

    let kind = 'document';
    if (MEDIA_EXTENSIONS.has(resolvedExt) || cleanMime.startsWith('image/') || cleanMime.startsWith('video/')) {
      kind = cleanMime.startsWith('video/') || VIDEO_EXTENSIONS.has(resolvedExt) ? 'video' : 'image';
    } else if (resolvedExt === 'xlsx' || resolvedExt === 'xls' || resolvedExt === 'csv') {
      kind = 'spreadsheet';
    } else if (resolvedExt === 'zip') {
      kind = 'archive';
    } else if (!DOC_EXTENSIONS.has(resolvedExt) && isAttachment) {
      kind = 'attachment';
    }

    return {
      downloadable: true,
      isClientUrl,
      ext: resolvedExt || 'bin',
      kind,
      filename,
      mimeType: cleanMime,
      isAttachment,
    };
  }

  function computeChunkRanges(totalBytes, maxParts = 8, minChunkSize = 16 * 1024) {
    const total = Number(totalBytes) || 0;
    const cap = Math.max(1, Math.min(8, Math.floor(Number(maxParts) || 8)));
    if (total <= 0) {
      return [{ index: 0, start: 0, end: -1, downloaded: 0, done: false }];
    }
    if (cap === 1 || total < minChunkSize * 2) {
      return [{ index: 0, start: 0, end: total - 1, downloaded: 0, done: false }];
    }

    const possibleParts = Math.floor(total / minChunkSize);
    const count = Math.max(1, Math.min(cap, possibleParts));
    const chunkSize = Math.ceil(total / count);
    const parts = [];
    for (let i = 0; i < count; i++) {
      const start = i * chunkSize;
      if (start >= total) break;
      const end = Math.min(total - 1, (i + 1) * chunkSize - 1);
      parts.push({ index: parts.length, start, end, downloaded: 0, done: false });
    }
    return parts;
  }

  function computeSmartChunkRanges(totalBytes, acceptRanges = false, options = {}) {
    const total = Number(totalBytes) || 0;
    const thresholdBytes =
      options.thresholdBytes !== undefined
        ? Math.max(0, Number(options.thresholdBytes) || 0)
        : DEFAULT_MULTIPART_THRESHOLD_BYTES;
    const minParts = Math.max(2, Math.min(6, Number(options.minParts) || 4));
    const maxParts = Math.max(minParts, Math.min(6, Number(options.maxParts) || 6));

    if (!acceptRanges || total <= thresholdBytes) {
      return {
        canMultiPart: false,
        parts: [{ index: 0, start: 0, end: total > 0 ? total - 1 : -1, downloaded: 0, done: false }],
      };
    }

    // Use 4 chunks for 2-8 MB and up to 6 chunks above 8 MB
    const preferredCount = total >= 8 * 1024 * 1024 ? maxParts : minParts;
    const parts = computeChunkRanges(total, preferredCount, 64 * 1024);
    return {
      canMultiPart: parts.length > 1,
      parts,
    };
  }

  function extractOnclickUrl(onclickCode = '') {
    const raw = String(onclickCode || '');
    if (!raw) return '';
    const navMatch = raw.match(/(?:location(?:\.href)?\s*=\s*|window\.open\s*\(\s*|download(?:File)?\s*\(\s*|export(?:Report|File|Csv|Pdf)?\s*\(\s*)['"]([^'"]+)['"]/i);
    if (navMatch && navMatch[1]) return navMatch[1].trim();
    const extMatch = raw.match(/['"]([^'"\s]+\.(?:pdf|xlsx|xls|csv|docx|doc|zip|png|jpg|jpeg|webp|gif|mp4|webm|mov)(?:\?[^'"]*)?)['"]/i);
    if (extMatch && extMatch[1]) return extMatch[1].trim();
    return '';
  }

  function resolveAbsoluteUrlSafe(raw, baseUrl) {
    const trimmed = String(raw || '').trim();
    if (!trimmed || trimmed === '#' || trimmed.toLowerCase().startsWith('javascript:')) return '';
    if (isClientGeneratedUrl(trimmed)) return trimmed;
    try {
      return baseUrl ? new URL(trimmed, baseUrl).toString() : new URL(trimmed).toString();
    } catch {
      return '';
    }
  }

  function captureElementThumbnail(doc, el, maxDim = 96) {
    if (!doc || !el || !doc.createElement) return '';
    try {
      const tag = (el.tagName || '').toLowerCase();
      let srcW = 0;
      let srcH = 0;
      if (tag === 'img') {
        if (!el.complete || !el.naturalWidth || !el.naturalHeight) return '';
        srcW = el.naturalWidth;
        srcH = el.naturalHeight;
      } else if (tag === 'video') {
        if ((el.readyState || 0) < 2 || !el.videoWidth || !el.videoHeight) return '';
        srcW = el.videoWidth;
        srcH = el.videoHeight;
      } else {
        return '';
      }
      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const w = Math.max(16, Math.round(srcW * scale));
      const h = Math.max(16, Math.round(srcH * scale));
      const canvas = doc.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) return '';
      ctx.drawImage(el, 0, 0, w, h);
      const out = canvas.toDataURL('image/jpeg', 0.68);
      return out && out.length <= 24000 ? out : '';
    } catch {
      return '';
    }
  }

  function extractPageFilesFromDocument(doc, baseUrl = '') {
    if (!doc || !doc.querySelectorAll) return [];
    const effectiveBase = baseUrl || (doc.location && doc.location.href) || '';
    const byKey = new Map();
    let inlineThumbCount = 0;
    const MAX_INLINE_THUMBS = 20;

    const consider = (
      rawHref,
      { hint = '', mimeHint = '', forceAttachment = false, source = 'link', sizeBytes = 0, dataUrl = '', thumbnailUrl = '' } = {}
    ) => {
      if (!rawHref) return;
      const trimmedHref = String(rawHref).trim();
      if (!trimmedHref || trimmedHref === '#' || trimmedHref.toLowerCase().startsWith('javascript:')) return;
      if (/^data:image\/svg\+xml/i.test(trimmedHref)) return;

      const resolved = resolveAbsoluteUrlSafe(trimmedHref, effectiveBase);
      if (!resolved) return;

      const info = classifyDownloadableResource({
        url: resolved,
        mimeType: mimeHint,
        filenameHint: hint,
        forceAttachment,
        allowClientUrls: Boolean(forceAttachment || isClientGeneratedUrl(resolved)),
      });
      if (!info.downloadable) return;

      let resolvedThumb = String(thumbnailUrl || '').trim();
      if (!resolvedThumb && info.kind === 'image') {
        if (/^data:image\//i.test(resolved) && resolved.length <= 180000) {
          resolvedThumb = resolved;
        } else if (/^https?:/i.test(resolved)) {
          resolvedThumb = resolved;
        }
      }

      const key = canonicalizeDownloadKey(resolved);
      const existing = byKey.get(key);
      if (!existing) {
        byKey.set(key, {
          url: resolved,
          canonicalKey: key,
          filename: info.filename,
          ext: info.ext,
          kind: info.kind,
          mimeType: info.mimeType || '',
          label: hint || info.filename,
          source,
          sizeBytes: Number(sizeBytes) || 0,
          referer: effectiveBase,
          dataUrl: dataUrl || (resolved.startsWith('data:') ? resolved : ''),
          thumbnailUrl: resolvedThumb,
        });
      } else if (resolvedThumb && !existing.thumbnailUrl) {
        existing.thumbnailUrl = resolvedThumb;
      }
    };

    const isAutoDomUi = (el) => Boolean(el && el.closest && el.closest('#__autodom-host, [data-autodom-ui="true"]'));

    doc.querySelectorAll('a[href], a[download]').forEach((a) => {
      if (isAutoDomUi(a)) return;
      const href = a.getAttribute('href') || a.getAttribute('data-download') || a.getAttribute('data-url') || '';
      const dlAttr = a.getAttribute('download');
      const hint = (dlAttr && dlAttr.trim()) || (a.getAttribute('aria-label') || '').trim() || (a.textContent || '').replace(/\s+/g, ' ').trim();
      const childImg = a.querySelector('img[src]');
      const childThumb = childImg ? resolveAbsoluteUrlSafe(childImg.getAttribute('src') || '', effectiveBase) : '';
      consider(href, {
        hint,
        mimeHint: a.getAttribute('type') || '',
        forceAttachment: a.hasAttribute('download'),
        source: isClientGeneratedUrl(href) ? 'blob' : 'link',
        thumbnailUrl: childThumb,
      });
    });

    // Capture download/export buttons and elements with data-download / data-url / onclick download handlers
    doc
      .querySelectorAll(
        'button[data-download], button[data-url], button[data-href], button[data-file], button[formaction], button[onclick], a[onclick], [role="button"][data-download], [role="button"][data-url], [download][data-url], input[type="button"][onclick]'
      )
      .forEach((btn) => {
        if (isAutoDomUi(btn)) return;
        const candidateUrl =
          btn.getAttribute('data-download') ||
          btn.getAttribute('data-url') ||
          btn.getAttribute('data-href') ||
          btn.getAttribute('data-file') ||
          btn.getAttribute('formaction') ||
          extractOnclickUrl(btn.getAttribute('onclick') || '');
        if (!candidateUrl) return;
        const textHint = (btn.getAttribute('download') || btn.getAttribute('aria-label') || btn.getAttribute('value') || btn.textContent || '')
          .replace(/\s+/g, ' ')
          .trim();
        const looksDownloadAction =
          btn.hasAttribute('download') ||
          btn.hasAttribute('data-download') ||
          btn.hasAttribute('data-file') ||
          /(download|export|report|receipt|marksheet|csv|pdf|xlsx|xls|docx|zip)/i.test(textHint + ' ' + candidateUrl);
        consider(candidateUrl, {
          hint: textHint,
          forceAttachment: looksDownloadAction,
          source: isClientGeneratedUrl(candidateUrl) ? 'blob' : 'button',
        });
      });

    doc.querySelectorAll('img[src]').forEach((img) => {
      if (isAutoDomUi(img)) return;
      const w = Number(img.getAttribute('width') || img.naturalWidth || 0);
      const h = Number(img.getAttribute('height') || img.naturalHeight || 0);
      if ((w > 0 && w <= 2) && (h > 0 && h <= 2)) return; // skip 1x1 pixels
      let thumb = '';
      if (inlineThumbCount < MAX_INLINE_THUMBS) {
        thumb = captureElementThumbnail(doc, img, 96);
        if (thumb) inlineThumbCount += 1;
      }
      consider(img.getAttribute('src') || '', {
        hint: img.getAttribute('alt') || '',
        source: 'image',
        thumbnailUrl: thumb,
      });
    });

    doc.querySelectorAll('video').forEach((video) => {
      if (isAutoDomUi(video)) return;
      const posterUrl = resolveAbsoluteUrlSafe(video.getAttribute('poster') || '', effectiveBase);
      let thumb = posterUrl;
      if (!thumb && inlineThumbCount < MAX_INLINE_THUMBS) {
        thumb = captureElementThumbnail(doc, video, 96);
        if (thumb) inlineThumbCount += 1;
      }
      const src = video.getAttribute('src');
      if (src) consider(src, { source: 'video', thumbnailUrl: thumb });
      video.querySelectorAll('source[src]').forEach((s) => {
        consider(s.getAttribute('src') || '', {
          mimeHint: s.getAttribute('type') || '',
          source: 'video',
          thumbnailUrl: thumb,
        });
      });
    });

    doc.querySelectorAll('embed[src], object[data]').forEach((el) => {
      if (isAutoDomUi(el)) return;
      consider(el.getAttribute('src') || el.getAttribute('data') || '', {
        mimeHint: el.getAttribute('type') || '',
        source: 'embed',
      });
    });

    // Include runtime-captured blob/data/anchor-click/XHR/fetch items from this document's window
    const win = doc.defaultView;
    const runtimeList = win && Array.isArray(win.__autodomCapturedFiles) ? win.__autodomCapturedFiles : [];
    for (const item of runtimeList) {
      if (!item || !item.url) continue;
      const key = canonicalizeDownloadKey(item.url);
      const prev = byKey.get(key);
      if (prev) {
        byKey.set(key, {
          ...prev,
          ...item,
          canonicalKey: key,
          label: item.label || prev.label,
          thumbnailUrl: item.thumbnailUrl || prev.thumbnailUrl || '',
        });
      } else {
        byKey.set(key, { ...item, canonicalKey: key, thumbnailUrl: item.thumbnailUrl || '' });
      }
    }

    return Array.from(byKey.values());
  }

  function installPageFileCaptureHooks(win, onDetected) {
    if (!win || !win.document) return false;
    const isGenericFileName = (name) => /^portal[-_]file(?:\.[^.]+)?$/i.test(String(name || '').trim());
    const emit = (item) => {
      if (!item || !item.url) return;
      if (!Array.isArray(win.__autodomCapturedFiles)) {
        win.__autodomCapturedFiles = [];
      }
      const key = canonicalizeDownloadKey(item.url);
      const entry = {
        ...item,
        canonicalKey: key,
        referer: item.referer || (win.location && win.location.href) || '',
        userAgent: item.userAgent || (win.navigator && win.navigator.userAgent) || '',
      };
      const idx = win.__autodomCapturedFiles.findIndex((x) => (x.canonicalKey || canonicalizeDownloadKey(x.url)) === key);
      let mergedEntry = entry;
      if (idx >= 0) {
        const prev = win.__autodomCapturedFiles[idx];
        mergedEntry = { ...prev, ...entry };
        if (prev.filename && !isGenericFileName(prev.filename) && (!entry.filename || isGenericFileName(entry.filename))) {
          mergedEntry.filename = prev.filename;
          mergedEntry.label = prev.label || prev.filename;
        }
        win.__autodomCapturedFiles[idx] = mergedEntry;
      } else {
        win.__autodomCapturedFiles.push(mergedEntry);
      }
      const cb = win.__autodomOnFileDetected || onDetected;
      if (typeof cb === 'function') {
        try {
          cb(mergedEntry);
        } catch {
          // ignore callback errors
        }
      }
    };

    if (typeof onDetected === 'function') {
      win.__autodomOnFileDetected = onDetected;
      if (Array.isArray(win.__autodomCapturedFiles)) {
        for (const existing of win.__autodomCapturedFiles) {
          try {
            onDetected(existing);
          } catch {
            // ignore
          }
        }
      }
    }

    if (win.__autodomPageFileHooksInstalled) {
      return true;
    }
    win.__autodomPageFileHooksInstalled = true;

    const blobMetaMap = new Map();
    const readBlobAsDataUrl = (blob, callback) => {
      if (!blob || typeof win.FileReader !== 'function') return callback('');
      if (Number(blob.size || 0) > 12 * 1024 * 1024) return callback('');
      try {
        const reader = new win.FileReader();
        reader.onloadend = () => callback(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => callback('');
        reader.readAsDataURL(blob);
      } catch {
        callback('');
      }
    };

    const recordClientDownload = (rawUrl, filenameHint = '', mimeHint = '', source = 'blob') => {
      const urlStr = String(rawUrl || '').trim();
      if (!urlStr) return;
      const meta = blobMetaMap.get(urlStr) || {};
      if (filenameHint && !isGenericFileName(filenameHint)) {
        meta.filename = filenameHint;
      }
      const effMime = mimeHint || meta.mimeType || '';
      const info = classifyDownloadableResource({
        url: urlStr,
        mimeType: effMime,
        filenameHint: filenameHint || meta.filename || '',
        forceAttachment: true,
        allowClientUrls: true,
      });
      if (!info.downloadable) return;
      const payload = {
        url: urlStr,
        filename: info.filename,
        ext: info.ext,
        kind: info.kind,
        mimeType: info.mimeType || effMime,
        sizeBytes: Number(meta.sizeBytes) || (urlStr.startsWith('data:') ? urlStr.length : 0),
        source,
        label: filenameHint || info.filename,
        dataUrl: meta.dataUrl || (urlStr.startsWith('data:') ? urlStr : ''),
      };
      emit(payload);
      if (meta.blob && !payload.dataUrl && !meta.reading) {
        meta.reading = true;
        readBlobAsDataUrl(meta.blob, (dataUrl) => {
          if (dataUrl) {
            meta.dataUrl = dataUrl;
            const latestName = meta.filename || payload.filename;
            emit({ ...payload, filename: latestName, label: latestName, dataUrl });
          }
        });
      }
    };

    if (win.URL && typeof win.URL.createObjectURL === 'function') {
      const origCreate = win.URL.createObjectURL.bind(win.URL);
      win.URL.createObjectURL = function (obj) {
        const blobUrl = origCreate(obj);
        try {
          if (obj && typeof obj === 'object' && typeof obj.size === 'number') {
            const mime = String(obj.type || '').split(';')[0].trim().toLowerCase();
            const isDocOrMedia = Boolean(MIME_TO_EXT[mime] || mime === 'application/octet-stream' || mime.startsWith('text/csv'));
            const rec = {
              blob: obj,
              mimeType: mime,
              sizeBytes: Number(obj.size) || 0,
              filename: typeof obj.name === 'string' ? obj.name : '',
              dataUrl: '',
              reading: false,
            };
            blobMetaMap.set(blobUrl, rec);
            if (isDocOrMedia) {
              recordClientDownload(blobUrl, rec.filename, mime, 'blob');
            }
          }
        } catch {
          // keep native behavior intact
        }
        return blobUrl;
      };
    }

    const inspectAnchorElement = (el, source = 'anchor-click') => {
      if (!el || el.tagName !== 'A') return;
      if (el.closest && el.closest('#__autodom-host, [data-autodom-ui="true"]')) return;
      const rawHref = el.getAttribute('href') || el.href || '';
      if (!rawHref || rawHref.startsWith('javascript:') || rawHref === '#') return;
      const dlAttr = el.getAttribute('download') || '';
      const hasDownload = el.hasAttribute('download');
      const isClient = isClientGeneratedUrl(rawHref);
      if (hasDownload || isClient) {
        recordClientDownload(rawHref, dlAttr || el.textContent.trim(), el.getAttribute('type') || '', isClient ? 'blob' : source);
        return;
      }
      try {
        const resolved = new win.URL(rawHref, win.location.href).toString();
        const info = classifyDownloadableResource({
          url: resolved,
          mimeType: el.getAttribute('type') || '',
          filenameHint: dlAttr || (el.textContent || '').trim(),
          forceAttachment: hasDownload,
        });
        if (info.downloadable) {
          emit({
            url: resolved,
            filename: info.filename,
            ext: info.ext,
            kind: info.kind,
            mimeType: info.mimeType || '',
            sizeBytes: 0,
            source,
            label: dlAttr || info.filename,
          });
        }
      } catch {
        // ignore invalid href
      }
    };

    if (win.HTMLAnchorElement && win.HTMLAnchorElement.prototype && typeof win.HTMLAnchorElement.prototype.click === 'function') {
      const origClick = win.HTMLAnchorElement.prototype.click;
      win.HTMLAnchorElement.prototype.click = function () {
        try {
          inspectAnchorElement(this, 'anchor-click');
        } catch {
          // ignore
        }
        return origClick.apply(this, arguments);
      };
    }

    win.document.addEventListener(
      'click',
      (ev) => {
        try {
          const anchor = ev.target && ev.target.closest ? ev.target.closest('a[href], a[download]') : null;
          if (anchor) inspectAnchorElement(anchor, 'link');
        } catch {
          // ignore
        }
      },
      true
    );

    const inspectNetworkHeaders = (respUrl, mimeType, contentDisposition, sizeBytes, acceptRanges) => {
      const info = classifyDownloadableResource({
        url: respUrl,
        mimeType,
        contentDisposition,
      });
      if (!info.downloadable) return;
      emit({
        url: respUrl,
        filename: info.filename,
        ext: info.ext,
        kind: info.kind,
        mimeType: info.mimeType || mimeType,
        sizeBytes: Number(sizeBytes) || 0,
        acceptRanges: Boolean(acceptRanges),
        source: 'network',
        label: info.filename,
      });
    };

    if (typeof win.fetch === 'function') {
      const origFetch = win.fetch.bind(win);
      win.fetch = function () {
        return origFetch.apply(win, arguments).then((res) => {
          try {
            if (res && res.ok && res.headers) {
              const url = res.url || (arguments[0] && arguments[0].url) || String(arguments[0] || '');
              const absUrl = url ? new win.URL(url, win.location.href).toString() : '';
              if (absUrl) {
                inspectNetworkHeaders(
                  absUrl,
                  (res.headers.get('content-type') || '').split(';')[0].trim(),
                  res.headers.get('content-disposition') || '',
                  Number(res.headers.get('content-length') || 0),
                  /bytes/i.test(res.headers.get('accept-ranges') || '')
                );
              }
            }
          } catch {
            // never disrupt page fetch
          }
          return res;
        });
      };
    }

    if (win.XMLHttpRequest && win.XMLHttpRequest.prototype) {
      const origSend = win.XMLHttpRequest.prototype.send;
      win.XMLHttpRequest.prototype.send = function () {
        this.addEventListener('load', () => {
          try {
            if (this.status >= 200 && this.status < 400 && this.responseURL) {
              inspectNetworkHeaders(
                this.responseURL,
                (this.getResponseHeader('content-type') || '').split(';')[0].trim(),
                this.getResponseHeader('content-disposition') || '',
                Number(this.getResponseHeader('content-length') || 0),
                /bytes/i.test(this.getResponseHeader('accept-ranges') || '')
              );
            }
          } catch {
            // ignore
          }
        });
        return origSend.apply(this, arguments);
      };
    }

    return true;
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '0 B';
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
    if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  function formatSpeed(bps) {
    const n = Number(bps) || 0;
    if (n <= 0) return '';
    return `${formatBytes(n)}/s`;
  }

  return {
    DOWNLOADABLE_EXTENSIONS,
    MIME_TO_EXT,
    DISALLOWED_HOSTS,
    DEFAULT_MULTIPART_THRESHOLD_BYTES,
    isClientGeneratedUrl,
    canonicalizeDownloadKey,
    isStoreCompliantDownloadUrl,
    sanitizeFilename,
    parseContentDispositionFilename,
    classifyDownloadableResource,
    computeChunkRanges,
    computeSmartChunkRanges,
    extractPageFilesFromDocument,
    installPageFileCaptureHooks,
    formatBytes,
    formatSpeed,
  };
});
