'use strict';

const http = require('http');

function createInitialStudents() {
  return [
    { roll: 'CS101', name: 'Aarav Sharma', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS102', name: 'Diya Patel', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS103', name: 'Kabir Mehta', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS104', name: 'Meera Nair', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS105', name: 'Rohan Verma', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS106', name: 'Ananya Iyer', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS107', name: 'Vikram Singh', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS108', name: 'Sneha Joshi', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS109', name: 'Arjun Rao', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS110', name: 'Priya Das', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS111', name: 'Nikhil Gupta', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
    { roll: 'CS112', name: 'Tara Kulkarni', internal: '', lab: '', verified: false, grade: 'Pending', remarks: '' },
  ];
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseFormBody(rawBody) {
  const params = new URLSearchParams(rawBody);
  const out = {};
  for (const [k, v] of params.entries()) {
    out[k] = v;
  }
  return out;
}

function startDemoServer(options = {}) {
  let students = createInitialStudents();
  let saveCounter = 0;
  let lastSpaSubmission = null;
  const getHomeData = typeof options.getHomeData === 'function' ? options.getHomeData : () => ({ pinned: [], bookmarks: [] });

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    const pathname = reqUrl.pathname;

    if (pathname === '/' || pathname === '/home') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderStartPage(getHomeData()));
      return;
    }

    if (pathname === '/portal/marks' && req.method === 'GET') {
      const page = Math.max(1, Math.min(3, parseInt(reqUrl.searchParams.get('page') || '1', 10) || 1));
      const sortMode = reqUrl.searchParams.get('sort') || (saveCounter % 2 === 1 ? 'name' : 'roll');
      const savedMsg = reqUrl.searchParams.get('saved') === '1';

      const pageSize = 4;
      const start = (page - 1) * pageSize;
      let pageRows = students.slice(start, start + pageSize);
      if (sortMode === 'name') {
        pageRows = [...pageRows].sort((a, b) => a.name.localeCompare(b.name));
      } else if (sortMode === 'reverse') {
        pageRows = [...pageRows].reverse();
      }

      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderMarksPortal({ page, totalPages: 3, rows: pageRows, sortMode, savedMsg, allStudents: students }));
      return;
    }

    if (pathname === '/portal/marks/save' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const form = parseFormBody(body);
        const page = Math.max(1, Math.min(3, parseInt(form.page || '1', 10) || 1));
        saveCounter += 1;

        for (const s of students) {
          const prefix = `row_${s.roll}_`;
          if (form[`${prefix}present`] !== undefined) {
            s.internal = form[`${prefix}internal`] ?? s.internal;
            s.lab = form[`${prefix}lab`] ?? s.lab;
            s.verified = form[`${prefix}verified`] === 'on';
            s.grade = form[`${prefix}grade`] || s.grade;
            s.remarks = form[`${prefix}remarks`] ?? s.remarks;
          }
        }

        const nextSort = saveCounter % 2 === 1 ? 'name' : 'reverse';
        res.writeHead(302, {
          Location: `/portal/marks?page=${page}&sort=${nextSort}&saved=1`,
        });
        res.end();
      });
      return;
    }

    if (pathname === '/portal/marks/reset' && req.method === 'POST') {
      students = createInitialStudents();
      saveCounter = 0;
      res.writeHead(302, { Location: '/portal/marks?page=1' });
      res.end();
      return;
    }

    if (pathname === '/api/marks/state' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ students, saveCounter }));
      return;
    }

    if (pathname === '/portal/spa-form') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderSpaPortal(lastSpaSubmission));
      return;
    }

    if (pathname === '/portal/spa-form/submit' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          lastSpaSubmission = JSON.parse(body);
        } catch {
          lastSpaSubmission = parseFormBody(body);
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, submission: lastSpaSubmission }));
      });
      return;
    }

    if (pathname === '/portal/iframe-dept') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderIframeDept());
      return;
    }

    if (pathname === '/portal/login' && req.method === 'GET') {
      const loggedUser = reqUrl.searchParams.get('user');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderLoginPortal(loggedUser));
      return;
    }

    if (pathname === '/portal/login' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        const form = parseFormBody(body);
        const user = form.username || 'user';
        res.writeHead(302, {
          'Set-Cookie': 'autodom_sess=portal_token_42; Path=/; HttpOnly',
          Location: `/portal/login?user=${encodeURIComponent(user)}`,
        });
        res.end();
      });
      return;
    }

    if (pathname === '/portal/files') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'autodom_sess=portal_token_42; Path=/; HttpOnly',
      });
      res.end(renderFilesPortal());
      return;
    }

    if (pathname === '/portal/mobile-wide') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(renderMobileWidePortal(students));
      return;
    }

    if (pathname === '/files/dynamic-export') {
      const cookieHeader = String(req.headers.cookie || '');
      if (!cookieHeader.includes('autodom_sess=portal_token_42')) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('403 Forbidden: Missing portal session cookie');
        return;
      }
      if (req.method === 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain' });
        res.end('HEAD Not Allowed on Dynamic ERP Export');
        return;
      }
      const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n% AUTODOM DYNAMIC ERP STREAM OK\n');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Length': String(pdfBytes.length),
        'Content-Disposition': 'attachment; filename="dynamic-marksheet.pdf"',
      });
      res.end(pdfBytes);
      return;
    }

    if (pathname.startsWith('/files/')) {
      const cookieHeader = String(req.headers.cookie || '');
      if (!cookieHeader.includes('autodom_sess=portal_token_42')) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('403 Forbidden: Missing portal session cookie');
        return;
      }
      const name = pathname.slice('/files/'.length);
      const mimeMap = {
        'report.pdf': 'application/pdf',
        'grades.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'export.csv': 'text/csv; charset=utf-8',
        'handbook.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'bundle.zip': 'application/zip',
        'large-archive.zip': 'application/zip',
        'campus.png': 'image/png',
        'idcard.jpg': 'image/jpeg',
        'lecture.mp4': 'video/mp4',
      };
      const mime = mimeMap[name];
      if (!mime) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      // >2MB archive triggers smart 4-6 part range chunking; smaller files stream directly in 1 GET
      const size = name === 'large-archive.zip' ? 2400 * 1024 : 160 * 1024;
      const buf = Buffer.alloc(size);
      const seed = Buffer.from(`AUTODOM-PORTAL-FILE:${name}:OK\n`);
      for (let off = 0; off < size; off += seed.length) {
        seed.copy(buf, off, 0, Math.min(seed.length, size - off));
      }

      if (req.method === 'HEAD') {
        res.writeHead(200, {
          'Content-Type': mime,
          'Content-Length': String(size),
          'Accept-Ranges': 'bytes',
          'Content-Disposition': `attachment; filename="${name}"`,
        });
        res.end();
        return;
      }

      const rangeHeader = String(req.headers.range || '');
      if (rangeHeader.startsWith('bytes=')) {
        const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
        if (m) {
          const start = parseInt(m[1], 10);
          const end = m[2] ? Math.min(size - 1, parseInt(m[2], 10)) : size - 1;
          if (start >= size || start > end) {
            res.writeHead(416, { 'Content-Range': `bytes */${size}` });
            res.end();
            return;
          }
          const slice = buf.subarray(start, end + 1);
          res.writeHead(206, {
            'Content-Type': mime,
            'Content-Length': String(slice.length),
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Accept-Ranges': 'bytes',
            'Content-Disposition': `attachment; filename="${name}"`,
          });
          res.end(slice);
          return;
        }
      }

      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': String(size),
        'Accept-Ranges': 'bytes',
        'Content-Disposition': `attachment; filename="${name}"`,
      });
      res.end(buf);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  });

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        port: addr.port,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(() => r())),
        resetData: () => {
          students = createInitialStudents();
          saveCounter = 0;
          lastSpaSubmission = null;
        },
        getStudents: () => students.map((s) => ({ ...s })),
      });
    });
  });
}

