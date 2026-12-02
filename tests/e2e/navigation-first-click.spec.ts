import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const { chromium } = require("playwright");

const PORT = 3096;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const prisma = new PrismaClient({
  datasources: { db: { url: process.env.DATABASE_URL || process.env.DIRECT_URL } },
});

async function waitForServer(url: string, timeoutMs = 30000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health/live`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Server did not become ready at ${url} within ${timeoutMs}ms`);
}

async function verifyDestinationReady(
  page: import("playwright").Page,
  expectedText?: string
): Promise<void> {
  await page.waitForFunction(
    (needle) => {
      const main = document.querySelector("main");
      if (!main) return false;
      const text = (main.innerText || "").trim();
      if (text.length < 15) return false;
      if (/loading\.\.\./i.test(text) && text.length < 60) return false;
      const skeletons = main.querySelectorAll(
        '[class*="skeleton"], [class*="Skeleton"], [aria-busy="true"]'
      );
      if (skeletons.length > 0) return false;
      if (needle && !text.toLowerCase().includes(needle.toLowerCase())) return false;
      return true;
    },
    expectedText || null,
    { timeout: 15000 }
  );
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="Page loading"]'),
    { timeout: 10000 }
  );
  const mainText = await page.locator("main").first().innerText();
  assert.ok(
    !/Something went wrong|Application error|Minified React error/i.test(mainText),
    `Unexpected error boundary on ${page.url()}`
  );
}

async function dismissWelcomeDialog(page: import("playwright").Page): Promise<void> {
  const dialogBtn = page.locator('[role="dialog"] button').first();
  if (await dialogBtn.isVisible().catch(() => false)) {
    await dialogBtn.click().catch(() => {});
    await page.waitForTimeout(250);
  }
  const asideBtn = page.locator('aside[aria-label="Notification prompt"] button').last();
  if (await asideBtn.isVisible().catch(() => false)) {
    await asideBtn.click().catch(() => {});
    await page.waitForTimeout(250);
  }
}

async function loginAs(
  page: import("playwright").Page,
  email: string,
  password: string,
  callbackPath: string
): Promise<void> {
  await page.goto(`${BASE_URL}/login`, { waitUntil: "domcontentloaded" });
  const csrfRes = await page.request.get(`${BASE_URL}/api/auth/csrf`);
  const csrfJson = (await csrfRes.json()) as { csrfToken: string };
  await page.request.post(`${BASE_URL}/api/auth/callback/credentials`, {
    form: {
      email,
      password,
      csrfToken: csrfJson.csrfToken,
      json: "true",
      callbackUrl: `${BASE_URL}${callbackPath}`,
    },
  });
}

