package com.autodom.browser

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread

class LocalDemoServer {
    data class Student(
        val roll: String,
        val name: String,
        var internal: String = "",
        var lab: String = "",
        var verified: Boolean = false,
        var grade: String = "Pending",
        var remarks: String = ""
    )

    private var serverSocket: ServerSocket? = null
    @Volatile private var running = false
    private val students = createInitialStudents().toMutableList()
    private var saveCounter = 0
    private var lastSpaSubmission: String? = null

    var port: Int = 0
        private set

    val baseUrl: String
        get() = "http://127.0.0.1:$port"

    fun start() {
        if (running) return
        val ss = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        serverSocket = ss
        port = ss.localPort
        running = true
        thread(isDaemon = true, name = "AutoDomDemoHttp") {
            while (running) {
                try {
                    val client = ss.accept()
                    thread(isDaemon = true) { handleClient(client) }
                } catch (_: Exception) {
                    if (!running) break
                }
            }
        }
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
    }

    private fun handleClient(socket: Socket) {
        socket.use { sock ->
            val input = BufferedInputStream(sock.getInputStream())
            val headerBytes = ByteArrayOutputStream()
            var prev = 0
            var matched = 0
            while (true) {
                val b = input.read()
                if (b == -1) break
                headerBytes.write(b)
                if ((matched == 0 || matched == 2) && b == '\r'.code) matched++
                else if ((matched == 1 || matched == 3) && b == '\n'.code) matched++
                else matched = if (b == '\r'.code) 1 else 0
                if (matched == 4) break
                prev = b
            }

            val rawHeaders = headerBytes.toString("UTF-8")
            val lines = rawHeaders.split("\r\n")
            if (lines.isEmpty()) return
            val parts = lines[0].split(" ")
            if (parts.size < 2) return
            val method = parts[0].uppercase()
            val rawTarget = parts[1]

            var contentLength = 0
            for (i in 1 until lines.size) {
                val idx = lines[i].indexOf(':')
                if (idx > 0) {
                    val k = lines[i].substring(0, idx).trim().lowercase()
                    val v = lines[i].substring(idx + 1).trim()
                    if (k == "content-length") {
                        contentLength = v.toIntOrNull() ?: 0
                    }
                }
            }

            val bodyStr = if (contentLength > 0) {
                val buf = ByteArray(contentLength)
                var read = 0
                while (read < contentLength) {
                    val n = input.read(buf, read, contentLength - read)
                    if (n <= 0) break
                    read += n
                }
                String(buf, 0, read, Charsets.UTF_8)
            } else {
                ""
            }

            val qIdx = rawTarget.indexOf('?')
            val path = if (qIdx >= 0) rawTarget.substring(0, qIdx) else rawTarget
            val queryStr = if (qIdx >= 0) rawTarget.substring(qIdx + 1) else ""
            val queryParams = parseParams(queryStr)

            val out = sock.getOutputStream()
            synchronized(this) {
                route(method, path, queryParams, bodyStr, out)
            }
        }
    }

    private fun route(
        method: String,
        path: String,
        query: Map<String, String>,
        body: String,
        out: OutputStream
    ) {
        when {
            path == "/" || path == "/home" -> {
                sendHtml(out, 200, renderStartPage())
            }
            path == "/portal/marks" && method == "GET" -> {
                val page = (query["page"]?.toIntOrNull() ?: 1).coerceIn(1, 3)
                val sortMode = query["sort"] ?: if (saveCounter % 2 == 1) "name" else "roll"
                val savedMsg = query["saved"] == "1"
                val start = (page - 1) * 4
                var pageRows = students.subList(start, minOf(start + 4, students.size)).toList()
                pageRows = when (sortMode) {
                    "name" -> pageRows.sortedBy { it.name }
                    "reverse" -> pageRows.reversed()
                    else -> pageRows
                }
                sendHtml(out, 200, renderMarksPortal(page, 3, pageRows, sortMode, savedMsg))
            }
            path == "/portal/marks/save" && method == "POST" -> {
                val form = parseParams(body)
                val page = (form["page"]?.toIntOrNull() ?: 1).coerceIn(1, 3)
                saveCounter++
                for (s in students) {
                    val p = "row_${s.roll}_"
                    if (form.containsKey("${p}present")) {
                        s.internal = form["${p}internal"] ?: s.internal
                        s.lab = form["${p}lab"] ?: s.lab
                        s.verified = form["${p}verified"] == "on"
                        s.grade = form["${p}grade"] ?: s.grade
                        s.remarks = form["${p}remarks"] ?: s.remarks
                    }
                }
                val nextSort = if (saveCounter % 2 == 1) "name" else "reverse"
                sendRedirect(out, "/portal/marks?page=$page&sort=$nextSort&saved=1")
            }
            path == "/portal/marks/reset" && method == "POST" -> {
                students.clear()
                students.addAll(createInitialStudents())
                saveCounter = 0
                sendRedirect(out, "/portal/marks?page=1")
            }
            path == "/portal/spa-form" -> {
                sendHtml(out, 200, renderSpaPortal(lastSpaSubmission))
            }
            path == "/portal/spa-form/submit" && method == "POST" -> {
                lastSpaSubmission = body
                sendJson(out, 200, "{\"ok\":true,\"submission\":$body}")
            }
            path == "/portal/iframe-dept" -> {
                sendHtml(out, 200, renderIframeDept())
            }
            path == "/portal/login" && method == "GET" -> {
                sendHtml(out, 200, renderLoginPortal(query["user"]))
            }
            path == "/portal/login" && method == "POST" -> {
                val form = parseParams(body)
                val user = form["username"] ?: "user"
                sendRedirect(out, "/portal/login?user=${java.net.URLEncoder.encode(user, "UTF-8")}")
            }
            else -> {
                sendText(out, 404, "Not found")
            }
        }
    }

