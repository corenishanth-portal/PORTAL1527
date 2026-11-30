import { describe, expect, it } from "vitest";
import {
  ONBOARDING_REASK_MS,
  createDefaultOnboardingState,
  resolveNextOnboardingStep,
  type OnboardingEnvironment,
} from "../../../frontend/lib/onboarding/onboardingConfig";

function makeEnv(overrides: Partial<OnboardingEnvironment> = {}): OnboardingEnvironment {
  return {
    isStandalone: false,
    platform: "android",
    isIosSafari: false,
    isIosNonSafari: false,
    isInAppBrowser: false,
    isChromiumInstallable: true,
    pushSupported: true,
    notificationPermission: "default",
    ...overrides,
  };
}

describe("OnboardingGate State Machine", () => {
  it("follows Install -> Notifications -> Login on first open across Android, iOS, and Desktop", () => {
    const fresh = createDefaultOnboardingState();
    const now = 1_700_000_000_000;

    for (const platform of ["android", "ios", "desktop"] as const) {
      const env = makeEnv({
        platform,
        isIosSafari: platform === "ios",
        isChromiumInstallable: platform !== "ios",
      });
      expect(resolveNextOnboardingStep(env, fresh, "must-answer", now)).toBe("install");
    }

    // After install dismissed -> moves to notifications
    const afterInstall = { ...fresh, install: "dismissed" as const, installUpdatedAt: now };
    expect(resolveNextOnboardingStep(makeEnv(), afterInstall, "must-answer", now + 1000)).toBe(
      "notifications"
    );

    // After notifications answered -> moves to login
    const afterBoth = {
      ...afterInstall,
      notifications: "dismissed" as const,
      notificationsUpdatedAt: now + 1000,
    };
    expect(resolveNextOnboardingStep(makeEnv(), afterBoth, "must-answer", now + 2000)).toBe(
      "login"
    );
  });

  it("skips Install when already standalone and proceeds to Notifications or Login", () => {
    const fresh = createDefaultOnboardingState();
    expect(
      resolveNextOnboardingStep(
        makeEnv({ isStandalone: true, notificationPermission: "default" }),
        fresh,
        "must-answer"
      )
    ).toBe("notifications");

    expect(
      resolveNextOnboardingStep(
        makeEnv({ isStandalone: true, notificationPermission: "granted" }),
        fresh,
        "must-answer"
      )
    ).toBe("login");
  });

  it("re-asks after 7 days in must-answer mode but never re-asks when denied or granted", () => {
    const t0 = 1_700_000_000_000;
    const dismissed = {
      ...createDefaultOnboardingState(),
      install: "dismissed" as const,
      installUpdatedAt: t0,
      notifications: "dismissed" as const,
      notificationsUpdatedAt: t0,
    };

    // Within 7 days -> login
    expect(resolveNextOnboardingStep(makeEnv(), dismissed, "must-answer", t0 + 3600_000)).toBe(
      "login"
    );

    // After 7 days -> re-asks install first
    expect(
      resolveNextOnboardingStep(makeEnv(), dismissed, "must-answer", t0 + ONBOARDING_REASK_MS + 1)
    ).toBe("install");

    // Denied permission after answered once -> never re-asks
    const deniedState = {
      ...createDefaultOnboardingState(),
      install: "accepted" as const,
      notifications: "denied" as const,
    };
    expect(
      resolveNextOnboardingStep(
        makeEnv({ notificationPermission: "denied" }),
        deniedState,
        "must-answer",
        t0 + ONBOARDING_REASK_MS * 10
      )
    ).toBe("login");
  });

  it("enforces install and permission in require mode while auto-skipping unsupported environments", () => {
    const now = 1_700_000_000_000;
    const dismissed = {
      ...createDefaultOnboardingState(),
      install: "dismissed" as const,
      installUpdatedAt: now,
      notifications: "dismissed" as const,
      notificationsUpdatedAt: now,
    };

    // Require mode does not let dismissed install pass on Android Chromium
    expect(resolveNextOnboardingStep(makeEnv(), dismissed, "require", now)).toBe("install");

    // Require mode skips unsupported browser notifications and non-installable in-app browsers
    const unsupportedEnv = makeEnv({
      isInAppBrowser: true,
      isChromiumInstallable: false,
      pushSupported: false,
      notificationPermission: "unsupported",
    });
    expect(resolveNextOnboardingStep(unsupportedEnv, createDefaultOnboardingState(), "require", now)).toBe(
      "login"
    );
  });

  it("handles cleared storage by re-deriving from live browser state", () => {
    const cleared = createDefaultOnboardingState();
    expect(
      resolveNextOnboardingStep(
        makeEnv({ isStandalone: true, notificationPermission: "granted" }),
        cleared,
        "must-answer"
      )
    ).toBe("login");
  });
});
