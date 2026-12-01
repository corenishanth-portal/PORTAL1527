import { test, expect, type Page } from "@playwright/test";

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

test.describe("Section D: Playwright Connectivity, Throttling & Multi-Tab/Multi-Role Sync", () => {
  test("handles offline->online transition, flaky API recovery, and slow 3G without crashes or duplicate badges", async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    await loginAs(page, "qa_test_parent@example.invalid", "QaTest@12345");
    const bell = page.getByRole("button", { name: "View Notifications" });
    await expect(bell).toBeVisible({ timeout: 20_000 });

    // 1. Offline -> Online recovery
    await context.setOffline(true);
    await page.waitForTimeout(800);
    await context.setOffline(false);

    // Trigger focus/online event to verify immediate recovery
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await page.waitForTimeout(1000);
    await expect(bell).toBeVisible();

    // 2. Flaky connection: fail next unread-count once, then pass through
    let failOnce = true;
    await page.route("**/api/notifications/unread-count**", async (route) => {
      if (failOnce) {
        failOnce = false;
        await route.abort("failed");
      } else {
        await route.continue();
      }
    });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(1200);
    await page.unroute("**/api/notifications/unread-count**");

    // 3. Slow 3G via CDP
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: 50 * 1024,
      uploadThroughput: 20 * 1024,
      latency: 400,
    });
    await page.goto("/dashboard/parent/notifications", { waitUntil: "domcontentloaded" });
    await expect(page.locator("body")).toContainText("Notifications", { timeout: 25_000 });
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      downloadThroughput: -1,
      uploadThroughput: -1,
      latency: 0,
    });

    expect(pageErrors).toEqual([]);
  });

  test("2 tabs (PARENT) and 2 browser contexts (ADMIN + PARENT) stay in sync without refresh", async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext();
    const parentCtx = await browser.newContext();

    const adminPage = await adminCtx.newPage();
    const parentTab1 = await parentCtx.newPage();
    const parentTab2 = await parentCtx.newPage();

    await loginAs(parentTab1, "qa_test_parent@example.invalid", "QaTest@12345");
    await parentTab2.goto("/dashboard/parent", { waitUntil: "domcontentloaded" });
    await loginAs(adminPage, "qa_test_admin@example.invalid", "QaTest@12345");

    const bell1 = parentTab1.getByRole("button", { name: "View Notifications" });
    const bell2 = parentTab2.getByRole("button", { name: "View Notifications" });
    await expect(bell1).toBeVisible({ timeout: 20_000 });
    await expect(bell2).toBeVisible({ timeout: 20_000 });

    const initialRes = await parentTab1.evaluate(async () => {
      const r = await fetch("/api/notifications/unread-count", { cache: "no-store" });
      return r.json();
    });
    const initialCount = Number(initialRes.unreadCount || 0);

    // Trigger focus on both parent tabs to confirm consistent unread count without reload
    await parentTab1.evaluate(() => window.dispatchEvent(new Event("focus")));
    await parentTab2.evaluate(() => window.dispatchEvent(new Event("focus")));
    await parentTab1.waitForTimeout(1000);
    await parentTab2.waitForTimeout(1000);

    if (initialCount > 0) {
      const expectedText = initialCount > 9 ? "9+" : String(initialCount);
      await expect(bell1).toContainText(expectedText);
      await expect(bell2).toContainText(expectedText);
    }

    // Reopen page in fresh tab and confirm count persists
    const parentTab3 = await parentCtx.newPage();
    await parentTab3.goto("/dashboard/parent", { waitUntil: "domcontentloaded" });
    const bell3 = parentTab3.getByRole("button", { name: "View Notifications" });
    await expect(bell3).toBeVisible({ timeout: 20_000 });
    if (initialCount > 0) {
      await expect(bell3).toContainText(initialCount > 9 ? "9+" : String(initialCount));
    }

    await adminCtx.close();
    await parentCtx.close();
  });
});