    private fun parseParams(raw: String): Map<String, String> {
        if (raw.isBlank()) return emptyMap()
        val map = LinkedHashMap<String, String>()
        for (pair in raw.split("&")) {
            val eq = pair.indexOf('=')
            if (eq > 0) {
                val k = URLDecoder.decode(pair.substring(0, eq), "UTF-8")
                val v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
                map[k] = v
            }
        }
        return map
    }

    private fun sendHtml(out: OutputStream, status: Int, html: String) {
        val bytes = html.toByteArray(Charsets.UTF_8)
        val hdr = "HTTP/1.1 $status OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
        out.write(hdr.toByteArray(Charsets.UTF_8))
        out.write(bytes)
        out.flush()
    }

    private fun sendJson(out: OutputStream, status: Int, json: String) {
        val bytes = json.toByteArray(Charsets.UTF_8)
        val hdr = "HTTP/1.1 $status OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
        out.write(hdr.toByteArray(Charsets.UTF_8))
        out.write(bytes)
        out.flush()
    }

    private fun sendText(out: OutputStream, status: Int, txt: String) {
        val bytes = txt.toByteArray(Charsets.UTF_8)
        val hdr = "HTTP/1.1 $status Not Found\r\nContent-Type: text/plain\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
        out.write(hdr.toByteArray(Charsets.UTF_8))
        out.write(bytes)
        out.flush()
    }

    private fun sendRedirect(out: OutputStream, location: String) {
        val hdr = "HTTP/1.1 302 Found\r\nLocation: $location\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        out.write(hdr.toByteArray(Charsets.UTF_8))
        out.flush()
    }

    private fun esc(s: String): String =
        s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

    private fun createInitialStudents(): List<Student> = listOf(
        Student("CS101", "Aarav Sharma"),
        Student("CS102", "Diya Patel"),
        Student("CS103", "Kabir Mehta"),
        Student("CS104", "Meera Nair"),
        Student("CS105", "Rohan Verma"),
        Student("CS106", "Ananya Iyer"),
        Student("CS107", "Vikram Singh"),
        Student("CS108", "Sneha Joshi"),
        Student("CS109", "Arjun Rao"),
        Student("CS110", "Priya Das"),
        Student("CS111", "Nikhil Gupta"),
        Student("CS112", "Tara Kulkarni")
    )

