(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomUrlSchemes = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const IN_APP_SCHEMES = new Set([
    'http',
    'https',
    'file',
    'about',
    'data',
    'blob',
    'javascript',
    'autodom',
  ]);

  function getUrlScheme(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return '';
    // Avoid misclassifying host:port strings (e.g. localhost:3000 or example.com:8443/app) as URI schemes.
    if (/^(localhost|\d{1,3}(?:\.\d{1,3}){3}|[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}):\d{1,5}(?:[/?#].*)?$/i.test(trimmed)) {
      return '';
    }
    const match = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
    return match ? match[1].toLowerCase() : '';
  }

  function isInAppAllowedScheme(rawUrl) {
    const scheme = getUrlScheme(rawUrl);
    return !scheme || IN_APP_SCHEMES.has(scheme);
  }

  function safeDecodeURIComponent(val) {
    try {
      return decodeURIComponent(String(val || ''));
    } catch {
      return String(val || '');
    }
  }

  function isSafeHttpUrl(candidate) {
    const scheme = getUrlScheme(candidate);
    if (scheme !== 'http' && scheme !== 'https') return false;
    try {
      const u = new URL(candidate);
      return Boolean(u.hostname);
    } catch {
      return false;
    }
  }

  function extractIdQueryParam(bodyOrUrl) {
    const raw = String(bodyOrUrl || '');
    const qIdx = raw.indexOf('?');
    const queryStr = qIdx >= 0 ? raw.slice(qIdx + 1).split('#')[0] : raw;
    try {
      const params = new URLSearchParams(queryStr);
      const id = (params.get('id') || '').trim();
      if (id && /^[a-zA-Z0-9._-]+$/.test(id)) return id;
    } catch {
      // fallback regex
    }
    const match = raw.match(/(?:^|[?&])id=([a-zA-Z0-9._-]+)/);
    return match ? match[1] : '';
  }

  function buildPlayStoreUrl(appId) {
    const clean = String(appId || '').trim();
    if (!clean || !/^[a-zA-Z0-9._-]+$/.test(clean)) return null;
    return `https://play.google.com/store/apps/details?id=${encodeURIComponent(clean)}`;
  }

  function parseIntentUri(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed || getUrlScheme(trimmed) !== 'intent') return null;

    const hashIdx = trimmed.indexOf('#Intent;');
    const body = (hashIdx >= 0 ? trimmed.slice('intent://'.length, hashIdx) : trimmed.slice('intent://'.length)).trim();
    const metaRaw = hashIdx >= 0 ? trimmed.slice(hashIdx + '#Intent;'.length) : '';

    let intentScheme = '';
    let packageName = '';
    let action = '';
    let browserFallbackUrl = '';
    let extraId = '';

    for (const part of metaRaw.split(';')) {
      if (!part || part === 'end') continue;
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = part.slice(0, eqIdx).trim();
      const rawVal = part.slice(eqIdx + 1);
      const val = safeDecodeURIComponent(rawVal).trim();

      if (key === 'scheme') intentScheme = val.toLowerCase();
      else if (key === 'package') packageName = val;
      else if (key === 'action') action = val;
      else if (key === 'S.browser_fallback_url') browserFallbackUrl = val;
      else if (key === 'S.id') extraId = val;
    }

    const queryId = extractIdQueryParam(body);
    let fallbackUrl = null;

    if (browserFallbackUrl && isSafeHttpUrl(browserFallbackUrl)) {
      fallbackUrl = browserFallbackUrl;
    } else if (intentScheme === 'http' || intentScheme === 'https') {
      const cleanBody = body.replace(/^\/+/, '');
      const candidate = `${intentScheme}://${cleanBody}`;
      if (isSafeHttpUrl(candidate)) {
        fallbackUrl = candidate;
      }
    }

    if (!fallbackUrl) {
      const candidatePlayId = extraId || queryId || packageName;
      if (candidatePlayId) {
        fallbackUrl = buildPlayStoreUrl(candidatePlayId);
      }
    }

    if (!fallbackUrl && body && !intentScheme && /^[^/\s]+\.[^/\s]+/.test(body)) {
      const httpsCandidate = `https://${body.replace(/^\/+/, '')}`;
      if (isSafeHttpUrl(httpsCandidate)) {
        fallbackUrl = httpsCandidate;
      }
    }

    const targetExternalUrl =
      intentScheme && !['http', 'https'].includes(intentScheme) && body
        ? `${intentScheme}://${body.replace(/^\/+/, '')}`
        : trimmed;

    return {
      rawUrl: trimmed,
      intentScheme,
      packageName,
      action,
      browserFallbackUrl: browserFallbackUrl && isSafeHttpUrl(browserFallbackUrl) ? browserFallbackUrl : null,
      playStoreUrl: buildPlayStoreUrl(extraId || queryId || packageName),
      fallbackUrl,
      targetExternalUrl,
    };
  }

  function resolveCustomSchemeNavigation(rawUrl) {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) {
      return { action: 'ignore', scheme: '', url: '', fallbackUrl: null };
    }

    const scheme = getUrlScheme(trimmed);
    if (!scheme || IN_APP_SCHEMES.has(scheme)) {
      return { action: 'allow_in_app', scheme: scheme || '', url: trimmed, fallbackUrl: null };
    }

    if (scheme === 'intent') {
      const parsed = parseIntentUri(trimmed);
      if (!parsed) {
        return { action: 'ignore', scheme: 'intent', url: trimmed, fallbackUrl: null };
      }
      return {
        action: 'external_or_fallback',
        scheme: 'intent',
        url: parsed.targetExternalUrl,
        rawUrl: trimmed,
        packageName: parsed.packageName,
        externalScheme: parsed.intentScheme,
        fallbackUrl: parsed.fallbackUrl,
      };
    }

    if (scheme === 'market') {
      const id = extractIdQueryParam(trimmed);
      const fallbackUrl = buildPlayStoreUrl(id);
      return {
        action: 'external_or_fallback',
        scheme: 'market',
        url: trimmed,
        rawUrl: trimmed,
        packageName: id || '',
        externalScheme: 'market',
        fallbackUrl,
      };
    }

    return {
      action: 'external',
      scheme,
      url: trimmed,
      rawUrl: trimmed,
      fallbackUrl: null,
    };
  }

  return {
    IN_APP_SCHEMES,
    getUrlScheme,
    isInAppAllowedScheme,
    parseIntentUri,
    buildPlayStoreUrl,
    resolveCustomSchemeNavigation,
  };
});