function renderStartPage(homeData = {}) {
  const pinnedList = Array.isArray(homeData.pinned) ? homeData.pinned : [];
  const bookmarkList = Array.isArray(homeData.bookmarks) ? homeData.bookmarks.slice(0, 6) : [];
  const savedItems = pinnedList.length > 0 ? pinnedList : bookmarkList;
  const savedSectionTitle = pinnedList.length > 0 ? 'Pinned Portals' : 'Recent Bookmarks';

  const savedCardsHtml = savedItems.length
    ? `
    <div class="section-label">${savedSectionTitle}</div>
    <div class="grid">
      ${savedItems
        .map(
          (item) => `
        <a class="portal-card" href="${escapeHtml(item.url)}">
          <div class="card-head">
            <span class="card-title">${escapeHtml(item.title || item.url)}</span>
            <span class="card-arrow">Open →</span>
          </div>
          <div class="card-desc">${escapeHtml(item.url)}</div>
        </a>`
        )
        .join('')}
    </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AutoDOM — New Tab</title>
  <style>
    * { box-sizing: border-box; }
    html {
      height: 100%;
    }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
      background: #f5f6f8;
      color: #14161a;
      min-height: 100vh;
      min-height: 100dvh;
      display: flex;
      flex-direction: column;
      padding: calc(24px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px));
      -webkit-font-smoothing: antialiased;
    }
    .container {
      width: 100%;
      max-width: 780px;
      margin: 0 auto;
      flex: 1 1 auto;
      display: flex;
      flex-direction: column;
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-bottom: 24px;
    }
    .brand-icon {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: #18181b;
      color: #fff;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14);
    }
    h1 { font-size: 20px; font-weight: 650; margin: 0; letter-spacing: -0.02em; }
    .subtitle { color: #525866; font-size: 13px; margin: 2px 0 0; }

    .search-form {
      display: flex;
      gap: 8px;
      background: #ffffff;
      border: 1px solid #dfe2e8;
      border-radius: 10px;
      padding: 6px;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.05);
      margin-bottom: 30px;
    }
    .search-form:focus-within {
      border-color: #4f46e5;
      box-shadow: 0 0 0 3px rgba(79, 70, 229, 0.12);
    }
    .search-form input {
      flex: 1;
      border: none;
      outline: none;
      padding: 8px 10px;
      font-size: 13.5px;
      color: #14161a;
      background: transparent;
    }
    .search-form button {
      border: none;
      border-radius: 7px;
      background: #18181b;
      color: #fff;
      padding: 0 16px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
    }
    .search-form button:hover { background: #27272a; }

    .section-label {
      font-size: 11px;
      font-weight: 600;
      color: #7b8290;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 10px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
      margin-bottom: 24px;
    }
    .portal-card {
      background: #ffffff;
      border: 1px solid #dfe2e8;
      border-radius: 10px;
      padding: 16px;
      text-decoration: none;
      color: inherit;
      box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
      display: flex;
      flex-direction: column;
      gap: 10px;
      transition: border-color 0.14s, box-shadow 0.14s, transform 0.14s;
    }
    .portal-card:hover {
      border-color: #4f46e5;
      box-shadow: 0 6px 16px rgba(15, 23, 42, 0.08);
      transform: translateY(-1px);
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }
    .card-title { font-weight: 600; font-size: 14px; }
    .card-arrow { color: #4f46e5; font-size: 13px; font-weight: 600; }
    .card-desc { font-size: 12.5px; color: #525866; line-height: 1.45; }
    .chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .chip {
      font-size: 11px;
      font-weight: 500;
      color: #525866;
      background: #f0f1f4;
      border-radius: 5px;
      padding: 2px 7px;
    }

    .shortcuts {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      font-size: 12px;
      color: #525866;
      margin-top: auto;
      padding-top: 16px;
      border-top: 1px solid #dfe2e8;
    }
    kbd {
      font-family: inherit;
      font-size: 11px;
      font-weight: 600;
      background: #fff;
      border: 1px solid #cdd2db;
      border-radius: 4px;
      padding: 1px 6px;
      color: #14161a;
      margin-right: 4px;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="brand-row">
      <div class="brand-icon">
        <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <rect x="2.5" y="3.5" width="15" height="13" rx="2.5"/>
          <path d="M2.5 7.5h15M7.5 11l-1.7 1.5L7.5 14M12.5 11l1.7 1.5-1.7 1.5M10.4 10.5l-.8 4"/>
        </svg>
      </div>
      <div>
        <h1>AutoDOM Browser</h1>
        <p class="subtitle">Form schema distillation, dry-run validation, and reload-persistent automation.</p>
      </div>
    </div>

    <form class="search-form" id="home-nav-form">
      <input id="home-url-input" type="text" placeholder="Open any portal URL (e.g., https://portal.example.com) or search…" autocomplete="off" />
      <button type="submit">Open</button>
    </form>

    ${savedCardsHtml}

    <div class="section-label">Local Test Portals</div>
    <div class="grid">
      <a class="portal-card" href="/portal/marks">
        <div class="card-head">
          <span class="card-title">University Marks Portal</span>
          <span class="card-arrow">Open →</span>
        </div>
        <div class="card-desc">3-page paginated table (12 records). HTTP POST submit triggers a reload and re-sorts rows.</div>
        <div class="chips">
          <span class="chip">Pagination</span>
          <span class="chip">Reload Re-sort</span>
          <span class="chip">Row Key Match</span>
        </div>
      </a>

      <a class="portal-card" href="/portal/spa-form">
        <div class="card-head">
          <span class="card-title">Controlled SPA + Iframe</span>
          <span class="card-arrow">Open →</span>
        </div>
        <div class="card-desc">Event-bound controlled inputs paired with a nested department approval iframe.</div>
        <div class="chips">
          <span class="chip">Native Setters</span>
          <span class="chip">Cross-Frame</span>
          <span class="chip">Submit Guard</span>
        </div>
      </a>

      <a class="portal-card" href="/portal/login">
        <div class="card-head">
          <span class="card-title">Portal Sign-In (Password Vault)</span>
          <span class="card-arrow">Open →</span>
        </div>
        <div class="card-desc">Test saving login credentials across POST redirects and 1-click autofill.</div>
        <div class="chips">
          <span class="chip">Save Password</span>
          <span class="chip">Autofill</span>
        </div>
      </a>

      <a class="portal-card" href="/portal/files">
        <div class="card-head">
          <span class="card-title">Authenticated Reports &amp; Files</span>
          <span class="card-arrow">Open →</span>
        </div>
        <div class="card-desc">Cookie-gated portal docs &amp; media (.pdf, .xlsx, .csv, .mp4) with 8-part byte-range resume.</div>
        <div class="chips">
          <span class="chip">Page Files</span>
          <span class="chip">8x Multi-Part</span>
        </div>
      </a>
    </div>

    <div class="shortcuts">
      <span><kbd>Ctrl+L</kbd>Focus address bar</span>
      <span><kbd>Ctrl+Shift+I</kbd>Inspect page</span>
      <span><kbd>Ctrl+T</kbd>New tab</span>
      <span><kbd>Esc</kbd>Emergency stop</span>
    </div>
  </div>

  <script>
    document.getElementById('home-nav-form').addEventListener('submit', function (e) {
      e.preventDefault();
      var raw = document.getElementById('home-url-input').value.trim();
      if (!raw) return;
      if (/^https?:\\/\\//i.test(raw)) window.location.href = raw;
      else if (/^[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}(\\/.*)?$/.test(raw)) window.location.href = 'https://' + raw;
      else window.location.href = 'https://duckduckgo.com/?q=' + encodeURIComponent(raw);
    });
  </script>
</body>
</html>`;
}

