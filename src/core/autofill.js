(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.__AutoDomAutofill = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function isVisibleInput(el, doc) {
    if (!el || el.nodeType !== 1 || el.disabled) return false;
    if (el.closest && el.closest('#__autodom-host, [data-autodom-ui="true"]')) return false;
    const win = doc && doc.defaultView;
    if (win && typeof win.getComputedStyle === 'function') {
      const st = win.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
    }
    return true;
  }

  function cssEscape(str, doc) {
    const win = doc && doc.defaultView;
    if (win && win.CSS && typeof win.CSS.escape === 'function') {
      return win.CSS.escape(String(str));
    }
    return String(str).replace(/([ !"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, '\\$1');
  }

  function buildQuickSelector(el, doc) {
    if (!el) return '';
    const tag = el.tagName.toLowerCase();
    if (el.id) {
      const sel = '#' + cssEscape(el.id, doc);
      try {
        if (doc.querySelectorAll(sel).length === 1) return sel;
      } catch {
        // ignore
      }
    }
    const name = el.getAttribute('name');
    if (name) {
      const sel = `${tag}[name="${String(name).replace(/([\\"])/g, '\\$1')}"]`;
      try {
        if (doc.querySelectorAll(sel).length === 1) return sel;
      } catch {
        // ignore
      }
    }
    if (el.type === 'password') return 'input[type="password"]';
    return '';
  }

  function isUsernameCandidate(el) {
    if (!el || el.tagName !== 'INPUT') return false;
    const type = (el.getAttribute('type') || 'text').toLowerCase();
    if (!['text', 'email', 'tel', 'number', 'search'].includes(type)) return false;
    if (el.readOnly) return false;
    return true;
  }

  function scoreUsernameCandidate(el, passEl) {
    let score = 0;
    const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
    const hint = `${el.name || ''} ${el.id || ''} ${el.placeholder || ''} ${el.getAttribute('aria-label') || ''}`.toLowerCase();
    if (ac.includes('username') || ac.includes('email')) score += 60;
    if (el.type === 'email') score += 40;
    if (/\b(user|uname|uid|login|email|mail|roll|emp|reg|id|mobile|phone|account)\b/.test(hint)) score += 35;
    if (passEl && el.form && el.form === passEl.form) score += 25;
    return score;
  }

  function detectLoginForms(doc = document) {
    const passInputs = Array.from(doc.querySelectorAll('input[type="password"]')).filter((el) =>
      isVisibleInput(el, doc)
    );
    const allInputs = Array.from(doc.querySelectorAll('input')).filter((el) => isVisibleInput(el, doc));

    return passInputs.map((passEl) => {
      const scope = passEl.form || passEl.closest('section, main, .login, .auth, div') || doc.body;
      const scopeInputs = Array.from((scope || doc).querySelectorAll('input')).filter(
        (el) => el !== passEl && isVisibleInput(el, doc) && isUsernameCandidate(el)
      );

      // Prefer candidate preceding passEl in DOM order
      const passIdx = allInputs.indexOf(passEl);
      let candidates = scopeInputs.filter((el) => allInputs.indexOf(el) < passIdx);
      if (candidates.length === 0) candidates = scopeInputs;

      let bestUser = null;
      let bestScore = -1;
      for (const c of candidates) {
        const s = scoreUsernameCandidate(c, passEl) + (allInputs.indexOf(c) < passIdx ? 10 : 0);
        if (s >= bestScore) {
          bestScore = s;
          bestUser = c;
        }
      }

      return {
        form: passEl.form || null,
        usernameEl: bestUser,
        passwordEl: passEl,
        usernameSelector: bestUser ? buildQuickSelector(bestUser, doc) : '',
        passwordSelector: buildQuickSelector(passEl, doc),
      };
    });
  }

  function setNativeInput(el, value, doc) {
    if (!el) return false;
    const win = doc.defaultView || window;
    const proto = win.HTMLInputElement ? win.HTMLInputElement.prototype : null;
    const desc = proto ? Object.getOwnPropertyDescriptor(proto, 'value') : null;
    const prev = el.value;
    const str = String(value ?? '');
    if (desc && desc.set) desc.set.call(el, str);
    else el.value = str;
    if (el._valueTracker && typeof el._valueTracker.setValue === 'function') {
      el._valueTracker.setValue(prev);
    }
    el.dispatchEvent(new win.Event('input', { bubbles: true }));
    el.dispatchEvent(new win.Event('change', { bubbles: true }));
    el.dispatchEvent(new win.Event('blur', { bubbles: true }));
    return true;
  }

  function autofillCredentials(credential, doc = document) {
    if (!credential) return { filled: false, reason: 'No credential provided' };
    const forms = detectLoginForms(doc);
    let userEl = null;
    let passEl = null;

    if (credential.passwordSelector) {
      try {
        const found = doc.querySelector(credential.passwordSelector);
        if (found && isVisibleInput(found, doc)) passEl = found;
      } catch {
        // ignore invalid selector
      }
    }
    if (credential.usernameSelector) {
      try {
        const found = doc.querySelector(credential.usernameSelector);
        if (found && isVisibleInput(found, doc)) userEl = found;
      } catch {
        // ignore
      }
    }

    if (!passEl && forms.length > 0) {
      passEl = forms[0].passwordEl;
      if (!userEl) userEl = forms[0].usernameEl;
    } else if (passEl && !userEl && forms.length > 0) {
      const match = forms.find((f) => f.passwordEl === passEl) || forms[0];
      userEl = match.usernameEl;
    }

    if (!passEl && !userEl) {
      return { filled: false, reason: 'No login fields found on this page' };
    }

    if (userEl && credential.username !== undefined) {
      setNativeInput(userEl, credential.username, doc);
    }
    if (passEl && credential.password !== undefined) {
      setNativeInput(passEl, credential.password, doc);
    }
    return {
      filled: true,
      filledUsername: Boolean(userEl),
      filledPassword: Boolean(passEl),
    };
  }

  function attachLoginCapture(doc, onCapture) {
    if (!doc || typeof onCapture !== 'function') return () => {};
    if (doc.__autodomLoginCaptureAttached) return doc.__autodomLoginCaptureCleanup || (() => {});
    doc.__autodomLoginCaptureAttached = true;

    let lastSentSignature = '';

    function emitIfReady(hintEl) {
      const forms = detectLoginForms(doc);
      if (forms.length === 0) return;

      let target = forms[0];
      if (hintEl) {
        const matched = forms.find(
          (f) =>
            (f.form && f.form.contains(hintEl)) ||
            f.passwordEl === hintEl ||
            f.usernameEl === hintEl
        );
        if (matched) target = matched;
      }

      const password = target.passwordEl ? target.passwordEl.value : '';
      const username = target.usernameEl ? target.usernameEl.value.trim() : '';
      if (!password) return;

      const origin = doc.location ? doc.location.origin : '';
      const sig = `${origin}|${username}|${password}`;
      if (sig === lastSentSignature) return;
      lastSentSignature = sig;

      onCapture({
        origin,
        url: doc.location ? doc.location.href : '',
        label: doc.title || '',
        username,
        password,
        usernameSelector: target.usernameSelector,
        passwordSelector: target.passwordSelector,
      });
    }

    const onSubmit = (e) => emitIfReady(e.target);
    const onClick = (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('button, input[type="submit"], input[type="button"], a.btn') : null;
      if (!btn) return;
      if (btn.closest && btn.closest('#__autodom-host, [data-autodom-ui="true"]')) return;
      const txt = `${btn.textContent || ''} ${btn.value || ''}`.toLowerCase();
      if (btn.type === 'submit' || /\b(log\s*in|sign\s*in|submit|continue|next|enter|verify)\b/.test(txt)) {
        emitIfReady(btn);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
        emitIfReady(e.target);
      }
    };
    const onPageHide = () => emitIfReady(null);

    doc.addEventListener('submit', onSubmit, true);
    doc.addEventListener('click', onClick, true);
    doc.addEventListener('keydown', onKeyDown, true);
    const win = doc.defaultView;
    if (win) win.addEventListener('pagehide', onPageHide, true);

    const cleanup = () => {
      doc.removeEventListener('submit', onSubmit, true);
      doc.removeEventListener('click', onClick, true);
      doc.removeEventListener('keydown', onKeyDown, true);
      if (win) win.removeEventListener('pagehide', onPageHide, true);
      doc.__autodomLoginCaptureAttached = false;
    };
    doc.__autodomLoginCaptureCleanup = cleanup;
    return cleanup;
  }

  return {
    detectLoginForms,
    autofillCredentials,
    attachLoginCapture,
  };
});
