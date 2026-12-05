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

  function hostMatchesSet(hostname, set) {
    const h = String(hostname || '').toLowerCase();
    if (!h) return false;
    if (set.has(h)) return true;
    for (const domain of set) {
      if (h.endsWith('.' + domain)) return true;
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

  return {
    AD_TRACKER_HOSTS,
    isThirdPartyRequest,
    shouldBlockRequest,
  };
});