function renderMarksPortal({ page, totalPages, rows, sortMode, savedMsg, allStudents }) {
  const filledCount = allStudents.filter((s) => s.internal !== '' || s.lab !== '').length;
  const rowsHtml = rows
    .map(
      (s) => `
      <tr>
        <td class="roll-cell">${escapeHtml(s.roll)}<input type="hidden" name="row_${escapeHtml(s.roll)}_present" value="1" /></td>
        <td>${escapeHtml(s.name)}</td>
        <td>
          <input type="number" name="row_${escapeHtml(s.roll)}_internal" min="0" max="40" placeholder="0-40" value="${escapeHtml(s.internal)}" />
        </td>
        <td>
          <input type="number" name="row_${escapeHtml(s.roll)}_lab" min="0" max="60" placeholder="0-60" value="${escapeHtml(s.lab)}" />
        </td>
        <td style="text-align:center">
          <input type="checkbox" name="row_${escapeHtml(s.roll)}_verified" ${s.verified ? 'checked' : ''} />
        </td>
        <td>
          <select name="row_${escapeHtml(s.roll)}_grade">
            ${['Pending', 'Pass', 'Distinction', 'Absent']
              .map((g) => `<option value="${g}" ${s.grade === g ? 'selected' : ''}>${g}</option>`)
              .join('')}
          </select>
        </td>
        <td>
          <input type="text" name="row_${escapeHtml(s.roll)}_remarks" maxlength="25" placeholder="Max 25 chars" value="${escapeHtml(s.remarks)}" />
        </td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>University ERP — Marks Entry (Page ${page}/${totalPages})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; }
    .topbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
    h1 { font-size: 20px; margin: 0; }
    .meta { font-size: 13px; color: #475569; }
    .banner { background: #dcfce7; border: 1px solid #86efac; color: #166534; padding: 10px 14px; border-radius: 8px; margin-bottom: 14px; font-weight: 600; font-size: 13.5px; }
    .notice { background: #e0f2fe; border: 1px solid #7dd3fc; color: #075985; padding: 10px 14px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
    table { width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 10px 12px; text-align: left; font-size: 13.5px; }
    th { background: #1e293b; color: #f8fafc; font-weight: 600; }
    input[type="number"] { width: 72px; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 6px; }
    input[type="text"], select { padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 6px; }
    .footer-bar { display: flex; justify-content: space-between; align-items: center; margin-top: 16px; flex-wrap: wrap; gap: 12px; }
    .pagination { display: flex; gap: 8px; align-items: center; }
    .page-link { padding: 7px 12px; border: 1px solid #cbd5e1; border-radius: 6px; text-decoration: none; color: #0f172a; background: #fff; font-size: 13px; font-weight: 600; }
    .page-link.active { background: #0284c7; color: #fff; border-color: #0284c7; }
    .btn-save { background: #059669; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; font-weight: 700; cursor: pointer; font-size: 14px; }
    .btn-reset { background: #e2e8f0; color: #334155; border: none; padding: 8px 12px; border-radius: 7px; font-weight: 600; cursor: pointer; font-size: 12.5px; }
  </style>
</head>
<body>
  <div class="topbar">
    <div>
      <h1>University Exam Marks Portal</h1>
      <div class="meta">Page ${page} of ${totalPages} · Current Sort: <strong>${escapeHtml(sortMode)}</strong> · Saved Records: <strong id="saved-count">${filledCount} / ${allStudents.length}</strong></div>
    </div>
    <div style="display:flex;gap:8px;align-items:center;">
      <a class="page-link" href="/">← Home</a>
      <form method="POST" action="/portal/marks/reset" style="margin:0">
        <button type="submit" class="btn-reset" id="reset-demo-btn">Reset All Demo Data</button>
      </form>
    </div>
  </div>

  ${savedMsg ? `<div class="banner" id="saved-banner">✓ Page ${page} marks saved! Table rows re-sorted on reload (sort=${escapeHtml(sortMode)}).</div>` : ''}

  <div class="notice">
    <strong>Portal Behavior:</strong> Clicking <em>Save Page Marks</em> submits via HTTP POST and reloads with rows re-sorted. Use <code>autodom.findRowByKey('#marks-table', roll)</code> so automation matches rows reliably after reload!
  </div>

  <form id="marks-form" method="POST" action="/portal/marks/save">
    <input type="hidden" name="page" value="${page}" />
    <table id="marks-table">
      <thead>
        <tr>
          <th>Roll No</th>
          <th>Student Name</th>
          <th>Internal (0-40)</th>
          <th>Lab (0-60)</th>
          <th>Verified</th>
          <th>Grade</th>
          <th>Remarks</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <div class="footer-bar">
      <div class="pagination" aria-label="Pagination">
        ${page > 1 ? `<a class="page-link prev-page" href="/portal/marks?page=${page - 1}&sort=${escapeHtml(sortMode)}">Previous</a>` : ''}
        ${[1, 2, 3]
          .map((p) => `<a class="page-link ${p === page ? 'active' : ''}" href="/portal/marks?page=${p}&sort=${escapeHtml(sortMode)}">${p}</a>`)
          .join('')}
        ${page < totalPages ? `<a class="page-link next-page" href="/portal/marks?page=${page + 1}&sort=${escapeHtml(sortMode)}">Next</a>` : ''}
      </div>

      <button type="submit" id="save-marks-btn" class="btn-save">Save Page Marks</button>
    </div>
  </form>
</body>
</html>`;
}

function renderSpaPortal(lastSubmission) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Controlled SPA Form + Iframe Demo</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f1f5f9; color: #0f172a; margin: 0; padding: 24px; }
    .wrap { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 22px; }
    .hdr { display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; }
    .field { margin-bottom: 14px; }
    label { display: block; font-weight: 600; font-size: 13px; margin-bottom: 5px; }
    input[type="text"], input[type="email"], select, textarea {
      width: 100%; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 7px; font-size: 14px;
    }
    .state-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; font-family: monospace; font-size: 12.5px; margin: 14px 0; }
    iframe { width: 100%; height: 155px; border: 1px solid #cbd5e1; border-radius: 8px; margin-top: 8px; }
    .btn { background: #0284c7; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="hdr">
      <h1 style="margin:0;font-size:20px;">Controlled SPA Onboarding Form</h1>
      <a href="/" style="font-size:13px;color:#0284c7;text-decoration:none;font-weight:600;">← Home</a>
    </div>

    <form id="spa-form">
      <div class="field">
        <label for="spa-fullname">Full Name</label>
        <input id="spa-fullname" name="fullName" type="text" required placeholder="Jane Doe" />
      </div>
      <div class="field">
        <label for="spa-email">Work Email</label>
        <input id="spa-email" name="email" type="email" required placeholder="jane@company.com" />
      </div>
      <div class="field">
        <label for="spa-role">Role</label>
        <select id="spa-role" name="role" required>
          <option value="">-- Select Role --</option>
          <option value="eng">Engineering</option>
          <option value="ops">Operations</option>
          <option value="edu">Faculty / Admin</option>
        </select>
      </div>
      <div class="field">
        <label><input id="spa-nda" name="ndaSigned" type="checkbox" /> NDA &amp; Policy Confirmed</label>
      </div>
      <div class="field">
        <label for="spa-notes">Onboarding Notes</label>
        <textarea id="spa-notes" name="notes" rows="2" maxlength="120" placeholder="Optional notes"></textarea>
      </div>

      <div class="state-box" id="spa-state-preview">Controlled React-like State: {}</div>

      <div class="field">
        <label>Embedded Department Approval Iframe</label>
        <iframe src="/portal/iframe-dept" name="deptFrame" title="Department Approval Frame"></iframe>
      </div>

      <button type="submit" id="spa-submit-btn" class="btn">Submit Onboarding</button>
    </form>

    <div id="spa-submit-result" style="margin-top:12px;font-weight:600;color:#059669;">
      ${lastSubmission ? `Last server submission: ${escapeHtml(JSON.stringify(lastSubmission))}` : ''}
    </div>
  </div>

  <script>
    // Simulates React/Vue controlled state: only updates when 'input'/'change' events fire!
    const controlledState = { fullName: '', email: '', role: '', ndaSigned: false, notes: '' };
    const preview = document.getElementById('spa-state-preview');
    function syncPreview() {
      preview.textContent = 'Controlled State (via events): ' + JSON.stringify(controlledState);
    }
    for (const id of ['spa-fullname', 'spa-email', 'spa-role', 'spa-notes']) {
      const el = document.getElementById(id);
      el.addEventListener('input', () => {
        controlledState[el.name] = el.value;
        syncPreview();
      });
      el.addEventListener('change', () => {
        controlledState[el.name] = el.value;
        syncPreview();
      });
    }
    const nda = document.getElementById('spa-nda');
    nda.addEventListener('change', () => {
      controlledState.ndaSigned = nda.checked;
      syncPreview();
    });
    document.getElementById('spa-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const resp = await fetch('/portal/spa-form/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(controlledState),
      });
      const json = await resp.json();
      document.getElementById('spa-submit-result').textContent = '✓ Submitted: ' + JSON.stringify(json.submission);
    });
  </script>
