import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function discoverAppRoutes(): string[] {
  const appDir = path.join(ROOT, "app");
  const routes: string[] = [];
  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "api") continue;
        walk(full);
      } else if (entry.isFile() && entry.name === "page.tsx") {
        const rel = path.relative(appDir, dir).replace(/\\/g, "/");
        routes.push(rel ? `/${rel}` : "/");
      }
    }
  }
  walk(appDir);
  return routes.sort();
}

function getRoleStaticRoutes(allRoutes: string[], role: string): string[] {
  const staticRoutes = allRoutes.filter((r) => !r.includes("[") && !r.startsWith("/login"));
  if (role === "ADMIN") {
    return staticRoutes.filter(
      (r) =>
        r.startsWith("/dashboard/admin") ||
        r.startsWith("/admin") ||
        r === "/dashboard" ||
        r === "/notifications" ||
        r === "/settings"
    );
  }
  if (role === "TEACHER") {
    return staticRoutes.filter(
      (r) =>
        r.startsWith("/dashboard/teacher") ||
        r === "/dashboard" ||
        r === "/notifications" ||
        r === "/settings"
    );
  }
  if (role === "PARENT") {
    return staticRoutes.filter(
      (r) =>
        r.startsWith("/dashboard/parent") ||
        r.startsWith("/parent") ||
        r === "/dashboard" ||
        r === "/notifications" ||
        r === "/settings"
    );
  }
  if (role === "STAFF") {
    return staticRoutes.filter(
      (r) =>
        r.startsWith("/staff") ||
        r === "/dashboard" ||
        r === "/notifications" ||
        r === "/settings"
    );
  }
  return staticRoutes.filter(
    (r) => r === "/dashboard" || r === "/notifications" || r === "/settings"
  );
}

async function loginAs(page: Page, email: string, password: string) {
  await page.goto("/login", { waitUntil: "domcontentloaded", timeout: 60_000 });
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (await page.locator("#email").isVisible().catch(() => false)) break;
    const skipBtn = page.getByRole("button", { name: /not now|skip|later|continue|close/i }).first();
    if (await skipBtn.isVisible().catch(() => false)) {
      await skipBtn.click({ force: true }).catch(() => {});
    }
    await page.waitForTimeout(400);
  }
  await page.locator("#email").waitFor({ state: "visible", timeout: 20_000 });
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await Promise.all([
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 30_000 }),
    page.locator('button[type="submit"]').click(),
  ]);
  await page.waitForTimeout(800);
  const welcomeModal = page.locator('[aria-labelledby="welcome-notif-title"]');
  if (await welcomeModal.isVisible().catch(() => false)) {
    const dismissBtn = welcomeModal.getByRole("button", { name: /not now|later|dismiss|close|skip/i }).first();
    if (await dismissBtn.isVisible().catch(() => false)) {
      await dismissBtn.click().catch(() => {});
    } else {
      await welcomeModal.locator("button").first().click().catch(() => {});
    }
    await page.waitForTimeout(300);
  }
}

const allRoutes = discoverAppRoutes();
const roleConfigs = [
  { key: "parent", role: "PARENT", email: "qa_test_parent@example.invalid", home: "/dashboard/parent", notifPage: "/dashboard/parent/notifications" },
  { key: "teacher", role: "TEACHER", email: "qa_test_teacher@example.invalid", home: "/dashboard/teacher", notifPage: "/dashboard/teacher/notifications" },
  { key: "staff", role: "STAFF", email: "qa_test_staff@example.invalid", home: "/staff/my-bus", notifPage: "/notifications" },
  { key: "student", role: "STUDENT", email: "qa_test_student@example.invalid", home: "/dashboard", notifPage: "/notifications" },
  { key: "admin", role: "ADMIN", email: "qa_test_admin@example.invalid", home: "/dashboard/admin", notifPage: "/dashboard/admin/notifications" },
];

const collectedResults: any[] = [];

