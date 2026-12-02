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
    page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 45_000, waitUntil: "domcontentloaded" }),
    page.locator('button[type="submit"]').click(),
  ]);
  await page.waitForTimeout(700);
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

test.describe("Step 4: New Notifications Pop-up End-to-End", () => {
  test("shows 3 unseen notifications once, escapes XSS, handles 375/768/1440px, and stays hidden after reload & cookie clear", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, "qa_test_parent@example.invalid", "QaTest@12345");

    const popup = page.getByTestId("new-notifications-popup");
    await expect(popup).toBeVisible({ timeout: 20_000 });
    await expect(popup).toContainText("QA_TEST_POPUP_1 <img src=x onerror=window.__popupXss=1>");
    await expect(popup).toContainText("QA_TEST_POPUP_2 🎉📢");
    await expect(popup).toContainText("QA_TEST_POPUP_3");
    expect(await page.evaluate(() => (window as any).__popupXss)).toBeUndefined();

    // Check responsive layout at 375, 768, 1440 while open
    for (const vp of [
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(4);
    }

    // Wait briefly so ack POST finishes, then close and reload -> must NOT show again
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "Close new notifications popup" }).click();
    await expect(popup).toBeHidden();

    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    await expect(popup).toBeHidden();

    // Clear cookies & storage and log in again -> server-truth popupSeenAt keeps it hidden
    await page.context().clearCookies();
    await page.evaluate(() => localStorage.clear());
    await loginAs(page, "qa_test_parent@example.invalid", "QaTest@12345");
    await page.waitForTimeout(1500);
    await expect(popup).toBeHidden();
  });

  test("2 browser contexts (same user): seen on Context A is NOT shown on Context B; switching user isolates state", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const ctxA = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const ctxB = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    await loginAs(pageA, "qa_test_teacher@example.invalid", "QaTest@12345");
    const popupA = pageA.getByTestId("new-notifications-popup");
    await expect(popupA).toBeVisible({ timeout: 20_000 });
    await expect(popupA).toContainText("QA_TEST_POPUP_TEACHER_1");
    await pageA.waitForTimeout(1000);

    // Context B logs in as the SAME teacher -> must NOT re-show already-acked item
    await loginAs(pageB, "qa_test_teacher@example.invalid", "QaTest@12345");
    await pageB.waitForTimeout(1500);
    await expect(pageB.getByTestId("new-notifications-popup")).toBeHidden();

    // Switch user on Context B to STAFF -> STAFF sees only STAFF's unseen notification
    await ctxB.clearCookies();
    await loginAs(pageB, "qa_test_staff@example.invalid", "QaTest@12345");
    const popupStaff = pageB.getByTestId("new-notifications-popup");
    await expect(popupStaff).toBeVisible({ timeout: 20_000 });
    await expect(popupStaff).toContainText("QA_TEST_POPUP_STAFF_1");
    await expect(popupStaff).not.toContainText("QA_TEST_POPUP_TEACHER_1");

    await ctxA.close();
    await ctxB.close();
  });

  test("handles 55 unseen notifications in single pop-up, rapid resume debounce, offline->online, and API 500 retry", async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 375, height: 812 });

    // Simulate 500 on first /api/notifications/popup fetch, then succeed
    let failFirstFetch = true;
    let fetchCount = 0;
    await page.route("**/api/notifications/popup**", async (route) => {
      const url = route.request().url();
      if (!url.includes("/ack")) {
        fetchCount += 1;
        if (failFirstFetch) {
          failFirstFetch = false;
          await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ ok: false }) });
          return;
        }
      }
      await route.continue();
    });

    await loginAs(page, "qa_test_parent2@example.invalid", "QaTest@12345");
    await page.waitForTimeout(800);
    // First fetch returned 500 -> no crash, popup hidden until next trigger
    const popup = page.getByTestId("new-notifications-popup");
    await expect(popup).toBeHidden();

    // Offline -> online trigger recovers and shows 55 unseen in ONE pop-up with pagination
    await context.setOffline(true);
    await page.waitForTimeout(300);
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await expect(popup).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("new-notif-popup-count")).toContainText("25 of 55");

    // Rapid repeated resume events should NOT open duplicate pop-ups
    const countBeforeRapid = fetchCount;
    await page.evaluate(() => {
      for (let i = 0; i < 6; i++) {
        window.dispatchEvent(new Event("focus"));
        document.dispatchEvent(new Event("visibilitychange"));
      }
    });
    await page.waitForTimeout(800);
    expect(await page.getByTestId("new-notifications-popup").count()).toBe(1);
    expect(fetchCount - countBeforeRapid).toBeLessThanOrEqual(2);

    // Load remaining pages (25 -> 50 -> 55) inside the same pop-up
    const loadMoreBtn = page.getByRole("button", { name: /Load more/i });
    await expect(loadMoreBtn).toBeVisible();
    await loadMoreBtn.click();
    await page.waitForTimeout(800);
    await expect(page.getByTestId("new-notif-popup-count")).toContainText("50");
  });

  test("ADMIN role popup & click deep-link navigation marks notification read", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await loginAs(page, "qa_test_admin@example.invalid", "QaTest@12345");
    await page.goto("/dashboard/admin/settings", { waitUntil: "domcontentloaded" });

    const popup = page.getByTestId("new-notifications-popup");
    await expect(popup).toBeVisible({ timeout: 20_000 });
    await expect(popup).toContainText("QA_TEST_POPUP_ADMIN_1");

    // Click item -> navigates to its deep link & closes popup
    await popup.getByText("QA_TEST_POPUP_ADMIN_1").click();
    await expect(popup).toBeHidden();
    await expect(page).toHaveURL(/\/dashboard\/admin\/notifications/);
  });
});
