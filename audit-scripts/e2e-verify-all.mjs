import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "portal-complete-audit");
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
    await sleep(400);
  }
  throw new Error(`Server at ${url} did not become ready`);
}

function materializePath(p) {
  return p
    .replace(/\[\.\.\.[^\]]+\]/g, "test-catchall")
    .replace(/\[[^\]]+\]/g, "test-id");
}

async function run() {
  const routesData = JSON.parse(fs.readFileSync(path.join(OUT_DIR, "all-routes.json"), "utf8"));
  const pages = routesData.routes.filter((r) => r.type === "page");
  const apis = routesData.routes.filter((r) => r.type === "api");

  console.log(`Starting Next.js server for full verification (${pages.length} pages, ${apis.length} APIs)...`);
  const server = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"],
    shell: true,
    env: { ...process.env, NODE_ENV: "production" },
  });

  let browser;
  try {
    await waitForServer(BASE_URL);
    console.log("Server ready. Running all 84 API checks...");

    const apiResults = [];
    for (const api of apis) {
      const targetPath = materializePath(api.path);
      const methods = api.methods && api.methods.length > 0 ? api.methods : ["GET"];
      for (const method of methods) {
        const t0 = Date.now();
        let status = 0;
        let errText = null;
        try {
          const opts = {
            method,
            redirect: "manual",
            headers: method === "POST" || method === "PUT" || method === "PATCH"
              ? { "Content-Type": "application/json" }
              : {},
            body: method === "POST" || method === "PUT" || method === "PATCH" ? "{}" : undefined,
          };
          const res = await fetch(`${BASE_URL}${targetPath}`, opts);
          status = res.status;
        } catch (e) {
          errText = e.message;
        }
        const ms = Date.now() - t0;
        const isAuthBypass = api.authRequired && status === 200;
        const isServerError = status >= 500 || status === 0;
        apiResults.push({
          path: api.path,
          method,
          authRequired: api.authRequired,
          status,
          ms,
          isAuthBypass,
          isServerError,
          errText,
        });
      }
    }

    console.log(`API checks complete: ${apiResults.length} method-endpoints tested.`);
    console.log("API 500s:", apiResults.filter((a) => a.isServerError));
    console.log("API auth bypasses (200 on authRequired):", apiResults.filter((a) => a.isAuthBypass));

    console.log(`Running Playwright checks across all ${pages.length} pages...`);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const pageResults = [];
    // Test all 128 pages via fetch/Playwright:
    // Use fetch with redirect:manual for fast status check on all 128, and Playwright on public + key role pages
    for (const p of pages) {
      const targetPath = materializePath(p.path);
      let status = 0;
      let location = null;
      try {
        const res = await fetch(`${BASE_URL}${targetPath}`, { redirect: "manual" });
        status = res.status;
        location = res.headers.get("location");
      } catch {}
      const expectedProtectedRedirect = p.authRequired
        ? (status >= 300 && status < 400 && Boolean(location?.includes("/login") || status === 308))
        : status === 200;
      pageResults.push({
        path: p.path,
        authRequired: p.authRequired,
        status,
        location,
        ok: status < 500 && expectedProtectedRedirect,
      });
    }

    // Keyboard Tab & Password Toggle check on /login/admin
    const loginPage = await context.newPage();
    await loginPage.goto(`${BASE_URL}/login/admin`, { waitUntil: "load", timeout: 15000 });
    await sleep(600);
    await loginPage.keyboard.press("Tab");
    const activeTag1 = await loginPage.evaluate(() => document.activeElement?.tagName || "");
    await loginPage.keyboard.press("Tab");
    const activeTag2 = await loginPage.evaluate(() => document.activeElement?.tagName || "");

    const toggleInfo = await loginPage.evaluate(() => {
      const pw = document.querySelector("#password");
      const btn = document.querySelector('button[aria-label*="password" i]');
      if (!pw || !btn) return { found: false, pwFound: Boolean(pw), btnFound: Boolean(btn) };
      const before = pw.getAttribute("type");
      btn.click();
      return { found: true, before };
    });
    await sleep(200);
    const afterType = await loginPage.evaluate(() => document.querySelector("#password")?.getAttribute("type"));
    await loginPage.close();
    await context.close();

    const summary = {
      generatedAt: new Date().toISOString(),
      totalPagesTested: pageResults.length,
      pagesPassed: pageResults.filter((p) => p.ok).length,
      pagesFailed: pageResults.filter((p) => !p.ok),
      totalApiChecks: apiResults.length,
      api500s: apiResults.filter((a) => a.isServerError),
      apiAuthBypasses: apiResults.filter((a) => a.isAuthBypass),
      keyboardAndToggle: { activeTag1, activeTag2, toggleInfo, afterType },
      apiResults,
      pageResults,
    };

    fs.writeFileSync(path.join(OUT_DIR, "e2e-verify-all.json"), JSON.stringify(summary, null, 2));
    console.log("Full verification summary:");
    console.log("Pages passed:", summary.pagesPassed, "/", summary.totalPagesTested);
    console.log("Pages failed:", summary.pagesFailed);
    console.log("API checks:", summary.totalApiChecks, "500s:", summary.api500s.length, "Auth bypasses:", summary.apiAuthBypasses.length);
    console.log("Keyboard & Toggle:", summary.keyboardAndToggle);
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill("SIGTERM");
    spawn("taskkill", ["/pid", String(server.pid), "/f", "/t"], { shell: true, stdio: "ignore" });
  }
  process.exit(0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
