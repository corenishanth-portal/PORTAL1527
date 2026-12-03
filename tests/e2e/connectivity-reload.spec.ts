import { createRequire } from "node:module";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const { chromium } = require("playwright");

const PORT = 3096;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const prisma = new PrismaClient({
  datasources: { db: { url: process.env.DATABASE_URL || process.env.DIRECT_URL } },
});

async function waitForServer(url: string, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health/live`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Next.js server did not start within timeout");
}

let serverProc: ChildProcess | null = null;
let testUserId: string | null = null;

async function main() {
  const beforeCount = await prisma.user.count({ where: { name: { startsWith: "QA_TEST_" } } });
  const ts = Date.now();
  const email = `qa_test_conn_${ts}@example.invalid`;
  const passwordHash = await bcrypt.hash("QaTest@12345", 10);

  const user = await prisma.user.create({
    data: {
      email,
      name: "QA_TEST_Connectivity",
      role: "ADMIN",
      password: passwordHash,
      status: "ACTIVE",
      notificationsEnabled: true,
    },
    select: { id: true },
  });
  testUserId = user.id;

  try {
    serverProc = spawn("npx", ["next", "start", "-p", String(PORT)], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
      env: { ...process.env, QA_DISABLE_RATE_LIMIT: "1" },
    });

    await waitForServer(BASE_URL, 30000);

    const browser = await chromium.launch({
      channel: "msedge",
      headless: true,
      args: ["--disable-dev-shm-usage", "--disable-gpu"],
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    // 1. Login via NextAuth credentials
    await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
    const csrfRes = await page.request.get(`${BASE_URL}/api/auth/csrf`);
    const { csrfToken } = await csrfRes.json();
    const loginRes = await page.request.post(`${BASE_URL}/api/auth/callback/credentials`, {
      form: {
        email,
        password: "QaTest@12345",
        csrfToken,
        json: "true",
        callbackUrl: `${BASE_URL}/dashboard/admin`,
      },
    });
    if (loginRes.status() >= 400) {
      throw new Error(`Login failed with status ${loginRes.status()}`);
    }

    // 2. Navigate to authenticated dashboard & mark JS execution context
    let docLoadCount = 0;
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) {
        docLoadCount++;
      }
    });

    await page.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector("h1", { timeout: 15000 });
    const initialLoadCount = docLoadCount;

    // Set a non-persisted window marker that ONLY disappears on a true full-browser page reload
    await page.evaluate(() => {
      (window as unknown as { __qaNavMarker?: string }).__qaNavMarker = "before_offline";
    });

    // 3. Track /api/health/live calls
    let healthChecks = 0;
    page.on("response", (res) => {
      if (res.url().includes("/api/health/live") && res.status() === 200) {
        healthChecks++;
      }
    });

    // 4. Simulate offline disconnect
    await context.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await page.waitForSelector('[data-testid="connectivity-banner"]', { timeout: 5000 });
    const offlineText = await page.textContent('[data-testid="connectivity-banner"]');
    if (!offlineText?.includes("You are offline")) {
      throw new Error(`Expected "You are offline" banner, got: ${offlineText}`);
    }

    // 5. Simulate online reconnect & verify automatic FULL PAGE RELOAD
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await page.waitForFunction(
      () => !(window as unknown as { __qaNavMarker?: string }).__qaNavMarker,
      undefined,
      { timeout: 10000 }
    );
    await page.waitForSelector("h1", { timeout: 15000 });

    // Wait 2.5s to ensure no duplicate / infinite reload loop occurs
    await page.waitForTimeout(2500);

    const finalUrl = page.url();
    const heading = await page.textContent("h1");
    if (!finalUrl.includes("/dashboard/admin") || !heading?.includes("Admin Dashboard")) {
      throw new Error(`Unexpected post-reload state: url=${finalUrl}, heading=${heading}`);
    }
    if (docLoadCount <= initialLoadCount) {
      throw new Error(`Full page reload did not increment frame navigation count (${initialLoadCount} -> ${docLoadCount})`);
    }
    if (docLoadCount - initialLoadCount > 2) {
      throw new Error(`Unexpected multiple reloads detected: ${docLoadCount - initialLoadCount}`);
    }
    if (healthChecks < 1) {
      throw new Error("Expected at least 1 /api/health/live verification check before reload");
    }

    console.log(
      `PASS: E2E full reload verified! initialLoads=${initialLoadCount}, finalLoads=${docLoadCount}, healthChecks=${healthChecks}, url=${finalUrl}`
    );

    // 6. Verify static /offline.html page auto-redirects back to portal when online
    await page.goto(`${BASE_URL}/offline.html`, { waitUntil: "domcontentloaded" });
    await page.waitForURL("**/dashboard/**", { timeout: 10000 });
    await page.waitForSelector("h1", { timeout: 10000 });
    console.log("PASS: offline.html auto-reconnect redirected back to portal:", page.url());

    await browser.close();
  } finally {
    if (serverProc) {
      try {
        spawn("taskkill", ["/pid", String(serverProc.pid), "/f", "/t"], { shell: true });
      } catch {}
    }
    if (testUserId) {
      await prisma.userSession.deleteMany({ where: { userId: testUserId } }).catch(() => {});
      await prisma.user.delete({ where: { id: testUserId } }).catch(() => {});
    }
    const afterCount = await prisma.user.count({ where: { name: { startsWith: "QA_TEST_" } } });
    console.log(`QA_TEST_ cleanup check: before=${beforeCount}, after=${afterCount}`);
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("E2E connectivity test failed:", err);
  process.exit(1);
});
