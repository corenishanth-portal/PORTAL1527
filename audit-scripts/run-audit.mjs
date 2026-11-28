import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const AUDIT_DIR = path.join(ROOT, "portal-complete-audit");
const SCREENSHOTS_DIR = path.join(AUDIT_DIR, "screenshots");
const TRACES_DIR = path.join(AUDIT_DIR, "traces");

fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
fs.mkdirSync(TRACES_DIR, { recursive: true });

const BASE_URL = (process.env.AUDIT_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const NAV_DELAY_MS = 350;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safeSlug = (s) => s.replace(/[^a-zA-Z0-9_-]/g, "_").replace(/^_+|_+$/g, "") || "root";

function maskSecrets(text) {
  if (!text) return "";
  let out = String(text);
  for (const [k, v] of Object.entries(process.env)) {
    if (v && v.length >= 6 && /(SECRET|PASSWORD|KEY|TOKEN|DATABASE_URL|DIRECT_URL|AUDIT_.*_PASSWORD)/i.test(k)) {
      out = out.split(v).join(`[MASKED:${k}]`);
    }
  }
  return out;
}

function scanDestructiveActions() {
  const results = [];
  const dirs = [path.join(ROOT, "frontend"), path.join(ROOT, "app")];
  const pattern = /(Delete|Remove|Reset|Force Logout|Deactivate|Submit Grades|Submit Attendance|Broadcast|Send Notification|Send Email|Send Wishes|Clear All|Erase|Purge)/i;

  function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx|ts)$/.test(e.name)) {
        const lines = fs.readFileSync(p, "utf8").split(/\r?\n/);
        lines.forEach((line, idx) => {
          if (/<button|onClick=|confirm\(/i.test(line) && pattern.test(line)) {
            results.push({
              file: path.relative(ROOT, p).replace(/\\/g, "/"),
              line: idx + 1,
              snippet: line.trim().slice(0, 140),
            });
          }
        });
      }
    }
  }
  dirs.forEach(walk);
  return results.slice(0, 100);
}