async function main() {
  const ts = Date.now();
  const adminEmail = `qa_test_nav_admin_${ts}@example.invalid`;
  const teacherEmail = `qa_test_nav_teacher_${ts}@example.invalid`;
  const password = "QaTest@12345";
  const hash = await bcrypt.hash(password, 10);

  const beforeCount = await prisma.user.count({
    where: { email: { startsWith: "qa_test_nav_" } },
  });
  console.log(`QA_TEST_ beforeCount=${beforeCount}`);

  const adminUser = await prisma.user.create({
    data: {
      email: adminEmail,
      name: "QA_TEST_Nav_Admin",
      role: "ADMIN",
      password: hash,
      status: "ACTIVE",
      notificationsEnabled: true,
    },
    select: { id: true },
  });

  const teacherUser = await prisma.user.create({
    data: {
      email: teacherEmail,
      name: "QA_TEST_Nav_Teacher",
      role: "TEACHER",
      password: hash,
      status: "ACTIVE",
      notificationsEnabled: true,
    },
    select: { id: true },
  });

  let serverProc: ChildProcess | null = null;
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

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

    // 1. Unauthenticated protected route redirect check
    {
      const unauthCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const unauthPage = await unauthCtx.newPage();
      await unauthPage.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "domcontentloaded" });
      await unauthPage.waitForURL("**/login**", { timeout: 15000 });
      assert.ok(unauthPage.url().includes("/login"), "Protected route must redirect to /login");
      console.log("PASS: Protected route redirects unauthenticated user to /login");
      await unauthCtx.close();
    }

    // 2. Desktop ADMIN: sidebar links, dashboard cards (main-roles), rapid clicks, back/forward, direct URL
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          const text = msg.text();
          if (
            !text.includes("status of 401 (Unauthorized)") &&
            !text.includes("status of 403 (Forbidden)")
          ) {
            consoleErrors.push(text);
          }
        }
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await loginAs(page, adminEmail, password, "/dashboard/admin");
      await page.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector('a[href="/dashboard/admin/main-roles"]', { timeout: 15000 });
      await page.waitForTimeout(1000);
      await dismissWelcomeDialog(page);

      // Single-click sidebar link -> Main Roles
      await page.click('a[href="/dashboard/admin/main-roles"]');
      await page.waitForURL("**/dashboard/admin/main-roles", { timeout: 15000 });
      await verifyDestinationReady(page, "Main Roles");
      console.log("PASS: Desktop sidebar first-click -> /dashboard/admin/main-roles (content ready)");

      // Single-click dashboard card on main-roles -> Students
      const studentCard = page.locator('a[href="/dashboard/admin/students"]').first();
      await studentCard.waitFor({ state: "visible", timeout: 10000 });
      await studentCard.click();
      await page.waitForURL("**/dashboard/admin/students", { timeout: 15000 });
      await verifyDestinationReady(page, "Student");
      console.log("PASS: Dashboard card first-click -> /dashboard/admin/students (content ready)");

      // Rapid clicks across sidebar links
      await page.click('a[href="/dashboard/admin/notifications"]');
      await page.waitForURL("**/dashboard/admin/notifications", { timeout: 15000 });
      await verifyDestinationReady(page, "Notifications");
      await page.click('a[href="/dashboard/admin/settings"]');
      await page.waitForURL("**/dashboard/admin/settings", { timeout: 15000 });
      await verifyDestinationReady(page, "Settings");
      console.log("PASS: Rapid first-click sidebar navigation succeeded (content ready)");

      // Browser Back & Forward
      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.waitForURL("**/dashboard/admin/notifications", { timeout: 15000 });
      await verifyDestinationReady(page, "Notifications");
      await page.goForward({ waitUntil: "domcontentloaded" });
      await page.waitForURL("**/dashboard/admin/settings", { timeout: 15000 });
      await verifyDestinationReady(page, "Settings");
      console.log("PASS: Browser Back/Forward navigation succeeded (content ready)");

      // Direct URL access
      await page.goto(`${BASE_URL}/dashboard/admin/classes`, { waitUntil: "domcontentloaded" });
      await verifyDestinationReady(page, "Class");
      console.log("PASS: Direct URL navigation -> /dashboard/admin/classes (content ready)");

      // Slow 3G cold route navigation
      const cdp = await ctx.newCDPSession(page);
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false,
        downloadThroughput: (350 * 1024) / 8,
        uploadThroughput: (350 * 1024) / 8,
        latency: 350,
      });
      await page.click('a[href="/dashboard/admin/create-roles"]');
      await page.waitForURL("**/dashboard/admin/create-roles", { timeout: 15000 });
      await verifyDestinationReady(page, "Create New Roles");
      console.log("PASS: Slow 3G first-click navigation -> /dashboard/admin/create-roles (content ready)");

      // Verify no stuck progress bar
      const stuckBar = await page.locator('[aria-label="Page loading"]').count();
      assert.equal(stuckBar, 0, "NavigationProgressBar should not remain stuck");

      await ctx.close();
    }

    // 3. Mobile TEACHER (375x812): TeacherBottomNav + More sheet single-click navigation
    {
      const mobileCtx = await browser.newContext({ viewport: { width: 375, height: 812 } });
      const page = await mobileCtx.newPage();
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          const text = msg.text();
          if (
            !text.includes("status of 401 (Unauthorized)") &&
            !text.includes("status of 403 (Forbidden)")
          ) {
            consoleErrors.push(text);
          }
        }
      });
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await loginAs(page, teacherEmail, password, "/dashboard/teacher");
      await page.goto(`${BASE_URL}/dashboard/teacher`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector('a[href="/dashboard/teacher/classes"]', { timeout: 15000 });
      await page.waitForTimeout(1600);
      await dismissWelcomeDialog(page);

      // Single-click bottom nav item
      await page.locator('a[href="/dashboard/teacher/classes"]').last().click();
      await page.waitForURL("**/dashboard/teacher/classes", { timeout: 15000 });
      console.log("PASS: Mobile TeacherBottomNav first-click -> /dashboard/teacher/classes");

      // Open More sheet and single-click an item inside it
      const moreBtn = page.locator('button:has-text("More")').last();
      await moreBtn.click();
      const timetableLink = page.locator('a[href="/dashboard/teacher/timetable"]').last();
      await timetableLink.waitFor({ state: "visible", timeout: 10000 });
      await timetableLink.click();
      await page.waitForURL("**/dashboard/teacher/timetable", { timeout: 15000 });
      console.log("PASS: Mobile TeacherBottomNav More sheet first-click -> /dashboard/teacher/timetable");

      await mobileCtx.close();
    }

    await browser.close();

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join("; ")}`);
    assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join("; ")}`);
    console.log("PASS: Zero console/page errors across all navigation flows");
  } finally {
    if (serverProc && serverProc.pid) {
      try {
        spawn("taskkill", ["/pid", String(serverProc.pid), "/f", "/t"], { shell: true });
      } catch {}
    }
    await prisma.userSession
      .deleteMany({ where: { userId: { in: [adminUser.id, teacherUser.id] } } })
      .catch(() => {});
    await prisma.user
      .deleteMany({ where: { id: { in: [adminUser.id, teacherUser.id] } } })
      .catch(() => {});
    const afterCount = await prisma.user.count({
      where: { email: { startsWith: "qa_test_nav_" } },
    });
    console.log(`QA_TEST_ afterCount=${afterCount}`);
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("E2E navigation test failed:", err);
  process.exit(1);
});
