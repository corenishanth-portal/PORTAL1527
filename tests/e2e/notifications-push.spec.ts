import { test, expect, type Page } from "@playwright/test";

async function dismissWelcomePrompt(page: Page) {
  const modal = page.locator('[aria-labelledby="welcome-notif-title"]');
  if (await modal.isVisible().catch(() => false)) {
    const dismissBtn = modal.getByRole("button", { name: /not now|later|dismiss|close|skip/i }).first();
    if (await dismissBtn.isVisible().catch(() => false)) {
      await dismissBtn.click().catch(() => {});
    } else {
      await modal.locator("button").first().click().catch(() => {});
    }
    await page.waitForTimeout(300);
  }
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
  await page.waitForLoadState("networkidle").catch(() => {});
  await dismissWelcomePrompt(page);
}

test.describe("Section E: Push Permission Flows & Service Worker Registration", () => {
  test("serves sw.js and registers service worker cleanly", async ({ page, context }) => {
    await context.grantPermissions(["notifications"]);
    await loginAs(page, "qa_test_parent@example.invalid", "QaTest@12345");

    const swRes = await page.request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()["content-type"] || "").toContain("javascript");

    const swReg = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return { supported: false };
      const reg = await navigator.serviceWorker.register("/sw.js");
      return { supported: true, scope: reg.scope, permission: Notification.permission };
    });
    expect(swReg.supported).toBe(true);
    expect(swReg.permission).toBe("granted");
  });

  test("allow, subscribe, and unsubscribe token lifecycle works via authenticated API", async ({ page, context }) => {
    await context.grantPermissions(["notifications"]);
    await loginAs(page, "qa_test_teacher@example.invalid", "QaTest@12345");

    const fakeEndpoint = `https://fcm.googleapis.com/fcm/send/QA_TEST_E2E_${Date.now()}`;
    const subRes = await page.evaluate(async (endpoint) => {
      const r = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint,
          token: `QA_TEST_TOKEN_${Date.now()}`,
          platform: "Web",
        }),
      });
      return { status: r.status, body: await r.json() };
    }, fakeEndpoint);
    expect(subRes.status).toBe(200);
    expect(subRes.body.success).toBe(true);

    const unsubRes = await page.evaluate(async (endpoint) => {
      const r = await fetch("/api/push/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint }),
      });
      return { status: r.status, body: await r.json() };
    }, fakeEndpoint);
    expect(unsubRes.status).toBe(200);
  });

  test("denied and default permission states do not crash dashboard or Test Push UI", async ({ page, context }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    // Default (ungranted / dismissed)
    await loginAs(page, "qa_test_parent@example.invalid", "QaTest@12345");
    await page.goto("/dashboard/parent/notifications", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);

    // Denied state
    await context.clearPermissions();
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { get: () => "denied", configurable: true });
      Notification.requestPermission = async () => "denied";
    });
    await page.goto("/dashboard/parent", { waitUntil: "domcontentloaded" });
    await dismissWelcomePrompt(page);
    const sendTestBtn = page.getByRole("button", { name: "Send test to me" });
    await expect(sendTestBtn).toBeVisible({ timeout: 15_000 });
    await sendTestBtn.click();
    await page.waitForTimeout(800);
    await expect(page.locator("body")).toContainText(/blocked|allow/i);
    expect(pageErrors).toEqual([]);
  });
});