async function auditPageOnce(context, role, routePath, viewportName, viewport) {
  const page = await context.newPage();
  await page.setViewportSize(viewport);

  const consoleErrors = [];
  const consoleWarnings = [];
  const pageErrors = [];
  const cspViolations = [];
  const failedRequests = [];
  const httpErrors = [];
  const slowRequests = [];
  const largePayloads = [];
  const endpointCounts = new Map();

  await page.addInitScript(() => {
    window.__auditCspViolations = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__auditCspViolations.push({
        blockedURI: e.blockedURI,
        violatedDirective: e.violatedDirective,
        effectiveDirective: e.effectiveDirective,
        sourceFile: e.sourceFile,
        lineNumber: e.lineNumber,
      });
    });
  });

  page.on("console", (msg) => {
    const txt = maskSecrets(msg.text());
    if (msg.type() === "error") consoleErrors.push({ text: txt, location: msg.location() });
    else if (msg.type() === "warning") consoleWarnings.push({ text: txt, location: msg.location() });
  });

  page.on("pageerror", (err) => {
    pageErrors.push({ message: maskSecrets(err.message) });
  });

  page.on("requestfailed", (req) => {
    failedRequests.push({
      url: req.url(),
      method: req.method(),
      resourceType: req.resourceType(),
      failure: req.failure()?.errorText || "unknown",
    });
  });

  page.on("response", async (res) => {
    const url = res.url();
    const status = res.status();
    const pathname = (() => {
      try { return new URL(url).pathname; } catch { return url; }
    })();
    endpointCounts.set(pathname, (endpointCounts.get(pathname) || 0) + 1);

    if (status >= 400) {
      httpErrors.push({ url, pathname, status, statusText: res.statusText() });
    }
    const cl = Number(res.headers()["content-length"] || 0);
    if (cl > 500 * 1024) {
      largePayloads.push({ url, pathname, bytes: cl });
    }
  });

  const targetUrl = `${BASE_URL}${routePath}`;
  const start = Date.now();
  let status = 0;
  let finalUrl = targetUrl;
  let navError = null;

  try {
    await context.tracing.start({ screenshots: true, snapshots: true }).catch(() => {});
    const resp = await page.goto(targetUrl, { waitUntil: "load", timeout: 12000 }).catch(async () => {
      return await page.goto(targetUrl, { waitUntil: "domcontentloaded", timeout: 10000 });
    });
    status = resp ? resp.status() : 0;
    finalUrl = page.url();
    await sleep(1200);
  } catch (err) {
    navError = maskSecrets(err instanceof Error ? err.message : String(err));
  }

  const loadTimeMs = Date.now() - start;

  let domMetrics = {
    hasHorizontalOverflow: false,
    brokenImages: 0,
    missingAltImages: 0,
    hasErrorBoundary: false,
    swRegistrations: 0,
    ttfbMs: null,
    fcpMs: null,
    transferSizeBytes: 0,
    requestCount: 0,
  };

  try {
    const collected = await page.evaluate(async () => {
      const csp = window.__auditCspViolations || [];
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const imgs = Array.from(document.querySelectorAll("img"));
      const brokenImages = imgs.filter((i) => !i.complete || i.naturalWidth === 0).length;
      const missingAltImages = imgs.filter((i) => !i.hasAttribute("alt")).length;
      const bodyText = document.body?.innerText || "";
      const hasErrorBoundary = /Something went wrong|DashboardError|Application error/i.test(bodyText);

      let swRegistrations = 0;
      if ("serviceWorker" in navigator) {
        try {
          const regs = await navigator.serviceWorker.getRegistrations();
          swRegistrations = regs.length;
        } catch {}
      }

      const nav = performance.getEntriesByType("navigation")[0];
      const paint = performance.getEntriesByName("first-contentful-paint")[0];
      const resources = performance.getEntriesByType("resource");
      const transferSizeBytes = resources.reduce((acc, r) => acc + (r.transferSize || 0), 0);

      return {
        csp,
        overflow,
        brokenImages,
        missingAltImages,
        hasErrorBoundary,
        swRegistrations,
        ttfbMs: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
        fcpMs: paint ? Math.round(paint.startTime) : null,
        transferSizeBytes,
        requestCount: resources.length,
      };
    });

    cspViolations.push(...collected.csp);
    domMetrics = {
      hasHorizontalOverflow: collected.overflow,
      brokenImages: collected.brokenImages,
      missingAltImages: collected.missingAltImages,
      hasErrorBoundary: collected.hasErrorBoundary,
      swRegistrations: collected.swRegistrations,
      ttfbMs: collected.ttfbMs,
      fcpMs: collected.fcpMs,
      transferSizeBytes: collected.transferSizeBytes,
      requestCount: collected.requestCount,
    };
  } catch {}

  const screenshotRel = `screenshots/${safeSlug(role)}_${safeSlug(routePath)}_${viewportName}.png`;
  try {
    await page.screenshot({ path: path.join(AUDIT_DIR, screenshotRel), fullPage: true });
  } catch {}

  await page.close();

  const pollingFloods = [];
  for (const [ep, count] of endpointCounts.entries()) {
    if (count > 5) pollingFloods.push({ endpoint: ep, count });
  }

  const isFailed =
    Boolean(navError) ||
    status >= 500 ||
    pageErrors.length > 0 ||
    consoleErrors.length > 0 ||
    cspViolations.length > 0 ||
    domMetrics.hasErrorBoundary ||
    httpErrors.some((h) => h.status >= 500 || (h.status === 404 && !h.pathname.includes("favicon")));

  let tracePath = null;
  if (isFailed) {
    const traceRel = `traces/${safeSlug(role)}_${safeSlug(routePath)}_${viewportName}.zip`;
    try {
      await context.tracing.stop({ path: path.join(AUDIT_DIR, traceRel) });
      tracePath = traceRel;
    } catch {}
  } else {
    await context.tracing.stop().catch(() => {});
  }

  return {
    role,
    url: routePath,
    finalUrl,
    viewport: viewportName,
    status,
    loadTimeMs,
    navError,
    consoleErrors,
    consoleWarnings,
    pageErrors,
    cspViolations,
    failedRequests,
    httpErrors,
    slowRequests,
    largePayloads,
    pollingFloods,
    domMetrics,
    screenshotPath: screenshotRel,
    tracePath,
    passed: !isFailed,
  };
}