</body>
</html>`;
}

function renderIframeDept() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: system-ui, sans-serif; margin: 0; padding: 12px; background: #f8fafc; font-size: 13px; }
    .row { display: flex; gap: 10px; align-items: center; margin-bottom: 8px; }
    label { font-weight: 600; min-width: 115px; }
    input[type="text"], select { padding: 5px 8px; border: 1px solid #cbd5e1; border-radius: 5px; }
  </style>
</head>
<body>
  <div class="row">
    <label for="iframe-dept">Department</label>
    <select id="iframe-dept" name="department">
      <option value="">Choose…</option>
      <option value="CSE">Computer Science</option>
      <option value="ECE">Electronics</option>
      <option value="OPS">Operations</option>
    </select>
  </div>
  <div class="row">
    <label for="iframe-approver">Approver Code</label>
    <input id="iframe-approver" name="approverCode" type="text" placeholder="e.g. HOD-2026" />
  </div>
  <div class="row">
    <label><input id="iframe-approved" name="deptApproved" type="checkbox" /> Department Approved</label>
  </div>
</body>
</html>`;
}

function renderLoginPortal(loggedUser) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Portal Sign-In</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f5f6f8; color: #14161a; margin: 0; padding: 32px 16px; }
    .card { max-width: 380px; margin: 0 auto; background: #fff; border: 1px solid #dfe2e8; border-radius: 10px; padding: 20px; }
    h1 { font-size: 18px; margin: 0 0 14px; }
    .field { margin-bottom: 12px; }
    label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 4px; }
    input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #cdd2db; border-radius: 6px; font-size: 14px; }
    button { width: 100%; background: #4f46e5; color: #fff; border: none; border-radius: 7px; padding: 10px; font-weight: 600; font-size: 13.5px; cursor: pointer; }
    .ok { background: #dcfce7; color: #15803d; padding: 10px; border-radius: 7px; margin-bottom: 12px; font-size: 13px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>University Staff Portal</h1>
    ${loggedUser ? `<div class="ok" id="login-success">Signed in as ${escapeHtml(loggedUser)}</div>` : ''}
    <form id="login-form" method="POST" action="/portal/login">
      <div class="field">
        <label for="login-user">Username / Staff ID</label>
        <input id="login-user" name="username" type="text" autocomplete="username" required placeholder="e.g. prof.sharma" />
      </div>
      <div class="field">
        <label for="login-pass">Password</label>
        <input id="login-pass" name="password" type="password" autocomplete="current-password" required />
      </div>
      <button type="submit" id="login-submit">Sign In</button>
    </form>
  </div>
</body>
</html>`;
}

function renderFilesPortal() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Authenticated Portal Files</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f5f6f8; color: #14161a; margin: 0; padding: 24px 16px; }
    .card { max-width: 680px; margin: 0 auto; background: #fff; border: 1px solid #dfe2e8; border-radius: 10px; padding: 18px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    .file-list { display: grid; gap: 8px; margin-top: 12px; }
    .file-row { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border: 1px solid #e5e7eb; border-radius: 8px; }
    a.dl-link { color: #4f46e5; font-weight: 600; text-decoration: none; }
    .media-row { display: flex; gap: 10px; align-items: center; margin-top: 12px; flex-wrap: wrap; }
  </style>
</head>
<body>
  <div class="card">
    <h1>Semester Reports &amp; Receipts</h1>
    <p>Session cookie <code>autodom_sess</code> is active. Direct downloads and Page Files scanning both inherit this cookie.</p>
    <div class="file-list">
      <div class="file-row"><span>Fee Receipt PDF</span><a class="dl-link" href="/files/report.pdf" download="report.pdf">report.pdf</a></div>
      <div class="file-row"><span>Grade Sheet XLSX</span><a class="dl-link" href="/files/grades.xlsx" download="grades.xlsx">grades.xlsx</a></div>
      <div class="file-row"><span>Attendance CSV</span><a class="dl-link" href="/files/export.csv" download="export.csv">export.csv</a></div>
      <div class="file-row"><span>Syllabus DOCX</span><a class="dl-link" href="/files/handbook.docx" download="handbook.docx">handbook.docx</a></div>
      <div class="file-row"><span>Lab Archive ZIP</span><a class="dl-link" href="/files/bundle.zip" download="bundle.zip">bundle.zip</a></div>
      <div class="file-row"><span>Full Term Backup ZIP (&gt;2MB Range)</span><a class="dl-link" href="/files/large-archive.zip" download="large-archive.zip">large-archive.zip</a></div>
      <div class="file-row"><span>Dynamic ERP Export</span><button id="btn-dynamic-erp-export" type="button" data-download="/files/dynamic-export?id=99">Download Dynamic Marksheet PDF</button></div>
      <div class="file-row"><span>Client Blob CSV Export</span><button id="btn-blob-csv-export" type="button">Export Blob CSV</button></div>
    </div>
    <div class="media-row">
      <a class="dl-link" href="/files/campus.png" download="campus.png">campus.png</a>
      <a class="dl-link" href="/files/idcard.jpg" download="idcard.jpg">idcard.jpg</a>
      <a class="dl-link" href="/files/lecture.mp4" download="lecture.mp4">lecture.mp4</a>
    </div>
    <ins class="adsbygoogle" data-ad-slot="9988" style="display:block;margin-top:12px;">
      <a class="btn" href="https://ads.doubleclick.net/click">Sponsored Ad Button</a>
    </ins>
  </div>
  <script>
    document.getElementById('btn-dynamic-erp-export').addEventListener('click', function () {
      window.location.href = '/files/dynamic-export?id=99';
    });
    document.getElementById('btn-blob-csv-export').addEventListener('click', function () {
      var blob = new Blob(['roll,marks\\nCS101,39\\nCS102,40\\n'], { type: 'text/csv' });
      var blobUrl = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = blobUrl;
      a.download = 'client-export.csv';
      a.click();
    });
  </script>
</body>
</html>`;
}

function renderMobileWidePortal(students) {
  const rowsHtml = students
    .concat(
      Array.from({ length: 6 }, (_, i) => ({
        roll: `CS20${i + 1}`,
        name: `Student Sample ${i + 1}`,
        grade: 'Pending',
      }))
    )
    .map(
      (s, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td>${escapeHtml(s.roll)}</td>
        <td>${escapeHtml(s.name)}</td>
        <td>B.Tech Computer Science</td>
        <td>Semester VI</td>
        <td><input type="number" name="wide_${escapeHtml(s.roll)}_mid" value="" placeholder="0-40" style="width:90px;" /></td>
        <td><input type="number" name="wide_${escapeHtml(s.roll)}_end" value="" placeholder="0-60" style="width:90px;" /></td>
        <td><input type="text" name="wide_${escapeHtml(s.roll)}_rem" value="" placeholder="Remarks" style="width:150px;" /></td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en" style="background:#18181b;">
<head>
  <meta charset="UTF-8" />
  <title>MEU Legacy Wide Table Portal</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #ffffff; color: #14161a; }
    .meu-header {
      position: fixed;
      top: 0;
      left: 0;
      right: 0;
      height: 52px;
      background: #1e293b;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 14px;
      z-index: 100;
    }
    .meu-menu-btn {
      background: #334155;
      color: #ffffff;
      border: 1px solid #475569;
      border-radius: 6px;
      padding: 6px 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .page-wrapper {
      width: 980px;
      margin: 0 auto;
      padding: 66px 14px 18px;
      background: #ffffff;
    }
    .table-card {
      width: 100%;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      background: #ffffff;
    }
    table.wide-erp {
      width: 880px;
      border-collapse: collapse;
    }
    table.wide-erp th, table.wide-erp td {
      padding: 10px 12px;
      border-bottom: 1px solid #e2e8f0;
      text-align: left;
      white-space: nowrap;
      font-size: 13px;
    }
    table.wide-erp th {
      background: #f8fafc;
      font-weight: 700;
    }
    .gn-footer {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      height: 38px;
      background: #0f172a;
      color: #e2e8f0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      z-index: 100;
    }
  </style>
</head>
<body>
  <header class="meu-header">
    <strong>MEU University Portal</strong>
    <button id="meu-header-menu" class="meu-menu-btn" type="button">Menu</button>
  </header>
  <main class="page-wrapper">
    <h1>Department Practical Marks (Wide Table)</h1>
    <div class="table-card" id="wide-table-card">
      <table id="wide-portal-table" class="wide-erp">
        <thead>
          <tr><th>#</th><th>Roll No</th><th>Student Name</th><th>Program</th><th>Term</th><th>Midterm</th><th>Endterm</th><th>Remarks</th></tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  </main>
  <footer id="gn-footer" class="gn-footer">© Powered by GNWebSoft Pvt. Ltd.</footer>
</body>
</html>`;
}

module.exports = {
  startDemoServer,
  createInitialStudents,
};
