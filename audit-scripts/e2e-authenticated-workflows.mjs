import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "portal-complete-audit");
const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const prisma = new PrismaClient();
const TAG = `audit_${Date.now()}`;
const TEST_PASS = "AuditPass@123!";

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

async function loginViaUi(page, loginPath, email, password) {
  await page.goto(`${BASE_URL}${loginPath}`, { waitUntil: "domcontentloaded", timeout: 20000 });
  await sleep(1200);
  // If /login shows OnboardingGate, click Continue/Skip until #email appears
  const emailLocator = page.locator('input[type="email"], input[name="email"], #email').first();
  if ((await emailLocator.count()) === 0) {
    const skipBtn = page.locator('button:has-text("Skip"), button:has-text("Continue"), button:has-text("Proceed"), button:has-text("Login")').first();
    if ((await skipBtn.count()) > 0) {
      await skipBtn.click().catch(() => {});
      await sleep(800);
    }
  }
  await emailLocator.waitFor({ state: "visible", timeout: 10000 });
  await emailLocator.fill(email);
  await page.locator('#password, input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { waitUntil: "domcontentloaded", timeout: 25000 });
  await sleep(600);
}

async function visitAndAudit(ctx, routePath) {
  const page = await ctx.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const http500s = [];

  const onConsole = (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  };
  const onPageErr = (err) => pageErrors.push(err.message);
  const onResp = (res) => {
    if (res.status() >= 500) http500s.push({ url: res.url(), status: res.status() });
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageErr);
  page.on("response", onResp);

  console.log("  Visiting", routePath);
  const resp = await page.goto(`${BASE_URL}${routePath}`, { waitUntil: "domcontentloaded", timeout: 25000 }).catch((e) => ({ status: () => 0, error: e.message }));
  await sleep(1000);

  let metrics = { title: "", bodyLen: 0, overflowX: false, hasBlankScreen: false };
  try {
    metrics = await page.evaluate(() => ({
      title: document.title,
      bodyLen: document.body?.innerText?.trim().length || 0,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      hasBlankScreen: (document.body?.innerText?.trim().length || 0) < 10,
    }));
  } catch (e) {
    metrics.evalError = e.message;
  }

  const finalUrl = page.url();
  await page.close().catch(() => {});

  return {
    route: routePath,
    finalUrl,
    status: typeof resp?.status === "function" ? resp.status() : 0,
    consoleErrors,
    pageErrors,
    http500s,
    ...metrics,
  };
}

async function run() {
  const created = { userIds: [], classId: null, studentId: null, teacherId: null, parentId: null, staffId: null };
  let server;
  let browser;

  try {
    console.log("Provisioning isolated __AUDIT__ test users...");
    const hash = await bcrypt.hash(TEST_PASS, 10);

    const adminUser = await prisma.user.create({
      data: { email: `${TAG}_admin@audit.local`, password: hash, name: "Audit Admin", role: "ADMIN", status: "ACTIVE" },
    });
    created.userIds.push(adminUser.id);

    const teacherUser = await prisma.user.create({
      data: { email: `${TAG}_teacher@audit.local`, password: hash, name: "Audit Teacher", role: "TEACHER", status: "ACTIVE" },
    });
    created.userIds.push(teacherUser.id);
    const teacher = await prisma.teacher.create({ data: { userId: teacherUser.id, isActive: true } });
    created.teacherId = teacher.id;

    const parentUser = await prisma.user.create({
      data: { email: `${TAG}_parent@audit.local`, password: hash, name: "Audit Parent", role: "PARENT", status: "ACTIVE" },
    });
    created.userIds.push(parentUser.id);
    const parent = await prisma.parent.create({ data: { userId: parentUser.id, isActive: true } });
    created.parentId = parent.id;

    const staffUser = await prisma.user.create({
      data: { email: `${TAG}_staff@audit.local`, password: hash, name: "Audit Staff", role: "STAFF", status: "ACTIVE" },
    });
    created.userIds.push(staffUser.id);
    const staff = await prisma.staff.create({ data: { userId: staffUser.id, isActive: true } });
    created.staffId = staff.id;

    const cls = await prisma.class.create({
      data: { name: `AuditGrade-${TAG}`, section: "A", classTeacherId: teacher.id, teacherId: teacher.id, isActive: true },
    });
    created.classId = cls.id;

    const student = await prisma.student.create({
      data: {
        rollNumber: `R-${TAG}`,
        admissionNo: `A-${TAG}`,
        firstName: "Audit",
        lastName: "Student",
        classId: cls.id,
        isActive: true,
      },
    });
    created.studentId = student.id;
    await prisma.parentStudent.create({ data: { parentId: parent.id, studentId: student.id } });

    console.log("Starting Next.js production server on port", PORT);
    server = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      shell: true,
      env: {
        ...process.env,
        NODE_ENV: "production",
        NEXTAUTH_URL: BASE_URL,
        NEXT_PUBLIC_APP_URL: BASE_URL,
      },
    });
    await waitForServer(BASE_URL);

    // Verify /api/health with live DB!
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    const healthJson = await healthRes.json();
    console.log("/api/health live DB check:", healthRes.status, healthJson);

    const launchOpts = {
      headless: true,
      channel: "msedge",
      args: ["--disable-gpu", "--disable-dev-shm-usage", "--no-sandbox"],
    };
    const report = {
      generatedAt: new Date().toISOString(),
      healthCheck: { status: healthRes.status, body: healthJson },
      roles: {},
    };

    // 1. ADMIN WORKFLOWS
    {
      console.log("Testing ADMIN real-user workflows...");
      browser = await chromium.launch(launchOpts);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const loginPage = await ctx.newPage();
      await loginViaUi(loginPage, "/login/admin", adminUser.email, TEST_PASS);
      await loginPage.close().catch(() => {});

      const adminRoutes = [
        "/dashboard/admin",
        "/dashboard/admin/students",
        "/dashboard/admin/teachers",
        "/dashboard/admin/parents",
        "/dashboard/admin/classes",
        "/dashboard/admin/subjects",
        "/dashboard/admin/attendance",
        "/dashboard/admin/exams",
        "/dashboard/admin/transport",
        "/dashboard/admin/notifications",
        "/dashboard/admin/settings",
        "/dashboard/admin/system-health",
      ];
      const pages = [];
      for (const r of adminRoutes) {
        pages.push(await visitAndAudit(ctx, r));
      }

      const diagRes = await ctx.request.get(`${BASE_URL}/api/admin/diagnostics`);
      const diagStatus = diagRes.status();

      report.roles.ADMIN = {
        loggedInUrl: pages[0]?.finalUrl,
        diagApiStatus: diagStatus,
        pages,
      };
      await ctx.close();
      await browser.close();
      browser = null;
    }

    // 2. TEACHER WORKFLOWS + CROSS-ROLE SECURITY
    {
      console.log("Testing TEACHER real-user workflows & cross-role RBAC...");
      browser = await chromium.launch(launchOpts);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await loginViaUi(page, "/login/teacher", teacherUser.email, TEST_PASS);
      await page.close().catch(() => {});

      const teacherRoutes = [
        "/dashboard/teacher",
        "/dashboard/teacher/attendance",
        "/dashboard/teacher/classes",
        "/dashboard/teacher/exams",
        "/dashboard/teacher/notifications",
        "/dashboard/teacher/settings",
      ];
      const pages = [];
      for (const r of teacherRoutes) {
        pages.push(await visitAndAudit(ctx, r));
      }

      const checkPage = await ctx.newPage();
      await checkPage.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "load", timeout: 15000 });
      await sleep(500);
      const blockedAdminUrl = checkPage.url();
      await checkPage.close().catch(() => {});
      const diagBlockedStatus = (await ctx.request.get(`${BASE_URL}/api/admin/diagnostics`)).status();

      report.roles.TEACHER = {
        pages,
        crossRoleAdminBlocked: !blockedAdminUrl.includes("/dashboard/admin"),
        blockedAdminUrl,
        diagBlockedStatus,
      };
      await ctx.close();
      await browser.close();
      browser = null;
    }

    // 3. PARENT WORKFLOWS + CROSS-ROLE SECURITY
    {
      console.log("Testing PARENT real-user workflows & cross-role RBAC...");
      browser = await chromium.launch(launchOpts);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      await loginViaUi(page, "/login/parent", parentUser.email, TEST_PASS);
      await page.close().catch(() => {});

      const parentRoutes = [
        "/dashboard/parent",
        "/dashboard/parent/attendance",
        "/dashboard/parent/exams",
        "/dashboard/parent/report-cards",
        "/dashboard/parent/notifications",
        "/parent/bus",
      ];
      const pages = [];
      for (const r of parentRoutes) {
        pages.push(await visitAndAudit(ctx, r));
      }

      const checkPage = await ctx.newPage();
      await checkPage.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "load", timeout: 15000 });
      await sleep(500);
      const blockedAdminUrl = checkPage.url();
      await checkPage.close().catch(() => {});

      report.roles.PARENT = {
        pages,
        crossRoleAdminBlocked: !blockedAdminUrl.includes("/dashboard/admin"),
        blockedAdminUrl,
      };
      await ctx.close();
      await browser.close();
      browser = null;
    }

    // 4. STAFF WORKFLOWS + CROSS-ROLE SECURITY
    {
      console.log("Testing STAFF real-user workflows & cross-role RBAC...");
      browser = await chromium.launch(launchOpts);
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      await ctx.addInitScript(() => {
        window.localStorage.setItem(
          "srt_onboarding_v2",
          JSON.stringify({
            version: 2,
            install: "dismissed",
            installUpdatedAt: Date.now(),
            notifications: "dismissed",
            notificationsUpdatedAt: Date.now(),
          })
        );
      });
      const page = await ctx.newPage();
      await loginViaUi(page, "/login", staffUser.email, TEST_PASS);
      await page.close().catch(() => {});

      const staffPage = await visitAndAudit(ctx, "/staff/my-bus");
      const checkPage = await ctx.newPage();
      await checkPage.goto(`${BASE_URL}/dashboard/admin`, { waitUntil: "load", timeout: 15000 });
      await sleep(500);
      const blockedAdminUrl = checkPage.url();
      await checkPage.close().catch(() => {});

      report.roles.STAFF = {
        pages: [staffPage],
        crossRoleAdminBlocked: !blockedAdminUrl.includes("/dashboard/admin"),
        blockedAdminUrl,
      };
      await ctx.close();
      await browser.close();
      browser = null;
    }

    fs.writeFileSync(path.join(OUT_DIR, "e2e-authenticated-workflows.json"), JSON.stringify(report, null, 2));

    // Print concise summary
    for (const [role, data] of Object.entries(report.roles)) {
      const failed = data.pages.filter((p) => p.status >= 400 || p.pageErrors.length > 0 || p.http500s.length > 0 || p.hasBlankScreen);
      const overflows = data.pages.filter((p) => p.overflowX).map((p) => p.route);
      const consoleErrs = data.pages.filter((p) => p.consoleErrors.length > 0).map((p) => ({ route: p.route, errs: p.consoleErrors }));
      console.log(`Role ${role}: ${data.pages.length} pages tested, failed=${failed.length}, overflows=${overflows.length}, consoleErrs=${consoleErrs.length}`);
      if (failed.length > 0) console.log("  Failed pages:", failed);
      if (consoleErrs.length > 0) console.log("  Console errors:", consoleErrs);
    }
  } catch (err) {
    console.error("Authenticated E2E error:", err);
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) {
      server.kill("SIGTERM");
      spawn("taskkill", ["/pid", String(server.pid), "/f", "/t"], { shell: true, stdio: "ignore" });
    }
    console.log("Cleaning up __AUDIT__ test records...");
    await prisma.userSession.deleteMany({ where: { userId: { in: created.userIds } } }).catch(() => {});
    await prisma.userLoginActivity.deleteMany({ where: { userId: { in: created.userIds } } }).catch(() => {});
    if (created.parentId && created.studentId) {
      await prisma.parentStudent.deleteMany({ where: { parentId: created.parentId, studentId: created.studentId } }).catch(() => {});
    }
    if (created.studentId) await prisma.student.delete({ where: { id: created.studentId } }).catch(() => {});
    if (created.classId) await prisma.class.delete({ where: { id: created.classId } }).catch(() => {});
    if (created.teacherId) await prisma.teacher.delete({ where: { id: created.teacherId } }).catch(() => {});
    if (created.parentId) await prisma.parent.delete({ where: { id: created.parentId } }).catch(() => {});
    if (created.staffId) await prisma.staff.delete({ where: { id: created.staffId } }).catch(() => {});
    if (created.userIds.length > 0) await prisma.user.deleteMany({ where: { id: { in: created.userIds } } }).catch(() => {});
    await prisma.$disconnect();
  }
  process.exit(0);
}

run().catch((e) => {
  console.error("Authenticated E2E failed:", e);
  process.exit(1);
});