test.describe("Section C: Playwright UI, Bell/Badge, XSS, Console/Network & Responsive Audit", () => {
  test.afterAll(() => {
    const reconLines: string[] = [
      "# Route & Role Reconciliation (`ROUTE_RECONCILIATION.md`)",
      "",
      `- Total \`page.tsx\` routes in \`app/\`: **${allRoutes.length}**`,
      `- \`/dashboard/admin/**\` routes (including dynamic \`[id]\`/\`[name]\`): **${allRoutes.filter((r) => r.startsWith("/dashboard/admin")).length}** (this is where the earlier \`54\` figure came from)`,
      `- Custom roles in **Create New Roles** (\`app/dashboard/admin/create-roles/page.tsx\`): None — it creates \`ADMIN\`, \`TEACHER\`, \`PARENT\` (Parent & Student), and \`STAFF\` (Non-Teaching Staff). \`STUDENT\` is defined in \`shared/roles/roleRegistry.ts\` (login redirects to \`/dashboard/student\` 404 because students use \`PARENT\` accounts; \`/notifications\` and \`/settings\` work directly).`,
      "",
      "| Role | Static Navigable Routes | Dynamic Routes | Visited in Playwright | Console Errors | Server 5xx / Failed Notif API | Layout Overflow (375/768/1440) |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    ];
    for (const r of collectedResults) {
      reconLines.push(
        `| ${r.role} | ${r.staticCount} | ${r.dynamicCount} | ${r.visitedCount} | ${r.consoleErrors.length + r.pageErrors.length} | ${r.failedRequests.length} | ${r.overflows.length === 0 ? "0 overflows" : r.overflows.join(", ")} |`
      );
    }
    fs.writeFileSync(path.join(ROOT, "qa-reports/notifications/ROUTE_RECONCILIATION.md"), reconLines.join("\n"));
    fs.writeFileSync(path.join(ROOT, "qa-reports/notifications/section-c-ui.json"), JSON.stringify(collectedResults, null, 2));
  });

  for (const cfg of roleConfigs) {
    test(`verifies ${cfg.role} bell/badge, XSS escaping, routes, and 375/768/1440px layouts`, async ({ page }) => {
      test.setTimeout(240_000);
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const failedRequests: string[] = [];

      const onConsole = (msg: any) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      };
      const onPageError = (err: Error) => {
        pageErrors.push(err.message);
      };
      const onResponse = (res: any) => {
        const url = res.url();
        const status = res.status();
        if (status >= 500 || (url.includes("/api/notifications") && status >= 400) || (url.includes("/api/bootstrap") && status >= 400)) {
          failedRequests.push(`${status} ${url}`);
        }
      };

      await page.setViewportSize({ width: 1440, height: 900 });
      await loginAs(page, cfg.email, "QaTest@12345");
      if (cfg.role === "ADMIN") {
        await page.goto("/dashboard/admin/settings", { waitUntil: "domcontentloaded" });
      }
      if (cfg.role === "STUDENT") {
        await page.goto("/notifications", { waitUntil: "domcontentloaded" });
      }

      page.on("console", onConsole);
      page.on("pageerror", onPageError);
      page.on("response", onResponse);

      // 1. Verify Bell renders (for roles with DashboardLayout Topbar) and matches live /api/notifications/unread-count
      if (cfg.role !== "STUDENT") {
        const bell = page.getByRole("button", { name: "View Notifications" });
        await expect(bell).toBeVisible({ timeout: 25_000 });
        await expect
          .poll(
            async () => {
              await page.evaluate(() => window.dispatchEvent(new Event("focus")));
              await page.waitForTimeout(1000);
              const live = await page.evaluate(async () => {
                const r = await fetch("/api/notifications/unread-count", { cache: "no-store" });
                return { status: r.status, body: await r.json().catch(() => null) };
              });
              if (live.status !== 200) return false;
              const c = Number(live.body?.unreadCount || 0);
              const bellText = ((await bell.textContent()) || "").trim();
              return c === 0 ? bellText === "" : bellText.includes(c > 9 ? "9+" : String(c));
            },
            { timeout: 25_000, intervals: [1500, 3000, 4000] }
          )
          .toBe(true);

        // 2. Open Bell modal if not already open, and verify XSS payload is escaped text
        const popupOverlay = page.locator('[class*="NotificationPopupModal_overlay"]');
        if (!(await popupOverlay.isVisible().catch(() => false))) {
          await bell.click();
          await page.waitForTimeout(600);
        }
      } else {
        const live = await page.evaluate(async () => {
          const r = await fetch("/api/notifications/unread-count", { cache: "no-store" });
          return { status: r.status, body: await r.json().catch(() => null) };
        });
        expect(live.status).toBe(200);
      }
      let xssFlag = await page.evaluate(() => (window as any).__xss);
      expect(xssFlag).toBeUndefined();

      await page.goto(cfg.notifPage, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(600);
      xssFlag = await page.evaluate(() => (window as any).__xss);
      expect(xssFlag).toBeUndefined();
      await expect(page.locator("body")).toContainText("QA_TEST_UI <img src=x onerror=window.__xss=1>");

      // 3. Visit EVERY static route accessible to this role
      const routesToVisit = getRoleStaticRoutes(allRoutes, cfg.role);
      const visited: string[] = [];
      for (const route of routesToVisit) {
        await page.goto(route, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(150);
        visited.push(route);
      }

      // 4. Check responsive layout at 375, 768, 1440 on home & notifPage
      const overflows: string[] = [];
      const vpTargets = cfg.role === "STUDENT" ? [cfg.notifPage] : [cfg.home, cfg.notifPage];
      for (const vp of [
        { width: 375, height: 812 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await page.setViewportSize(vp);
        for (const target of vpTargets) {
          await page.goto(target, { waitUntil: "domcontentloaded" });
          await page.waitForTimeout(250);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - window.innerWidth
          );
          if (overflow > 4) {
            overflows.push(`${target}@${vp.width}px(+${overflow}px)`);
          }
        }
      }

      page.off("console", onConsole);
      page.off("pageerror", onPageError);
      page.off("response", onResponse);

      const dynamicCount = allRoutes.filter(
        (r) =>
          r.includes("[") &&
          ((cfg.role === "ADMIN" && r.startsWith("/dashboard/admin")) ||
            (cfg.role === "TEACHER" && r.startsWith("/dashboard/teacher")) ||
            (cfg.role === "PARENT" && r.startsWith("/dashboard/parent")))
      ).length;

      collectedResults.push({
        role: cfg.role,
        staticCount: routesToVisit.length,
        dynamicCount,
        visitedCount: visited.length,
        consoleErrors,
        pageErrors,
        failedRequests,
        overflows,
      });

      expect(failedRequests, `Failed requests for ${cfg.role}: ${failedRequests.join("; ")}`).toEqual([]);
      expect(pageErrors, `Page errors for ${cfg.role}: ${pageErrors.join("; ")}`).toEqual([]);
    });
  }
});