async function main() {
  const routesData = JSON.parse(fs.readFileSync(path.join(AUDIT_DIR, "all-routes.json"), "utf8"));
  const rolesData = JSON.parse(fs.readFileSync(path.join(AUDIT_DIR, "all-user-roles.json"), "utf8"));

  const progress = {
    startedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    entries: [],
  };
  const saveProgress = () => {
    fs.writeFileSync(path.join(AUDIT_DIR, "progress.json"), JSON.stringify(progress, null, 2));
  };

  const browser = await chromium.launch({
    channel: "chrome",
    headless: true,
    args: ["--no-sandbox"],
  });

  const allTestResults = [];
  const authErrors = [];
  const authzFindings = [];
  const coverageRows = [];
  const missingCredentials = [];

  try {
    // 1. PUBLIC / UNAUTHENTICATED ROLE
    const publicContext = await browser.newContext({ ignoreHTTPSErrors: true });
    const publicPages = routesData.routes.filter(
      (r) => !r.authRequired && (r.type === "page" || r.type === "static" || r.type === "worker")
    );

    const viewports = [
      { name: "desktop", size: { width: 1440, height: 900 } },
      { name: "mobile", size: { width: 390, height: 844 } },
    ];

    let publicPassed = 0;
    let publicFailed = 0;

    for (const r of publicPages) {
      let pageOk = true;
      for (const vp of viewports) {
        if ((r.type === "static" || r.type === "worker") && vp.name === "mobile") continue;
        let res = await auditPageOnce(publicContext, "PUBLIC", r.path, vp.name, vp.size);
        let stability = "CONSISTENT";
        if (!res.passed) {
          await sleep(NAV_DELAY_MS);
          const retry = await auditPageOnce(publicContext, "PUBLIC", r.path, vp.name, vp.size);
          if (retry.passed) {
            stability = "FLAKY";
            res = { ...retry, passed: true, flakyNote: "Failed first attempt, passed on retry" };
          }
        }
        res.stability = stability;
        if (!res.passed) pageOk = false;
        allTestResults.push(res);
        progress.entries.push({ role: "PUBLIC", route: r.path, viewport: vp.name, status: res.passed ? "PASSED" : "FAILED", httpStatus: res.status });
        saveProgress();
        await sleep(NAV_DELAY_MS);
      }
      if (pageOk) publicPassed++;
      else publicFailed++;
    }

    // Check unauthenticated access to protected pages & APIs (Phase 4)
    const protectedCheckPages = ["/dashboard/admin", "/dashboard/teacher", "/dashboard/parent", "/staff/my-bus", "/settings", "/notifications"];
    for (const p of protectedCheckPages) {
      const page = await publicContext.newPage();
      const resp = await page.goto(`${BASE_URL}${p}`, { waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => null);
      const finalUrl = page.url();
      const status = resp ? resp.status() : 0;
      const blocked = finalUrl.includes("/login") || status === 401 || status === 403;
      authzFindings.push({
        role: "PUBLIC",
        target: p,
        type: "page",
        expected: "401/403 or redirect to /login",
        actualStatus: status,
        finalUrl,
        passed: blocked,
        severity: blocked ? "INFO" : "CRITICAL",
      });
      await page.close();
      await sleep(NAV_DELAY_MS);
    }

    const protectedApis = [
      { path: "/api/stats/summary", method: "GET" },
      { path: "/api/notifications/unread-count", method: "GET" },
      { path: "/api/users", method: "GET" },
      { path: "/api/buses", method: "GET" },
      { path: "/api/push/register", method: "POST" },
      { path: "/api/cron/cleanup-attachments", method: "GET" },
    ];
    for (const api of protectedApis) {
      const r = await publicContext.request.fetch(`${BASE_URL}${api.path}`, { method: api.method });
      const st = r.status();
      const blocked = st === 401 || st === 403;
      authzFindings.push({
        role: "PUBLIC",
        target: `${api.method} ${api.path}`,
        type: "api",
        expected: "401 or 403",
        actualStatus: st,
        passed: blocked,
        severity: blocked ? "INFO" : "CRITICAL",
      });
    }

    await publicContext.close();

    coverageRows.push({
      role: "PUBLIC",
      totalPages: publicPages.length,
      tested: publicPages.length,
      passed: publicPassed,
      failed: publicFailed,
      notTested: 0,
      reason: null,
    });

    // 2. AUTHENTICATED ROLES
    for (const roleInfo of rolesData.roles.filter((r) => r.role !== "PUBLIC")) {
      const rolePages = routesData.routes.filter(
        (r) => r.type === "page" && r.dynamicParams.length === 0 && (r.rolesAllowed.includes(roleInfo.role) || !r.authRequired)
      );

      if (!roleInfo.hasCredentials) {
        missingCredentials.push({
          role: roleInfo.role,
          expectedEnvVars: [roleInfo.envEmailKey, roleInfo.envPasswordKey],
          untestedPagesCount: rolePages.length,
        });
        coverageRows.push({
          role: roleInfo.role,
          totalPages: rolePages.length,
          tested: 0,
          passed: 0,
          failed: 0,
          notTested: rolePages.length,
          reason: `Missing test credentials (${roleInfo.envEmailKey} / ${roleInfo.envPasswordKey})`,
        });
        continue;
      }

      const email = process.env[roleInfo.envEmailKey];
      const password = process.env[roleInfo.envPasswordKey];
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
      const loginPage = await ctx.newPage();

      try {
        await loginPage.goto(`${BASE_URL}/login`, { waitUntil: "networkidle", timeout: 25000 });
        await loginPage.fill('input[type="email"], input[name="email"]', email);
        await loginPage.fill('input[type="password"], input[name="password"]', password);
        await Promise.all([
          loginPage.waitForNavigation({ timeout: 20000 }).catch(() => null),
          loginPage.click('button[type="submit"]'),
        ]);
        await sleep(800);
        const cookies = await ctx.cookies();
        const sessionCookie = cookies.find((c) => c.name.includes("session-token"));
        if (!sessionCookie) {
          authErrors.push({
            role: roleInfo.role,
            error: "Login did not produce a NextAuth session-token cookie",
            finalUrl: loginPage.url(),
          });
        }
      } catch (err) {
        authErrors.push({
          role: roleInfo.role,
          error: maskSecrets(err instanceof Error ? err.message : String(err)),
        });
      }
      await loginPage.close();

      let passedCount = 0;
      let failedCount = 0;
      for (const r of rolePages) {
        const res = await auditPageOnce(ctx, roleInfo.role, r.path, "desktop", { width: 1440, height: 900 });
        res.stability = "CONSISTENT";
        if (res.passed) passedCount++;
        else failedCount++;
        allTestResults.push(res);
        progress.entries.push({ role: roleInfo.role, route: r.path, viewport: "desktop", status: res.passed ? "PASSED" : "FAILED", httpStatus: res.status });
        saveProgress();
        await sleep(NAV_DELAY_MS);
      }

      await ctx.close();
      coverageRows.push({
        role: roleInfo.role,
        totalPages: rolePages.length,
        tested: rolePages.length,
        passed: passedCount,
        failed: failedCount,
        notTested: 0,
        reason: null,
      });
    }
  } finally {
    await browser.close();
  }

  // Build aggregated JSON reports
  const consoleErrors = [];
  const networkErrors = [];
  const apiErrors = [];
  const perfRecords = [];
  const failedPages = [];

  for (const r of allTestResults) {
    for (const ce of r.consoleErrors) {
      consoleErrors.push({ role: r.role, url: r.url, viewport: r.viewport, ...ce });
    }
    for (const pe of r.pageErrors) {
      consoleErrors.push({ role: r.role, url: r.url, viewport: r.viewport, type: "pageerror", ...pe });
    }
    for (const csp of r.cspViolations) {
      consoleErrors.push({ role: r.role, url: r.url, viewport: r.viewport, type: "csp", ...csp });
    }
    for (const fr of r.failedRequests) {
      networkErrors.push({ role: r.role, url: r.url, viewport: r.viewport, ...fr });
    }
    for (const he of r.httpErrors) {
      networkErrors.push({ role: r.role, url: r.url, viewport: r.viewport, ...he });
      if (he.pathname.startsWith("/api/")) {
        apiErrors.push({ role: r.role, page: r.url, ...he });
      }
    }
    perfRecords.push({
      role: r.role,
      url: r.url,
      viewport: r.viewport,
      loadTimeMs: r.loadTimeMs,
      ttfbMs: r.domMetrics.ttfbMs,
      fcpMs: r.domMetrics.fcpMs,
      transferSizeBytes: r.domMetrics.transferSizeBytes,
      requestCount: r.domMetrics.requestCount,
      hasHorizontalOverflow: r.domMetrics.hasHorizontalOverflow,
    });
    if (!r.passed) {
      failedPages.push(r);
    }
  }

  const destructiveActions = scanDestructiveActions();

  fs.writeFileSync(path.join(AUDIT_DIR, "console-errors.json"), JSON.stringify(consoleErrors, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "network-errors.json"), JSON.stringify(networkErrors, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "api-errors.json"), JSON.stringify(apiErrors, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "authentication-errors.json"), JSON.stringify(authErrors, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "authorization-findings.json"), JSON.stringify(authzFindings, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "performance-report.json"), JSON.stringify(perfRecords, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "failed-pages.json"), JSON.stringify(failedPages, null, 2));
  fs.writeFileSync(path.join(AUDIT_DIR, "coverage-matrix.json"), JSON.stringify({
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    rows: coverageRows,
    missingCredentials,
    destructiveActionsNotExecuted: destructiveActions,
  }, null, 2));

  // Generate self-contained index.html
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>PORTAL_1527 Complete Audit Report</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 24px; background: #0f172a; color: #e2e8f0; }
  h1, h2 { margin-top: 24px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin: 16px 0; }
  .card { background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px; }
  .card .label { font-size: 12px; color: #94a3b8; text-transform: uppercase; }
  .card .val { font-size: 24px; font-weight: 700; margin-top: 4px; }
  table { width: 100%; border-collapse: collapse; margin: 12px 0 24px; background: #1e293b; border-radius: 8px; overflow: hidden; }
  th, td { padding: 10px 12px; border-bottom: 1px solid #334155; text-align: left; font-size: 13px; }
  th { background: #0f172a; color: #94a3b8; }
  input { padding: 8px 12px; border-radius: 8px; border: 1px solid #334155; background: #1e293b; color: #e2e8f0; width: 320px; max-width: 100%; }
  .badge { padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
  .CRITICAL { background: #7f1d1d; color: #fecaca; }
  .PASS, .INFO { background: #14532d; color: #bbf7d0; }
  .FAIL, .HIGH { background: #7c2d12; color: #fed7aa; }
</style>
</head>
<body>
  <h1>PORTAL_1527 — Complete Read-Only Audit Report</h1>
  <p>Base URL: <code>${BASE_URL}</code> | Generated: ${new Date().toISOString()}</p>
  <input id="filter" placeholder="Filter tables by route, role, or status..." oninput="filterTables(this.value)" />
  <div class="cards">
    <div class="card"><div class="label">Discovered Routes</div><div class="val">${routesData.totalDiscovered}</div></div>
    <div class="card"><div class="label">Tested Runs</div><div class="val">${allTestResults.length}</div></div>
    <div class="card"><div class="label">Console / CSP Errors</div><div class="val">${consoleErrors.length}</div></div>
    <div class="card"><div class="label">Network 4xx/5xx</div><div class="val">${networkErrors.length}</div></div>
    <div class="card"><div class="label">Failed Pages</div><div class="val">${failedPages.length}</div></div>
  </div>
  <h2>Coverage Matrix</h2>
  <table>
    <thead><tr><th>User Role</th><th>Total Pages</th><th>Tested</th><th>Passed</th><th>Failed</th><th>Not Tested</th><th>Reason</th></tr></thead>
    <tbody>
      ${coverageRows.map((r) => `<tr><td>${r.role}</td><td>${r.totalPages}</td><td>${r.tested}</td><td>${r.passed}</td><td>${r.failed}</td><td>${r.notTested}</td><td>${r.reason || "-"}</td></tr>`).join("")}
    </tbody>
  </table>
  <h2>Authorization Checks</h2>
  <table>
    <thead><tr><th>Role</th><th>Target</th><th>Type</th><th>Expected</th><th>Actual</th><th>Severity</th></tr></thead>
    <tbody>
      ${authzFindings.map((a) => `<tr><td>${a.role}</td><td><code>${a.target}</code></td><td>${a.type}</td><td>${a.expected}</td><td>${a.actualStatus}</td><td><span class="badge ${a.severity}">${a.severity}</span></td></tr>`).join("")}
    </tbody>
  </table>
  <h2>Page Audit Results</h2>
  <table>
    <thead><tr><th>Role</th><th>Route</th><th>Viewport</th><th>HTTP</th><th>Load (ms)</th><th>Overflow</th><th>Result</th></tr></thead>
    <tbody>
      ${allTestResults.map((r) => `<tr><td>${r.role}</td><td><code>${r.url}</code></td><td>${r.viewport}</td><td>${r.status}</td><td>${r.loadTimeMs}</td><td>${r.domMetrics.hasHorizontalOverflow}</td><td><span class="badge ${r.passed ? "PASS" : "FAIL"}">${r.passed ? "PASS" : "FAIL"}</span></td></tr>`).join("")}
    </tbody>
  </table>
  <h2>Missing Test Credentials</h2>
  <pre>${JSON.stringify(missingCredentials, null, 2)}</pre>
  <h2>Destructive Actions Not Executed (${destructiveActions.length} detected)</h2>
  <pre>${JSON.stringify(destructiveActions.slice(0, 30), null, 2)}</pre>
  <script>
    function filterTables(q) {
      const term = q.toLowerCase();
      document.querySelectorAll('tbody tr').forEach(tr => {
        tr.style.display = tr.innerText.toLowerCase().includes(term) ? '' : 'none';
      });
    }
  </script>
</body>
</html>`;

  fs.writeFileSync(path.join(AUDIT_DIR, "index.html"), html);
  console.log("Audit complete. Tested:", allTestResults.length, "Failed pages:", failedPages.length);
}

main().catch((err) => {
  console.error("Audit runner fatal error:", err);
  process.exit(1);
});
