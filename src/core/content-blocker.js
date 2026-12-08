(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomContentBlocker = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const AD_TRACKER_HOSTS = new Set([
    'doubleclick.net',
    'googlesyndication.com',
    'googleadservices.com',
    'google-analytics.com',
    'googletagmanager.com',
    'googletagservices.com',
    'adservice.google.com',
    'pagead2.googlesyndication.com',
    'connect.facebook.net',
    'ads.twitter.com',
    'analytics.twitter.com',
    'ads-api.twitter.com',
    'ads.linkedin.com',
    'px.ads.linkedin.com',
    'snap.licdn.com',
    'analytics.tiktok.com',
    'bat.bing.com',
    'hotjar.com',
    'mixpanel.com',
    'segment.io',
    'segment.com',
    'amplitude.com',
    'criteo.com',
    'taboola.com',
    'outbrain.com',
    'scorecardresearch.com',
    'quantserve.com',
    'adnxs.com',
    'pubmatic.com',
    'rubiconproject.com',
    'openx.net',
    'amazon-adsystem.com',
    'clarity.ms',
    'adroll.com',
    'adsrvr.org',
    'demdex.net',
    'omtrdc.net',
    'nr-data.net',
    'ads.yahoo.com',
    'advertising.com',
    'mediavine.com',
    'adthrive.com',
    'yieldmo.com',
    'sharethrough.com',
    'triplelift.com',
    'casalemedia.com',
    'indexexchange.com',
    'smartadserver.com',
    'teads.tv',
    'moatads.com',
    'doubleverify.com',
    'integralads.com',
    'chartbeat.com',
    'crazyegg.com',
    'fullstory.com',
    'logrocket.com',
  ]);

  const TRACKER_PATH_REGEX = /\/(gtag\/js|analytics\.js|fbevents\.js|pagead\/|adserver|ads\/|telemetry|tracking|beacon)(\b|\/|\?|$)/i;
  const TRACKER_SUBDOMAIN_REGEX = /^(ads?|adservice|analytics|metrics|pixel|tracker|telemetry)\./i;

  function parseUrlSafe(raw) {
    try {
      return new URL(String(raw || ''));
    } catch {
      return null;
    }
  }

  function getBaseSite(hostname) {
    const clean = String(hostname || '').toLowerCase();
    const parts = clean.split('.').filter(Boolean);
    if (parts.length <= 2) return clean;
    const lastTwo = parts.slice(-2).join('.');
    if (/^(co|com|org|net|edu|ac|gov)\.[a-z]{2}$/i.test(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join('.');
    }
    return lastTwo;
  }

  function isThirdPartyRequest(requestUrl, firstPartyUrl) {
    const req = parseUrlSafe(requestUrl);
    const top = parseUrlSafe(firstPartyUrl);
    if (!req || !top) return false;
    return getBaseSite(req.hostname) !== getBaseSite(top.hostname);
  }

  // Fast O(label-depth) suffix lookup against AD_TRACKER_HOSTS
  function hostMatchesSet(hostname, set) {
    const h = String(hostname || '').toLowerCase();
    if (!h) return false;
    if (set.has(h)) return true;
    const parts = h.split('.').filter(Boolean);
    for (let i = 1; i < parts.length; i++) {
      if (set.has(parts.slice(i).join('.'))) return true;
    }
    return false;
  }

  function shouldBlockRequest(requestUrl, firstPartyUrl = '', shields = null, resourceType = '') {
    const u = parseUrlSafe(requestUrl);
    if (!u) return { blocked: false, reason: 'invalid-url' };
    if (!/^https?:$/i.test(u.protocol)) return { blocked: false, reason: 'non-http' };
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '::1') {
      return { blocked: false, reason: 'localhost' };
    }

    if (!shields || shields.shieldsEnabled === false || shields.blockAdsTrackers === false) {
      return { blocked: false, reason: 'shields-disabled' };
    }

    const thirdParty = firstPartyUrl ? isThirdPartyRequest(requestUrl, firstPartyUrl) : false;

    if (hostMatchesSet(u.hostname, AD_TRACKER_HOSTS)) {
      return { blocked: true, reason: 'tracker-host', host: u.hostname, thirdParty };
    }

    if (thirdParty && (TRACKER_SUBDOMAIN_REGEX.test(u.hostname) || TRACKER_PATH_REGEX.test(u.pathname))) {
      return { blocked: true, reason: 'third-party-tracker', host: u.hostname, thirdParty };
    }

    if (resourceType === 'subFrame' && thirdParty && TRACKER_SUBDOMAIN_REGEX.test(u.hostname)) {
      return { blocked: true, reason: 'ad-subframe', host: u.hostname, thirdParty };
    }

    return { blocked: false, reason: 'allowed', thirdParty };
  }

  function isAdOrTrackerElement(el) {
    if (!el || !el.closest) return false;
    if (
      el.closest(
        'ins.adsbygoogle, [id^="google_ads_"], [id^="div-gpt-ad"], [data-ad-slot], [data-ad-client], [data-ad-unit], iframe[src*="doubleclick.net"], iframe[src*="googlesyndication.com"]'
      )
    ) {
      return true;
    }
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'iframe' || tag === 'img' || tag === 'script') {
      const src = el.getAttribute('src') || '';
      const u = parseUrlSafe(src);
      if (u && (hostMatchesSet(u.hostname, AD_TRACKER_HOSTS) || TRACKER_SUBDOMAIN_REGEX.test(u.hostname))) {
        return true;
      }
      if (tag === 'img') {
        const w = Number(el.getAttribute('width') || 0);
        const h = Number(el.getAttribute('height') || 0);
        if (w === 1 && h === 1) return true;
      }
    }
    return false;
  }

  function normalizeBlockedRequestKey(requestUrl) {
    const u = parseUrlSafe(requestUrl);
    if (!u) return String(requestUrl || '').trim().toLowerCase().slice(0, 240);
    const host = String(u.hostname || '').toLowerCase();
    const cleanPath = String(u.pathname || '/').replace(/\/+$/, '') || '/';
    return `${host}${cleanPath}`;
  }

  function recordBlockedRequestForTab(tabState, requestUrl, maxKeys = 500) {
    if (!tabState || !requestUrl) return false;
    if (!(tabState.blockedTrackerKeys instanceof Set)) {
      tabState.blockedTrackerKeys = new Set();
    }
    const key = normalizeBlockedRequestKey(requestUrl);
    if (!key || tabState.blockedTrackerKeys.has(key)) return false;
    if (tabState.blockedTrackerKeys.size >= maxKeys) return false;
    tabState.blockedTrackerKeys.add(key);
    tabState.blockedCount = (Number(tabState.blockedCount) || 0) + 1;
    return true;
  }

  return {
    AD_TRACKER_HOSTS,
    hostMatchesSet,
    isThirdPartyRequest,
    shouldBlockRequest,
    isAdOrTrackerElement,
    normalizeBlockedRequestKey,
    recordBlockedRequestForTab,
  };
});
