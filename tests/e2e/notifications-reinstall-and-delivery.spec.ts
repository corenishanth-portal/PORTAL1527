import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(process.cwd(), "package.json"));
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const { chromium } = require("playwright");

const PORT = 3094;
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
  throw new Error(`Server timeout at ${url}`);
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
  const adminEmail = `qa_test_notif_admin_${ts}@example.invalid`;
  const teacherEmail = `qa_test_notif_teacher_${ts}@example.invalid`;
  const password = "QaTest@12345";
  const hash = await bcrypt.hash(password, 10);

  const beforeUsers = await prisma.user.count({
    where: { email: { startsWith: "qa_test_notif_" } },
  });
  console.log(`QA_TEST_ beforeUsers=${beforeUsers}`);

  const adminUser = await prisma.user.create({
    data: {
      email: adminEmail,
      name: "QA_TEST_Notif_Admin",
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
      name: "QA_TEST_Notif_Teacher",
      role: "TEACHER",
      password: hash,
      status: "ACTIVE",
      notificationsEnabled: true,
    },
    select: { id: true },
  });

  let serverProc: ChildProcess | null = null;
  const createdNotifIds: string[] = [];

  try {
    serverProc = spawn("npx", ["next", "start", "-p", String(PORT)], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
      env: { ...process.env, QA_DISABLE_RATE_LIMIT: "1", NEXTAUTH_URL: BASE_URL },
    });
    await waitForServer(BASE_URL, 30000);

    const browser = await chromium.launch({
      channel: "msedge",
      headless: true,
      args: ["--disable-dev-shm-usage", "--disable-gpu"],
    });

    // A. Permission Onboarding + Reinstall Simulation
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        // Simulate standalone installed PWA + stale dismiss values from a prior install
        Object.defineProperty(window, "matchMedia", {
          writable: true,
          value: (query: string) => ({
            matches: query.includes("display-mode: standalone"),
            media: query,
            onchange: null,
            addListener: () => {},
            removeListener: () => {},
            addEventListener: () => {},
            removeEventListener: () => {},
            dispatchEvent: () => false,
          }),
        });
        localStorage.setItem("srt_notif_dismiss_count", "3");
        localStorage.setItem("srt_notif_dismiss_until", String(Date.now() + 86400_000));
        Object.defineProperty(Notification, "permission", {
          configurable: true,
          get: () => "default",
        });
      });

      await loginAs(page, adminEmail, password, "/dashboard/admin");
      await page.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "domcontentloaded" });

      const titleLoc = page.locator("#welcome-notif-title");
      await titleLoc.waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await titleLoc.innerText(), "Enable Notifications");
      assert.ok(await page.locator('button:has-text("Enable Notifications")').isVisible());
      assert.ok(await page.locator('button:has-text("Not Now")').isVisible());
      console.log("PASS: Reinstall simulation displays 'Enable Notifications' + 'Not Now' popup");

      // Dismiss with Not Now -> should close and not re-open on navigation in same session
      await page.locator('button:has-text("Not Now")').click();
      await titleLoc.waitFor({ state: "hidden", timeout: 5000 });
      await page.goto(`${BASE_URL}/dashboard/admin/main-roles`, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(1400);
      assert.equal(await titleLoc.isVisible().catch(() => false), false);
      console.log("PASS: Dismissing with 'Not Now' hides prompt for current session");

      await ctx.close();
    }

    // B. Denied permission shows clear instructions (real browser denial flow)
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await loginAs(page, adminEmail, password, "/dashboard/admin");
      await page.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "domcontentloaded" });
      const dialog = page.locator('[aria-labelledby="welcome-notif-title"]');
      await dialog.waitFor({ state: "visible", timeout: 10000 });
      await page.locator('button:has-text("Enable Notifications")').click();
      await page.locator("text=Notifications are blocked").first().waitFor({ state: "visible", timeout: 8000 });
      console.log("PASS: Denied permission displays browser unblock instructions");
      await ctx.close();
    }

    // C. Two-User Real-Time Foreground Dashboard Popup + Unread Sync + Deduplication
    {
      const teacherCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const teacherPage = await teacherCtx.newPage();
      await teacherPage.addInitScript(() => {
        // Skip permission prompt so only NewNotificationsPopup is evaluated
        sessionStorage.setItem("srt_notif_session_dismissed", "true");
        sessionStorage.setItem("srt_notif_banner_dismissed", "true");
      });

      await loginAs(teacherPage, teacherEmail, password, "/dashboard/teacher");
      await teacherPage.goto(`${BASE_URL}/dashboard/teacher`, { waitUntil: "domcontentloaded" });
      await teacherPage.waitForTimeout(1600);

      // Dismiss initial empty session popup if open
      const initialGotIt = teacherPage.locator('button:has-text("Got it")');
      if (await initialGotIt.isVisible().catch(() => false)) {
        await initialGotIt.click();
        await initialGotIt.waitFor({ state: "hidden", timeout: 5000 }).catch(() => {});
      }

      // User A creates & sends a notification to User B (Teacher)
      const uniqueTitle = `QA_TEST_Live_Alert_${ts}`;
      const created = await prisma.notification.create({
        data: {
          userId: teacherUser.id,
          title: uniqueTitle,
          content: "QA_TEST_ Real-time dashboard delivery verification.",
          type: "ANNOUNCEMENT",
          targetType: "TEACHER",
          targetRole: "TEACHER",
          priority: "HIGH",
          isRead: false,
          popupSeenAt: null,
        },
        select: { id: true },
      });
      createdNotifIds.push(created.id);

      // Keep User B's dashboard open WITHOUT manual reload; wait for 15s foreground poll
      const popupAlert = teacherPage.locator(`text=${uniqueTitle}`).first();
      await popupAlert.waitFor({ state: "visible", timeout: 22000 });
      console.log("PASS: User B open dashboard automatically showed new notification popup without reload");

      // Reload User B's dashboard and verify the acked notification does NOT pop up again
      await teacherPage.reload({ waitUntil: "domcontentloaded" });
      await teacherPage.waitForTimeout(1800);
      const shownAgain = await popupAlert.isVisible().catch(() => false);
      assert.equal(shownAgain, false, "Acked notification must not re-open as a duplicate popup");
      console.log("PASS: Deduplication verified (acked notification does not re-open)");

      await teacherCtx.close();
    }

    await browser.close();
  } finally {
    if (serverProc && serverProc.pid) {
      try {
        spawn("taskkill", ["/pid", String(serverProc.pid), "/f", "/t"], { shell: true });
      } catch {}
    }
    if (createdNotifIds.length > 0) {
      await prisma.notification
        .deleteMany({ where: { id: { in: createdNotifIds } } })
        .catch(() => {});
    }
    await prisma.userSession
      .deleteMany({ where: { userId: { in: [adminUser.id, teacherUser.id] } } })
      .catch(() => {});
    await prisma.user
      .deleteMany({ where: { id: { in: [adminUser.id, teacherUser.id] } } })
      .catch(() => {});
    const afterUsers = await prisma.user.count({
      where: { email: { startsWith: "qa_test_notif_" } },
    });
    console.log(`QA_TEST_ afterUsers=${afterUsers}`);
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("E2E notification test failed:", err);
  process.exit(1);
});
