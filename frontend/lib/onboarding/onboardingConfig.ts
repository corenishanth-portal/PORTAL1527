export type OnboardingMode = "must-answer" | "require";

/**
 * Global strictness mode for first-open onboarding.
 * - "must-answer" (default): user must answer both Install and Notifications steps
 *   before the login form mounts (cannot dismiss via Escape or outside click), and
 *   "Not now" dismissals are remembered for ONBOARDING_REASK_DAYS.
 * - "require": blocks until installed and notifications are granted (auto-skips only
 *   when technically unavailable on the current browser/device).
 */
export const ONBOARDING_MODE: OnboardingMode = "must-answer";

export const ONBOARDING_REASK_DAYS = 7;
export const ONBOARDING_REASK_MS = ONBOARDING_REASK_DAYS * 24 * 60 * 60 * 1000;
export const ONBOARDING_STORAGE_KEY = "srt_onboarding_v2";
export const PENDING_PUSH_STORAGE_KEY = "srt_pending_push_sub";

export type OnboardingStep = "checking" | "install" | "notifications" | "login";
export type PlatformKind = "android" | "ios" | "desktop";
export type InstallAnswer = "pending" | "accepted" | "dismissed" | "standalone";
export type NotificationAnswer = "pending" | "granted" | "denied" | "dismissed" | "unsupported";

export interface StoredOnboardingState {
  version: 2;
  install: InstallAnswer;
  installUpdatedAt: number;
  notifications: NotificationAnswer;
  notificationsUpdatedAt: number;
}

export interface OnboardingEnvironment {
  isStandalone: boolean;
  platform: PlatformKind;
  isIosSafari: boolean;
  isIosNonSafari: boolean;
  isInAppBrowser: boolean;
  isChromiumInstallable: boolean;
  pushSupported: boolean;
  notificationPermission: NotificationPermission | "unsupported";
}

export function createDefaultOnboardingState(): StoredOnboardingState {
  return {
    version: 2,
    install: "pending",
    installUpdatedAt: 0,
    notifications: "pending",
    notificationsUpdatedAt: 0,
  };
}

export function loadOnboardingState(): StoredOnboardingState {
  if (typeof window === "undefined") return createDefaultOnboardingState();
  try {
    const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (!raw) return createDefaultOnboardingState();
    const parsed = JSON.parse(raw) as Partial<StoredOnboardingState>;
    return {
      version: 2,
      install: parsed.install || "pending",
      installUpdatedAt: typeof parsed.installUpdatedAt === "number" ? parsed.installUpdatedAt : 0,
      notifications: parsed.notifications || "pending",
      notificationsUpdatedAt:
        typeof parsed.notificationsUpdatedAt === "number" ? parsed.notificationsUpdatedAt : 0,
    };
  } catch {
    return createDefaultOnboardingState();
  }
}

export function saveOnboardingState(state: StoredOnboardingState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function clearOnboardingState(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
  } catch {}
}

export function detectOnboardingEnvironment(): OnboardingEnvironment {
  if (typeof window === "undefined") {
    return {
      isStandalone: false,
      platform: "desktop",
      isIosSafari: false,
      isIosNonSafari: false,
      isInAppBrowser: false,
      isChromiumInstallable: false,
      pushSupported: false,
      notificationPermission: "unsupported",
    };
  }

  const ua = window.navigator.userAgent || "";
  const nav = window.navigator as Navigator & { standalone?: boolean; maxTouchPoints?: number };
  const isStandalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)")?.matches) ||
    nav.standalone === true ||
    document.referrer.includes("android-app://");

  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (window.navigator.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  const isAndroid = /Android/i.test(ua);
  const platform: PlatformKind = isIos ? "ios" : isAndroid ? "android" : "desktop";

  const isInAppBrowser =
    /FBAN|FBAV|Instagram|WhatsApp|Line\/|Snapchat|MicroMessenger|wv\)/i.test(ua);

  const isIosNonSafari =
    platform === "ios" && /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo/i.test(ua);
  const isIosSafari = platform === "ios" && !isIosNonSafari && /Safari/i.test(ua);

  const isChromiumInstallable =
    !isIos && !isInAppBrowser && (/Chrome|Chromium|Edg|SamsungBrowser|OPR/i.test(ua) || "BeforeInstallPromptEvent" in window);

  const pushSupported =
    "Notification" in window && "serviceWorker" in navigator && "PushManager" in window;

  const notificationPermission: NotificationPermission | "unsupported" =
    pushSupported && typeof Notification !== "undefined" ? Notification.permission : "unsupported";

  return {
    isStandalone,
    platform,
    isIosSafari,
    isIosNonSafari,
    isInAppBrowser,
    isChromiumInstallable,
    pushSupported,
    notificationPermission,
  };
}

function isWithinReaskWindow(updatedAt: number, now: number): boolean {
  return updatedAt > 0 && now - updatedAt < ONBOARDING_REASK_MS;
}

/**
 * Pure state-machine resolver: derives the next OnboardingStep from live browser state + stored flags.
 */
export function resolveNextOnboardingStep(
  env: OnboardingEnvironment,
  stored: StoredOnboardingState,
  mode: OnboardingMode = ONBOARDING_MODE,
  now = Date.now()
): OnboardingStep {
  // 1. INSTALL STEP
  if (!env.isStandalone) {
    if (mode === "require") {
      // Auto-skip install in 'require' mode only if technically impossible (e.g. non-Chromium desktop / in-app / non-Safari iOS)
      const installTechnicallyPossible =
        !env.isInAppBrowser &&
        !env.isIosNonSafari &&
        (env.platform === "android" || env.isIosSafari || env.isChromiumInstallable);
      if (installTechnicallyPossible && stored.install !== "accepted") {
        return "install";
      }
    } else {
      const installDismissedRecently =
        stored.install === "dismissed" && isWithinReaskWindow(stored.installUpdatedAt, now);
      if (stored.install !== "accepted" && !installDismissedRecently) {
        return "install";
      }
    }
  }

  // 2. NOTIFICATIONS STEP
  if (env.notificationPermission === "granted") {
    return "login";
  }

  // On iOS outside standalone PWA, notifications cannot be requested natively
  if (env.platform === "ios" && !env.isStandalone) {
    if (mode === "require") {
      return "login";
    }
    const notifDismissedRecently =
      stored.notifications === "dismissed" && isWithinReaskWindow(stored.notificationsUpdatedAt, now);
    if (stored.notifications === "pending" && !notifDismissedRecently) {
      return "notifications";
    }
    return "login";
  }

  if (!env.pushSupported || env.notificationPermission === "unsupported") {
    if (mode === "require") {
      return "login";
    }
    if (stored.notifications === "pending") {
      return "notifications";
    }
    return "login";
  }

  if (env.notificationPermission === "denied") {
    if (mode === "require") {
      return "login";
    }
    if (stored.notifications === "pending") {
      return "notifications";
    }
    return "login";
  }

  // Permission is "default"
  if (mode === "require") {
    return "notifications";
  }

  const notifDismissedRecently =
    stored.notifications === "dismissed" && isWithinReaskWindow(stored.notificationsUpdatedAt, now);
  if (!notifDismissedRecently) {
    return "notifications";
  }

  return "login";
}
