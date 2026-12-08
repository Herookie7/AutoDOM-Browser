'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  IN_APP_SCHEMES,
  getUrlScheme,
  isInAppAllowedScheme,
  parseIntentUri,
  buildPlayStoreUrl,
  resolveCustomSchemeNavigation,
} = require('../src/core/url-scheme-utils');

test('url-scheme-utils allows normal in-app web schemes cleanly', () => {
  assert.ok(IN_APP_SCHEMES.has('https'));
  assert.ok(IN_APP_SCHEMES.has('autodom'));

  for (const url of [
    'https://portal.example.edu/login',
    'http://127.0.0.1:8080/test',
    'about:blank',
    'blob:https://example.com/1234',
    'data:text/plain;base64,SGVsbG8=',
    'javascript:void(0)',
    'autodom://home',
    'localhost:3000/portal',
    '127.0.0.1:8080/health',
    'example.com:8443/app',
  ]) {
    assert.equal(isInAppAllowedScheme(url), true, `Expected in-app scheme for ${url}`);
    const res = resolveCustomSchemeNavigation(url);
    assert.equal(res.action, 'allow_in_app');
  }
});

test('parseIntentUri & resolveCustomSchemeNavigation extract S.browser_fallback_url, https fallback, and Play Store id', () => {
  // 1. Explicit encoded S.browser_fallback_url takes highest priority
  const ytIntent =
    'intent://watch?v=dQw4w9WgXcQ#Intent;scheme=https;package=com.google.android.youtube;S.browser_fallback_url=https%3A%2F%2Fm.youtube.com%2Fwatch%3Fv%3DdQw4w9WgXcQ;end';
  const r1 = resolveCustomSchemeNavigation(ytIntent);
  assert.equal(r1.action, 'external_or_fallback');
  assert.equal(r1.scheme, 'intent');
  assert.equal(r1.packageName, 'com.google.android.youtube');
  assert.equal(r1.fallbackUrl, 'https://m.youtube.com/watch?v=dQw4w9WgXcQ');

  // 2. Reconstructs https:// fallback when scheme=https and no browser_fallback_url
  const webFallbackIntent = 'intent://docs.example.org/forms?tab=2#Intent;scheme=https;package=com.example.missing;end';
  const r2 = resolveCustomSchemeNavigation(webFallbackIntent);
  assert.equal(r2.action, 'external_or_fallback');
  assert.equal(r2.fallbackUrl, 'https://docs.example.org/forms?tab=2');

  // 3. Builds Play Store URL when market/play id= query or package= is present
  const playQueryIntent = 'intent://details?id=com.whatsapp#Intent;scheme=market;package=com.android.vending;end';
  const r3 = resolveCustomSchemeNavigation(playQueryIntent);
  assert.equal(r3.action, 'external_or_fallback');
  assert.equal(r3.fallbackUrl, 'https://play.google.com/store/apps/details?id=com.whatsapp');

  const pkgOnlyIntent = 'intent://open/profile#Intent;scheme=myapp;package=org.example.client;end';
  const p4 = parseIntentUri(pkgOnlyIntent);
  assert.equal(p4.targetExternalUrl, 'myapp://open/profile');
  assert.equal(p4.playStoreUrl, 'https://play.google.com/store/apps/details?id=org.example.client');
  assert.equal(p4.fallbackUrl, 'https://play.google.com/store/apps/details?id=org.example.client');

  // 4. Rejects unsafe non-https S.browser_fallback_url and falls back safely
  const unsafeFallbackIntent =
    'intent://open#Intent;scheme=fb;package=com.facebook.katana;S.browser_fallback_url=javascript%3Aalert(1);end';
  const p5 = parseIntentUri(unsafeFallbackIntent);
  assert.equal(p5.browserFallbackUrl, null);
  assert.equal(p5.fallbackUrl, 'https://play.google.com/store/apps/details?id=com.facebook.katana');
});

test('resolveCustomSchemeNavigation handles market:// and external app schemes (tel/mailto/upi/fb) and malformed URIs', () => {
  const m = resolveCustomSchemeNavigation('market://details?id=org.mozilla.firefox');
  assert.equal(m.action, 'external_or_fallback');
  assert.equal(m.scheme, 'market');
  assert.equal(m.fallbackUrl, 'https://play.google.com/store/apps/details?id=org.mozilla.firefox');

  for (const [raw, expectedScheme] of [
    ['mailto:support@example.org?subject=Help', 'mailto'],
    ['tel:+18005551234', 'tel'],
    ['upi://pay?pa=merchant@bank&pn=Store&am=10.00', 'upi'],
    ['fb://page/123456', 'fb'],
    ['whatsapp://send?text=hello', 'whatsapp'],
  ]) {
    assert.equal(getUrlScheme(raw), expectedScheme);
    assert.equal(isInAppAllowedScheme(raw), false);
    const r = resolveCustomSchemeNavigation(raw);
    assert.equal(r.action, 'external');
    assert.equal(r.scheme, expectedScheme);
  }

  // Empty & malformed intent strings do not throw
  assert.equal(resolveCustomSchemeNavigation('').action, 'ignore');
  assert.equal(buildPlayStoreUrl('invalid/id!'), null);
  const malformedIntent = resolveCustomSchemeNavigation('intent://broken%%%#[unclosed');
  assert.equal(malformedIntent.action, 'external_or_fallback');
  assert.equal(malformedIntent.fallbackUrl, null);
});
