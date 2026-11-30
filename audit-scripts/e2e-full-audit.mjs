import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "portal-complete-audit");
const SCREENSHOTS_DIR = path.join(OUT_DIR, "screenshots");
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });

const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForServer(url, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/ping`);
      if (res.ok) return true;
    } catch {}
    await sleep(500);
  }
  throw new Error(`Server at ${url} did not become ready within ${timeoutMs}ms`);
}

async function runAudit() {
  console.log("Starting Next.js production server on port", PORT);
  const server = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
    env: { ...process.env, NODE_ENV: "production" },
  });

  let serverLogs = "";
  server.stdout.on("data", (d) => (serverLogs += d.toString()));
  server.stderr.on("data", (d) => (serverLogs += d.toString()));

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    publicPages: [],
    responsiveChecks: [],
    protectedRedirects: [],
    apiChecks: [],
    formTests: [],
    seoAndPwa: [],
    accessibilityIssues: [],
    performanceMetrics: [],
    errors: [],
  };

  let browser;
  try {
    await waitForServer(BASE_URL);
    console.log("Server ready. Launching Chromium...");

    browser = await chromium.launch({ headless: true });

    const publicRoutes = ["/", "/login", "/login/admin", "/login/teacher", "/login/parent", "/non-existent-404-page"];
    const viewports = [
      { name: "mobile-320", width: 320, height: 568 },
      { name: "mobile-375", width: 375, height: 812 },
      { name: "tablet-768", width: 768, height: 1024 },
      { name: "desktop-1280", width: 1280, height: 800 },
      { name: "desktop-1920", width: 1920, height: 1080 },
    ];

    // 1. Public routes across all viewports + Console/Network/Perf/A11y/SEO
    for (const vp of viewports) {
      console.log(`Testing viewport ${vp.name}...`);
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      for (const route of publicRoutes) {
        const page = await context.newPage();
        const consoleErrors = [];
        const pageErrors = [];
        const failedRequests = [];
        const httpErrors = [];

        page.on("console", (msg) => {
          if (msg.type() === "error") consoleErrors.push(msg.text());
        });
        page.on("pageerror", (err) => pageErrors.push(err.message));
        page.on("requestfailed", (req) => {
          failedRequests.push({ url: req.url(), error: req.failure()?.errorText || "failed" });
        });
        page.on("response", (res) => {
          if (res.status() >= 400 && !route.includes("non-existent-404")) {
            httpErrors.push({ url: res.url(), status: res.status() });
          }
        });

        const t0 = Date.now();
        const resp = await page.goto(`${BASE_URL}${route}`, { waitUntil: "load", timeout: 15000 }).catch((e) => ({ status: () => 0, error: e.message }));
        await sleep(800);
        const loadMs = Date.now() - t0;
        const status = typeof resp?.status === "function" ? resp.status() : 0;

        const audit = await page.evaluate(() => {
          const docEl = document.documentElement;
          const overflowX = docEl.scrollWidth > window.innerWidth + 1;
          const brokenImages = Array.from(document.querySelectorAll("img"))
            .filter((img) => !img.complete || img.naturalWidth === 0)
            .map((img) => img.getAttribute("src"));
          const missingAlt = Array.from(document.querySelectorAll("img"))
            .filter((img) => !img.hasAttribute("alt"))
            .map((img) => img.getAttribute("src"));
          const unlabeledInputs = Array.from(document.querySelectorAll("input, select, textarea"))
            .filter((el) => {
              const type = el.getAttribute("type");
              if (type === "hidden") return false;
              const id = el.getAttribute("id");
              const hasLabel = id && document.querySelector(`label[for="${id}"]`);
              const hasAria = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("placeholder");
              return !hasLabel && !hasAria;
            }).length;
          const emptyButtons = Array.from(document.querySelectorAll("button, a"))
            .filter((el) => !el.textContent?.trim() && !el.getAttribute("aria-label") && !el.getAttribute("title") && !el.querySelector("svg[aria-label]"))
            .length;
          const title = document.title;
          const h1Count = document.querySelectorAll("h1").length;
          const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute("content") || "";

          const nav = performance.getEntriesByType("navigation")[0];
          const paints = performance.getEntriesByType("paint");
          const fcp = paints.find((p) => p.name === "first-contentful-paint")?.startTime || null;
          return {
            overflowX,
            scrollWidth: docEl.scrollWidth,
            innerWidth: window.innerWidth,
            brokenImages,
            missingAlt,
            unlabeledInputs,
            emptyButtons,
            title,
            h1Count,
            metaDesc: metaDesc.slice(0, 120),
            ttfb: nav ? Math.round(nav.responseStart) : null,
            fcp: fcp ? Math.round(fcp) : null,
          };
        });

        const entry = {
          route,
          viewport: vp.name,
          status,
          loadMs,
          consoleErrors,
          pageErrors,
          failedRequests,
          httpErrors,
          ...audit,
        };
        report.responsiveChecks.push(entry);

        if (audit.overflowX || consoleErrors.length > 0 || pageErrors.length > 0 || audit.brokenImages.length > 0) {
          const slug = `${route.replace(/[^a-z0-9]/gi, "_")}_${vp.name}`;
          await page.screenshot({ path: path.join(SCREENSHOTS_DIR, `${slug}.png`), fullPage: true }).catch(() => {});
        }
        await page.close();
      }
      await context.close();
    }

    // 2. Protected route redirect checks (unauthenticated)
    const protectedRoutes = [
      "/dashboard",
      "/dashboard/admin",
      "/dashboard/admin/students",
      "/dashboard/admin/teachers",
      "/dashboard/admin/classes",
      "/dashboard/admin/exams",
      "/dashboard/teacher",
      "/dashboard/teacher/attendance",
      "/dashboard/parent",
      "/dashboard/parent/attendance",
      "/staff/my-bus",
      "/admin/buses",
      "/settings",
    ];
    const redirContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    for (const route of protectedRoutes) {
      const page = await redirContext.newPage();
      const consoleErrors = [];
      page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
      await page.goto(`${BASE_URL}${route}`, { waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {});
      const finalUrl = page.url();
      const redirectedToLogin = finalUrl.includes("/login");
      report.protectedRedirects.push({ route, finalUrl, redirectedToLogin, consoleErrors });
      await page.close();
    }
    await redirContext.close();

    // 3. Interactive Form Validation Tests on /login/admin, /login/teacher, /login/parent
    console.log("Testing login forms...");
    const formContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    for (const loginPath of ["/login/admin", "/login/teacher", "/login/parent"]) {
      const page = await formContext.newPage();
      await page.goto(`${BASE_URL}${loginPath}`, { waitUntil: "load", timeout: 15000 });
      await sleep(500);
      const emailInput = page.locator('input[type="email"], input[name="email"], input[placeholder*="email" i], #email').first();
      const passInput = page.locator('#password, input[type="password"]').first();
      const submitBtn = page.locator('button[type="submit"]').first();
      const hasForm = (await emailInput.count()) > 0 && (await passInput.count()) > 0 && (await submitBtn.count()) > 0;

      let emptySubmitBlocked = false;
      let invalidCredsHandled = false;
      let passwordToggleWorks = false;

      if (hasForm) {
        // Test empty submit
        await submitBtn.click({ timeout: 3000 }).catch(() => {});
        await sleep(300);
        emptySubmitBlocked = page.url().includes(loginPath);

        // Test password toggle if present (before submit disables form)
        const toggleBtn = page.locator('button[aria-label*="password" i], button[title*="password" i]').first();
        if ((await toggleBtn.count()) > 0) {
          const beforeType = await passInput.getAttribute("type");
          await toggleBtn.click({ timeout: 3000 }).catch(() => {});
          const afterType = await passInput.getAttribute("type");
          passwordToggleWorks = beforeType === "password" && afterType === "text";
        }

        // Test invalid credentials
        await emailInput.fill("nonexistent.audit.test@example.com", { timeout: 3000 }).catch(() => {});
        await passInput.fill("WrongPassword123!", { timeout: 3000 }).catch(() => {});
        await submitBtn.click({ timeout: 3000 }).catch(() => {});
        await sleep(1000);
        invalidCredsHandled = page.url().includes(loginPath);
      }
      report.formTests.push({ loginPath, hasForm, emptySubmitBlocked, invalidCredsHandled, passwordToggleWorks });
      await page.close();
    }
    await formContext.close();

    // 4. API & Security Header Checks
    console.log("Testing API & Security headers...");
    const apiEndpoints = [
      { path: "/api/ping", method: "GET", expectAuth: false },
      { path: "/api/health/live", method: "GET", expectAuth: false },
      { path: "/api/users", method: "GET", expectAuth: true },
      { path: "/api/buses", method: "GET", expectAuth: true },
      { path: "/api/stats/summary", method: "GET", expectAuth: true },
      { path: "/api/admin/diagnostics", method: "GET", expectAuth: true },
      { path: "/api/notifications", method: "GET", expectAuth: true },
      { path: "/api/messages", method: "POST", expectAuth: true },
      { path: "/api/cron/birthdays", method: "GET", expectAuth: true },
      { path: "/api/cron/cleanup", method: "GET", expectAuth: true },
    ];

    for (const ep of apiEndpoints) {
      const t0 = Date.now();
      const res = await fetch(`${BASE_URL}${ep.path}`, { method: ep.method });
      const ms = Date.now() - t0;
      const headers = {
        xFrameOptions: res.headers.get("x-frame-options"),
        xContentTypeOptions: res.headers.get("x-content-type-options"),
        csp: Boolean(res.headers.get("content-security-policy")),
        hsts: Boolean(res.headers.get("strict-transport-security")),
      };
      const passed = ep.expectAuth ? (res.status === 401 || res.status === 403) : res.status === 200;
      report.apiChecks.push({ ...ep, status: res.status, ms, passed, headers });
    }

    // Check CORS forbidden origin
    const corsRes = await fetch(`${BASE_URL}/api/ping`, {
      method: "GET",
      headers: { Origin: "https://evil-attacker.example.com" },
    });
    report.apiChecks.push({
      path: "/api/ping (CORS evil origin)",
      method: "GET",
      expectAuth: false,
      status: corsRes.status,
      passed: corsRes.status === 403,
    });

    // 5. SEO & PWA endpoints
    for (const pwaPath of ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest"]) {
      const res = await fetch(`${BASE_URL}${pwaPath}`);
      report.seoAndPwa.push({ path: pwaPath, status: res.status, ok: res.ok });
    }

    fs.writeFileSync(path.join(OUT_DIR, "e2e-full-audit.json"), JSON.stringify(report, null, 2));
    console.log("E2E Audit complete! Summary:");
    console.log("Responsive checks:", report.responsiveChecks.length);
    console.log("Overflows:", report.responsiveChecks.filter((r) => r.overflowX).map((r) => `${r.route}@${r.viewport}`));
    console.log("Console errors:", report.responsiveChecks.filter((r) => r.consoleErrors.length > 0).map((r) => ({ route: r.route, vp: r.viewport, errs: r.consoleErrors })));
    console.log("Page errors:", report.responsiveChecks.filter((r) => r.pageErrors.length > 0));
    console.log("Broken images:", report.responsiveChecks.filter((r) => r.brokenImages.length > 0));
    console.log("Protected redirects passed:", report.protectedRedirects.filter((r) => r.redirectedToLogin).length, "/", report.protectedRedirects.length);
    console.log("API checks passed:", report.apiChecks.filter((a) => a.passed).length, "/", report.apiChecks.length);
    console.log("Form tests:", report.formTests);
    console.log("SEO & PWA:", report.seoAndPwa);
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill("SIGTERM");
    // Ensure process tree is killed on Windows
    spawn("taskkill", ["/pid", String(server.pid), "/f", "/t"], { shell: true, stdio: "ignore" });
  }
  process.exit(0);
}

runAudit().catch((err) => {
  console.error("Audit failed:", err);
  process.exit(1);
});