    private fun renderStartPage(): String = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>AutoDOM — New Tab</title>
  <style>
    * { box-sizing: border-box; }
    html { height: 100%; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #f5f6f8; color: #14161a; min-height: 100vh; min-height: 100dvh; display: flex; flex-direction: column; padding: calc(20px + env(safe-area-inset-top, 0px)) 16px calc(24px + env(safe-area-inset-bottom, 0px)); }
    .container { width: 100%; max-width: 720px; margin: 0 auto; flex: 1 1 auto; display: flex; flex-direction: column; }
    h1 { font-size: 20px; margin: 0 0 4px; }
    .sub { color: #525866; font-size: 13px; margin: 0 0 20px; }
    .search-form { display: flex; gap: 8px; background: #fff; border: 1px solid #dfe2e8; border-radius: 10px; padding: 6px; margin-bottom: 22px; }
    .search-form input { flex: 1; border: none; outline: none; padding: 8px; font-size: 14px; }
    .search-form button { border: none; border-radius: 7px; background: #18181b; color: #fff; padding: 0 14px; font-weight: 600; min-height: 44px; }
    .lbl { font-size: 11px; font-weight: 600; color: #7b8290; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 8px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; align-content: start; }
    .card { background: #fff; border: 1px solid #dfe2e8; border-radius: 10px; padding: 14px; text-decoration: none; color: inherit; display: flex; flex-direction: column; gap: 6px; }
    .card-t { font-weight: 600; font-size: 14px; }
    .card-d { font-size: 12.5px; color: #525866; line-height: 1.4; }
    .card-a { color: #4f46e5; font-size: 12.5px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <h1>AutoDOM Browser</h1>
    <p class="sub">Form schema extraction, dry-run overlays, and reload-persistent automation.</p>
    <form class="search-form" id="home-nav-form">
      <input id="home-url-input" type="text" placeholder="Open URL (https://…) or search" autocomplete="off" />
      <button type="submit">Open</button>
    </form>
    <div class="lbl">Local Test Portals</div>
    <div class="grid">
      <a class="card" href="/portal/marks">
        <div class="card-t">University Marks Portal</div>
        <div class="card-d">3-page table (12 rows) with HTTP POST reload and row re-sorting.</div>
        <div class="card-a">Open →</div>
      </a>
      <a class="card" href="/portal/spa-form">
        <div class="card-t">Controlled SPA + Iframe</div>
        <div class="card-d">Event-bound inputs paired with a department approval iframe.</div>
        <div class="card-a">Open →</div>
      </a>
      <a class="card" href="/portal/login">
        <div class="card-t">Portal Sign-In (Password Vault)</div>
        <div class="card-d">Test saving login credentials across POST redirects and autofill.</div>
        <div class="card-a">Open →</div>
      </a>
    </div>
  </div>
  <script>
    document.getElementById('home-nav-form').addEventListener('submit', function(e) {
      e.preventDefault();
      var raw = document.getElementById('home-url-input').value.trim();
      if (!raw) return;
      if (/^https?:\/\//i.test(raw)) window.location.href = raw;
      else if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(\/.*)?$/.test(raw)) window.location.href = 'https://' + raw;
      else window.location.href = 'https://duckduckgo.com/?q=' + encodeURIComponent(raw);
    });
  </script>
</body>
</html>"""

    private fun renderMarksPortal(
        page: Int,
        totalPages: Int,
        rows: List<Student>,
        sortMode: String,
        savedMsg: Boolean
    ): String {
        val filled = students.count { it.internal.isNotEmpty() || it.lab.isNotEmpty() }
        val rowsHtml = buildString {
            for (s in rows) {
                val r = esc(s.roll)
                val opts = listOf("Pending", "Pass", "Distinction", "Absent").joinToString("") { g ->
                    "<option value=\"$g\" ${if (s.grade == g) "selected" else ""}>$g</option>"
                }
                append(
                    """
                    <tr>
                      <td>$r<input type="hidden" name="row_${r}_present" value="1" /></td>
                      <td>${esc(s.name)}</td>
                      <td><input type="number" name="row_${r}_internal" min="0" max="40" value="${esc(s.internal)}" /></td>
                      <td><input type="number" name="row_${r}_lab" min="0" max="60" value="${esc(s.lab)}" /></td>
                      <td><input type="checkbox" name="row_${r}_verified" ${if (s.verified) "checked" else ""} /></td>
                      <td><select name="row_${r}_grade">$opts</select></td>
                      <td><input type="text" name="row_${r}_remarks" maxlength="25" value="${esc(s.remarks)}" /></td>
                    </tr>
                    """.trimIndent()
                )
            }
        }

        val pageLinks = (1..totalPages).joinToString("") { p ->
            "<a class=\"page-link ${if (p == page) "active" else ""}\" href=\"/portal/marks?page=$p&sort=${esc(sortMode)}\">$p</a>"
        }

        return """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>University ERP — Marks (Page $page/$totalPages)</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f5f6f8; color: #14161a; margin: 0; padding: 14px; }
    .topbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
    h1 { font-size: 17px; margin: 0; }
    .meta { font-size: 12px; color: #525866; }
    .banner { background: #dcfce7; border: 1px solid #86efac; color: #15803d; padding: 8px 12px; border-radius: 7px; margin-bottom: 10px; font-weight: 600; font-size: 12.5px; }
    .tbl-wrap { overflow-x: auto; background: #fff; border: 1px solid #dfe2e8; border-radius: 8px; }
    table { width: 100%; border-collapse: collapse; min-width: 620px; }
    th, td { border-bottom: 1px solid #ebedef; padding: 8px; text-align: left; font-size: 13px; }
    th { background: #18181b; color: #fff; font-size: 12px; }
    input[type="number"] { width: 64px; padding: 5px; border: 1px solid #cdd2db; border-radius: 5px; }
    input[type="text"], select { padding: 5px; border: 1px solid #cdd2db; border-radius: 5px; }
    .footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
    .pagination { display: flex; gap: 6px; }
    .page-link { padding: 6px 11px; border: 1px solid #cdd2db; border-radius: 6px; text-decoration: none; color: #14161a; background: #fff; font-size: 12.5px; font-weight: 600; }
    .page-link.active { background: #4f46e5; color: #fff; border-color: #4f46e5; }
    .btn-save { background: #15803d; color: #fff; border: none; padding: 9px 16px; border-radius: 7px; font-weight: 600; font-size: 13.5px; }
    .btn-reset { background: #fff; border: 1px solid #cdd2db; padding: 6px 10px; border-radius: 6px; font-size: 12px; }
  </style>
</head>
<body>
  <div class="topbar">
    <div>
      <h1>University Exam Marks Portal</h1>
      <div class="meta">Page $page of $totalPages · Sort: <strong>${esc(sortMode)}</strong> · Saved: <strong>$filled / ${students.size}</strong></div>
    </div>
    <form method="POST" action="/portal/marks/reset" style="margin:0"><button type="submit" class="btn-reset">Reset Demo</button></form>
  </div>
  ${if (savedMsg) "<div class=\"banner\">Page $page saved! Table rows re-sorted on reload (${esc(sortMode)}).</div>" else ""}
  <form id="marks-form" method="POST" action="/portal/marks/save">
    <input type="hidden" name="page" value="$page" />
    <div class="tbl-wrap">
      <table id="marks-table">
        <thead><tr><th>Roll No</th><th>Name</th><th>Internal</th><th>Lab</th><th>Verified</th><th>Grade</th><th>Remarks</th></tr></thead>
        <tbody>$rowsHtml</tbody>
      </table>
    </div>
    <div class="footer">
      <div class="pagination" aria-label="Pagination">
        ${if (page > 1) "<a class=\"page-link prev-page\" href=\"/portal/marks?page=${page - 1}&sort=${esc(sortMode)}\">Previous</a>" else ""}
        $pageLinks
        ${if (page < totalPages) "<a class=\"page-link next-page\" href=\"/portal/marks?page=${page + 1}&sort=${esc(sortMode)}\">Next</a>" else ""}
      </div>
      <button type="submit" id="save-marks-btn" class="btn-save">Save Page Marks</button>
    </div>
  </form>
</body>
</html>"""
    }

    private fun renderSpaPortal(lastSubmission: String?): String = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Controlled SPA Form + Iframe</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f5f6f8; color: #14161a; margin: 0; padding: 14px; }
    .wrap { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #dfe2e8; border-radius: 10px; padding: 16px; }
    .field { margin-bottom: 12px; }
    label { display: block; font-weight: 600; font-size: 12.5px; margin-bottom: 4px; }
    input[type="text"], input[type="email"], select, textarea { width: 100%; padding: 8px; border: 1px solid #cdd2db; border-radius: 6px; font-size: 14px; }
    .state-box { background: #f8f9fa; border: 1px solid #dfe2e8; border-radius: 6px; padding: 10px; font-family: monospace; font-size: 11.5px; margin: 12px 0; word-break: break-all; }
    iframe { width: 100%; height: 150px; border: 1px solid #cdd2db; border-radius: 6px; }
    .btn { background: #4f46e5; color: #fff; border: none; padding: 10px 16px; border-radius: 7px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1 style="margin:0 0 12px;font-size:18px;">Controlled SPA Onboarding Form</h1>
    <form id="spa-form">
      <div class="field"><label for="spa-fullname">Full Name</label><input id="spa-fullname" name="fullName" type="text" required /></div>
      <div class="field"><label for="spa-email">Work Email</label><input id="spa-email" name="email" type="email" required /></div>
      <div class="field"><label for="spa-role">Role</label>
        <select id="spa-role" name="role" required><option value="">-- Select --</option><option value="eng">Engineering</option><option value="ops">Operations</option><option value="edu">Faculty</option></select>
      </div>
      <div class="field"><label><input id="spa-nda" name="ndaSigned" type="checkbox" /> NDA Confirmed</label></div>
      <div class="field"><label for="spa-notes">Notes</label><textarea id="spa-notes" name="notes" rows="2" maxlength="120"></textarea></div>
      <div class="state-box" id="spa-state-preview">Controlled State: {}</div>
      <div class="field"><label>Department Iframe</label><iframe src="/portal/iframe-dept" name="deptFrame"></iframe></div>
      <button type="submit" id="spa-submit-btn" class="btn">Submit Onboarding</button>
    </form>
    <div id="spa-submit-result" style="margin-top:10px;font-weight:600;color:#15803d;">${if (lastSubmission != null) "Last: ${esc(lastSubmission)}" else ""}</div>
  </div>
  <script>
    const controlledState = { fullName: '', email: '', role: '', ndaSigned: false, notes: '' };
    const preview = document.getElementById('spa-state-preview');
    function sync() { preview.textContent = 'Controlled State: ' + JSON.stringify(controlledState); }
    for (const id of ['spa-fullname', 'spa-email', 'spa-role', 'spa-notes']) {
      const el = document.getElementById(id);
      el.addEventListener('input', () => { controlledState[el.name] = el.value; sync(); });
      el.addEventListener('change', () => { controlledState[el.name] = el.value; sync(); });
    }
    const nda = document.getElementById('spa-nda');
    nda.addEventListener('change', () => { controlledState.ndaSigned = nda.checked; sync(); });
    document.getElementById('spa-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const resp = await fetch('/portal/spa-form/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(controlledState) });
      const json = await resp.json();
      document.getElementById('spa-submit-result').textContent = 'Submitted: ' + JSON.stringify(json.submission);
    });
  </script>
</body>
</html>"""

    private fun renderIframeDept(): String = """<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><style>body{font-family:system-ui,sans-serif;margin:0;padding:10px;background:#f8f9fa;font-size:12.5px}.row{display:flex;gap:8px;align-items:center;margin-bottom:8px}label{font-weight:600;min-width:105px}</style></head>
<body>
  <div class="row"><label for="iframe-dept">Department</label><select id="iframe-dept" name="department"><option value="">Choose…</option><option value="CSE">CSE</option><option value="ECE">ECE</option><option value="OPS">OPS</option></select></div>
  <div class="row"><label for="iframe-approver">Approver Code</label><input id="iframe-approver" name="approverCode" type="text" /></div>
  <div class="row"><label><input id="iframe-approved" name="deptApproved" type="checkbox" /> Approved</label></div>
</body>
</html>"""

    private fun renderLoginPortal(loggedUser: String?): String = """<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Portal Sign-In</title>
  <style>
    body { font-family: system-ui, sans-serif; background: #f5f6f8; color: #14161a; margin: 0; padding: 24px 14px; }
    .card { max-width: 380px; margin: 0 auto; background: #fff; border: 1px solid #dfe2e8; border-radius: 10px; padding: 18px; }
    h1 { font-size: 18px; margin: 0 0 14px; }
    .field { margin-bottom: 12px; }
    label { display: block; font-size: 12.5px; font-weight: 600; margin-bottom: 4px; }
    input { width: 100%; box-sizing: border-box; padding: 9px 10px; border: 1px solid #cdd2db; border-radius: 6px; font-size: 14px; }
    button { width: 100%; background: #4f46e5; color: #fff; border: none; border-radius: 7px; padding: 11px; font-weight: 600; font-size: 14px; }
    .ok { background: #dcfce7; color: #15803d; padding: 10px; border-radius: 7px; margin-bottom: 12px; font-size: 13px; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <h1>University Staff Portal</h1>
    ${if (!loggedUser.isNullOrBlank()) "<div class=\"ok\" id=\"login-success\">Signed in as ${esc(loggedUser)}</div>" else ""}
    <form id="login-form" method="POST" action="/portal/login">
      <div class="field"><label for="login-user">Username / Staff ID</label><input id="login-user" name="username" type="text" autocomplete="username" required /></div>
      <div class="field"><label for="login-pass">Password</label><input id="login-pass" name="password" type="password" autocomplete="current-password" required /></div>
      <button type="submit" id="login-submit">Sign In</button>
    </form>
  </div>
</body>
</html>"""
}
