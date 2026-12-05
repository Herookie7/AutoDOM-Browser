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
    'mp4',
  ]);

  const DOC_EXTENSIONS = new Set(['pdf', 'xlsx', 'xls', 'csv', 'docx', 'doc', 'zip']);
  const MEDIA_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'mp4']);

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
    'video/mp4': 'mp4',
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

  function isDisallowedHost(hostname) {
    const h = String(hostname || '').toLowerCase();
    if (!h) return false;
    const parts = h.split('.').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      if (DISALLOWED_HOSTS.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  }

  function isStoreCompliantDownloadUrl(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    for (const scheme of DISALLOWED_SCHEMES) {
      if (lower.startsWith(scheme)) return false;
    }
    const u = parseUrlSafe(trimmed);
    if (!u) return false;
    if (!/^https?:$/i.test(u.protocol)) return false;
    if (isDisallowedHost(u.hostname)) return false;
    if (/\.torrent(?:$|\?|#)/i.test(u.pathname)) return false;
    return true;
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

  function classifyDownloadableResource({
    url = '',
    mimeType = '',
    contentDisposition = '',
    filenameHint = '',
    forceAttachment = false,
  } = {}) {
    if (!isStoreCompliantDownloadUrl(url)) {
      return { downloadable: false, reason: 'disallowed-or-non-http', ext: '', kind: '', filename: '' };
    }

    const dispName = parseContentDispositionFilename(contentDisposition);
    const isAttachment = /attachment/i.test(String(contentDisposition || '')) || Boolean(forceAttachment);
    const cleanMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
    const mimeExt = MIME_TO_EXT[cleanMime] || '';
    const urlExt = getExtensionFromUrl(url);
    const hintExt = getExtensionFromFilename(dispName || filenameHint);

    let ext = '';
    if (hintExt && DOWNLOADABLE_EXTENSIONS.has(hintExt)) ext = hintExt;
    else if (urlExt && DOWNLOADABLE_EXTENSIONS.has(urlExt)) ext = urlExt;
    else if (mimeExt && DOWNLOADABLE_EXTENSIONS.has(mimeExt)) ext = mimeExt;

    if (!ext && !isAttachment) {
      return { downloadable: false, reason: 'unsupported-type', ext: '', kind: '', filename: '' };
    }

    const u = parseUrlSafe(url);
    const rawSeg = u ? decodeURIComponent((u.pathname || '').split('/').pop() || '') : '';
    let filename = sanitizeFilename(dispName || filenameHint || rawSeg || 'portal-file');
    if (ext && !getExtensionFromFilename(filename)) {
      filename = `${filename}.${ext}`;
    }

    let kind = 'document';
    if (MEDIA_EXTENSIONS.has(ext) || cleanMime.startsWith('image/') || cleanMime.startsWith('video/')) {
      kind = cleanMime.startsWith('video/') || ext === 'mp4' ? 'video' : 'image';
    } else if (ext === 'xlsx' || ext === 'xls' || ext === 'csv') {
      kind = 'spreadsheet';
    } else if (ext === 'zip') {
      kind = 'archive';
    } else if (!DOC_EXTENSIONS.has(ext) && isAttachment) {
      kind = 'attachment';
    }

    return {
      downloadable: true,
      ext: ext || hintExt || urlExt || mimeExt || 'bin',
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

  function extractPageFilesFromDocument(doc, baseUrl = '') {
    if (!doc || !doc.querySelectorAll) return [];
    const effectiveBase = baseUrl || (doc.location && doc.location.href) || '';
    const byUrl = new Map();

    const consider = (rawHref, { hint = '', mimeHint = '', forceAttachment = false, source = 'link' } = {}) => {
      if (!rawHref) return;
      let resolved = '';
      try {
        resolved = effectiveBase ? new URL(rawHref, effectiveBase).toString() : new URL(rawHref).toString();
      } catch {
        return;
      }
      const info = classifyDownloadableResource({
        url: resolved,
        mimeType: mimeHint,
        filenameHint: hint,
        forceAttachment,
      });
      if (!info.downloadable) return;
      const existing = byUrl.get(resolved);
      if (!existing) {
        byUrl.set(resolved, {
          url: resolved,
          filename: info.filename,
          ext: info.ext,
          kind: info.kind,
          mimeType: info.mimeType || '',
          label: hint || info.filename,
          source,
          sizeBytes: 0,
        });
      }
    };

    const isAutoDomUi = (el) => Boolean(el && el.closest && el.closest('#__autodom-host, [data-autodom-ui="true"]'));

    doc.querySelectorAll('a[href]').forEach((a) => {
      if (isAutoDomUi(a)) return;
      const href = a.getAttribute('href') || '';
      const dlAttr = a.getAttribute('download');
      const hint = (dlAttr && dlAttr.trim()) || (a.textContent || '').replace(/\s+/g, ' ').trim();
      consider(href, {
        hint,
        mimeHint: a.getAttribute('type') || '',
        forceAttachment: a.hasAttribute('download'),
        source: 'link',
      });
    });

    doc.querySelectorAll('img[src]').forEach((img) => {
      if (isAutoDomUi(img)) return;
      const w = Number(img.getAttribute('width') || img.naturalWidth || 0);
      const h = Number(img.getAttribute('height') || img.naturalHeight || 0);
      if ((w > 0 && w <= 2) && (h > 0 && h <= 2)) return; // skip 1x1 pixels
      consider(img.getAttribute('src') || '', {
        hint: img.getAttribute('alt') || '',
        source: 'image',
      });
    });

    doc.querySelectorAll('video').forEach((video) => {
      if (isAutoDomUi(video)) return;
      const src = video.getAttribute('src');
      if (src) consider(src, { source: 'video' });
      video.querySelectorAll('source[src]').forEach((s) => {
        consider(s.getAttribute('src') || '', {
          mimeHint: s.getAttribute('type') || '',
          source: 'video',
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

    return Array.from(byUrl.values());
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
    isStoreCompliantDownloadUrl,
    sanitizeFilename,
    parseContentDispositionFilename,
    classifyDownloadableResource,
    computeChunkRanges,
    extractPageFilesFromDocument,
    formatBytes,
    formatSpeed,
  };
});
