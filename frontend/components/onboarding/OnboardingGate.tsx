"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { Download, Bell, Share, CheckCircle2, Smartphone, AlertCircle, ExternalLink } from "lucide-react";
import SrtLogo from "@/frontend/components/ui/SrtLogo";
import {
  ONBOARDING_MODE,
  PENDING_PUSH_STORAGE_KEY,
  type OnboardingEnvironment,
  type OnboardingStep,
  type StoredOnboardingState,
  detectOnboardingEnvironment,
  loadOnboardingState,
  resolveNextOnboardingStep,
  saveOnboardingState,
} from "@/frontend/lib/onboarding/onboardingConfig";
import {
  clearDeferredInstallPrompt,
  getDeferredInstallPrompt,
  isAppInstalledFlag,
  subscribeInstallPrompt,
} from "@/frontend/lib/pwa/installPromptStore";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function OnboardingGate({
  onComplete,
}: {
  onComplete: () => void;
}) {
  const [step, setStep] = useState<OnboardingStep>("checking");
  const [env, setEnv] = useState<OnboardingEnvironment | null>(null);
  const [hasInstallPrompt, setHasInstallPrompt] = useState(false);
  const [preparingInstall, setPreparingInstall] = useState(false);
  const [postInstallNotice, setPostInstallNotice] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const modalRef = useRef<HTMLDivElement | null>(null);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const completedRef = useRef(false);

  const completeOnce = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setStep("login");
    onComplete();
  }, [onComplete]);

  const reevaluateStep = useCallback(
    (overrideState?: StoredOnboardingState) => {
      const currentEnv = detectOnboardingEnvironment();
      setEnv(currentEnv);

      const stored = overrideState || loadOnboardingState();
      let dirty = false;

      if (currentEnv.isStandalone && stored.install !== "standalone" && stored.install !== "accepted") {
        stored.install = "standalone";
        stored.installUpdatedAt = Date.now();
        dirty = true;
      }

      if (currentEnv.notificationPermission === "granted" && stored.notifications !== "granted") {
        stored.notifications = "granted";
        stored.notificationsUpdatedAt = Date.now();
        dirty = true;
      }

      if (dirty) {
        saveOnboardingState(stored);
      }

      const next = resolveNextOnboardingStep(currentEnv, stored, ONBOARDING_MODE);
      if (next === "login") {
        completeOnce();
      } else {
        setStep(next);
      }
    },
    [completeOnce]
  );

  // Initial synchronous evaluation + subscribe to shared install prompt & permission changes
  useEffect(() => {
    if (typeof window === "undefined") return;

    const syncPrompt = () => {
      setHasInstallPrompt(Boolean(getDeferredInstallPrompt()));
      if (isAppInstalledFlag()) {
        const state = loadOnboardingState();
        state.install = "accepted";
        state.installUpdatedAt = Date.now();
        saveOnboardingState(state);
        reevaluateStep(state);
      }
    };

    const unsubscribePrompt = subscribeInstallPrompt(syncPrompt);
    syncPrompt();
    reevaluateStep();

    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => reevaluateStep();

    if ("permissions" in navigator && typeof navigator.permissions.query === "function") {
      navigator.permissions
        .query({ name: "notifications" as PermissionName })
        .then((status) => {
          permStatus = status;
          status.addEventListener("change", handlePermChange);
        })
        .catch(() => {});
    }

    return () => {
      unsubscribePrompt();
      if (permStatus) {
        permStatus.removeEventListener("change", handlePermChange);
      }
    };
  }, [reevaluateStep]);

  // "Preparing install..." for up to 3s when Chromium beforeinstallprompt hasn't fired yet
  useEffect(() => {
    if (step !== "install" || !env || env.isStandalone || env.platform === "ios" || env.isInAppBrowser) {
      setPreparingInstall(false);
      return;
    }
    if (hasInstallPrompt) {
      setPreparingInstall(false);
      return;
    }

    setPreparingInstall(true);
    const timer = window.setTimeout(() => {
      setPreparingInstall(false);
    }, 3000);

    return () => window.clearTimeout(timer);
  }, [step, env, hasInstallPrompt]);

  // Focus trap + Escape blocker (cannot dismiss via Escape in must-answer or require mode)
  useEffect(() => {
    if (step !== "install" && step !== "notifications") return;

    const focusTimer = window.setTimeout(() => {
      primaryBtnRef.current?.focus();
    }, 40);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "Tab" && modalRef.current) {
        const focusable = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [step]);

  const handleInstallApp = async () => {
    const promptEvent = getDeferredInstallPrompt();
    if (!promptEvent) {
      setStatusNote(
        env?.platform === "android"
          ? "Open your browser menu (⋮) and tap 'Install app' or 'Add to Home screen'."
          : "Use your browser's address-bar Install icon or browser menu -> 'Install SRT Portal'."
      );
      return;
    }

    setBusy(true);
    setStatusNote(null);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      clearDeferredInstallPrompt();

      const state = loadOnboardingState();
      if (choice.outcome === "accepted") {
        state.install = "accepted";
        state.installUpdatedAt = Date.now();
        saveOnboardingState(state);
        setPostInstallNotice("App installed! Open SRT Portal from your Home Screen or launcher anytime.");
        window.setTimeout(() => {
          setPostInstallNotice(null);
          reevaluateStep(state);
        }, 900);
      } else {
        setStatusNote("Install was cancelled. Tap 'Install app' to retry or 'Not now' to continue.");
      }
    } catch {
      setStatusNote("Could not open the install prompt. Use your browser menu to install.");
    } finally {
      setBusy(false);
    }
  };

  const handleInstallConfirmedOrDismissed = (answer: "accepted" | "dismissed") => {
    const state = loadOnboardingState();
    state.install = answer;
    state.installUpdatedAt = Date.now();
    saveOnboardingState(state);
    setStatusNote(null);
    setPostInstallNotice(null);
    reevaluateStep(state);
  };

  const registerPendingPushSubscription = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    try {
      const reg =
        (await navigator.serviceWorker.getRegistration("/")) ||
        (await navigator.serviceWorker.register("/sw.js"));
      const readyReg = reg || (await navigator.serviceWorker.ready);
      if (!readyReg?.pushManager) return;

      let sub = await readyReg.pushManager.getSubscription();
      if (!sub) {
        const keyRes = await fetch("/api/notifications/push/public-key").catch(() => null);
        const keyData = await keyRes?.json().catch(() => null);
        if (keyData?.publicKey) {
          sub = await readyReg.pushManager
            .subscribe({
              userVisibleOnly: true,
              applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as unknown as BufferSource,
            })
            .catch(() => null);
        }
      }

      if (sub) {
        const raw = sub.toJSON();
        if (raw.endpoint && raw.keys?.p256dh && raw.keys?.auth) {
          window.localStorage.setItem(
            PENDING_PUSH_STORAGE_KEY,
            JSON.stringify({
              endpoint: raw.endpoint,
              keys: { p256dh: raw.keys.p256dh, auth: raw.keys.auth },
              platform: env?.platform === "ios" ? "IOS" : env?.platform === "android" ? "ANDROID" : "WEB",
              userAgent: navigator.userAgent,
              savedAt: Date.now(),
            })
          );
        }
      }
    } catch {
      // Never block login flow on push token fetch failure
    }
  };

  const handleEnableNotifications = async () => {
    if (!env?.pushSupported || typeof Notification === "undefined") {
      const state = loadOnboardingState();
      state.notifications = "unsupported";
      state.notificationsUpdatedAt = Date.now();
      saveOnboardingState(state);
      reevaluateStep(state);
      return;
    }

    setBusy(true);
    setStatusNote(null);
    try {
      // Request permission strictly from this user button tap
      const perm = await Notification.requestPermission();
      const state = loadOnboardingState();
      state.notificationsUpdatedAt = Date.now();

      if (perm === "granted") {
        state.notifications = "granted";
        saveOnboardingState(state);
        void registerPendingPushSubscription();
        reevaluateStep(state);
      } else if (perm === "denied") {
        state.notifications = "denied";
        saveOnboardingState(state);
        setStatusNote("Notifications are blocked in browser settings. You can re-enable them via the site lock icon anytime.");
      } else {
        state.notifications = "dismissed";
        saveOnboardingState(state);
        if (ONBOARDING_MODE === "require") {
          setStatusNote("Notifications are required in strict mode. Please allow notifications to continue.");
        } else {
          reevaluateStep(state);
        }
      }
    } catch {
      setStatusNote("Unable to request notification permission right now.");
    } finally {
      setBusy(false);
    }
  };

  const handleNotificationsAnswered = (answer: "dismissed" | "denied" | "unsupported") => {
    const state = loadOnboardingState();
    state.notifications = answer;
    state.notificationsUpdatedAt = Date.now();
    saveOnboardingState(state);
    setStatusNote(null);
    reevaluateStep(state);
  };

  if (step === "login") return null;

  if (step === "checking" || !env) {
    return (
      <div
        aria-busy="true"
        aria-label="Preparing SRT Portal login"
        style={{
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "1.5rem",
          background: "var(--bg-primary, #060a28)",
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: "420px",
            height: "320px",
            borderRadius: "20px",
            background: "var(--card-bg, rgba(15, 23, 42, 0.85))",
            border: "1px solid var(--border-color, rgba(255,255,255,0.12))",
          }}
        />
      </div>
    );
  }

  const isIosNotInstalledForPush = env.platform === "ios" && !env.isStandalone;
  const canDismissInCurrentMode = ONBOARDING_MODE !== "require";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "rgba(6, 10, 40, 0.82)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
        paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))",
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        style={{
          width: "100%",
          maxWidth: "440px",
          background: "var(--card-bg, #0f172a)",
          color: "var(--text-primary, #f8fafc)",
          border: "1px solid var(--border-color, rgba(255,255,255,0.14))",
          borderRadius: "20px",
          padding: "1.5rem",
          boxShadow: "0 24px 60px rgba(0, 0, 0, 0.55)",
          boxSizing: "border-box",
          maxHeight: "90dvh",
          overflowY: "auto",
        }}
      >
        {/* Header with SRT Logo and Progress Indicator */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.65rem" }}>
            <SrtLogo size={38} alt="SRT Universal School" />
            <div>
              <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#60a5fa", letterSpacing: "0.04em", textTransform: "uppercase" }}>
                {step === "install" ? "Step 1 of 2" : "Step 2 of 2"}
              </div>
              <div style={{ fontSize: "0.85rem", fontWeight: 600, opacity: 0.9 }}>
                SRT Universal School Portal
              </div>
            </div>
          </div>
          <div style={{ display: "flex", gap: "0.35rem" }} aria-hidden="true">
            <span style={{ width: "22px", height: "6px", borderRadius: "999px", background: "#3b82f6" }} />
            <span
              style={{
                width: "22px",
                height: "6px",
                borderRadius: "999px",
                background: step === "notifications" ? "#3b82f6" : "rgba(148, 163, 184, 0.35)",
              }}
            />
          </div>
        </div>

        {/* STEP 1: INSTALL */}
        {step === "install" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "0.5rem" }}>
              <Download size={22} color="#3b82f6" />
              <h2 id="onboarding-title" style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>
                Install SRT School App
              </h2>
            </div>

            <p style={{ margin: "0 0 0.75rem 0", fontSize: "0.86rem", color: "var(--text-secondary, #cbd5e1)", lineHeight: 1.5 }}>
              Why we ask: Installing gives you instant one-tap launch from your home screen, offline shell access, and reliable school notifications.
            </p>

            {env.isInAppBrowser ? (
              <div
                style={{
                  padding: "0.9rem",
                  borderRadius: "12px",
                  background: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  fontSize: "0.85rem",
                  lineHeight: 1.5,
                  marginBottom: "1rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700, marginBottom: "0.35rem" }}>
                  <ExternalLink size={16} /> Open in System Browser
                </div>
                You opened this link inside an in-app browser (such as WhatsApp, Instagram, or Facebook). Tap the menu icon and choose{" "}
                <strong>Open in {env.platform === "ios" ? "Safari" : "Chrome / Browser"}</strong> to install and receive notifications.
              </div>
            ) : env.isIosNonSafari ? (
              <div
                style={{
                  padding: "0.9rem",
                  borderRadius: "12px",
                  background: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  fontSize: "0.85rem",
                  lineHeight: 1.5,
                  marginBottom: "1rem",
                }}
              >
                <strong>Use Safari on iPhone/iPad:</strong> Copy this link and open it in <strong>Safari</strong>, then tap{" "}
                <strong>Share -&gt; Add to Home Screen</strong>. Notifications on iOS work only from the Safari Home Screen app.
              </div>
            ) : env.platform === "ios" ? (
              <div
                style={{
                  padding: "0.9rem",
                  borderRadius: "12px",
                  background: "rgba(59, 130, 246, 0.1)",
                  border: "1px solid rgba(59, 130, 246, 0.3)",
                  fontSize: "0.85rem",
                  lineHeight: 1.55,
                  marginBottom: "1rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700, marginBottom: "0.45rem" }}>
                  <Share size={16} color="#60a5fa" /> Add to Home Screen (iPhone / iPad)
                </div>
                <ol style={{ margin: 0, paddingLeft: "1.2rem" }}>
                  <li>
                    Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                  </li>
                  <li>
                    Scroll down and tap <strong>Add to Home Screen</strong>.
                  </li>
                  <li>Open <strong>SRT Portal</strong> from your Home Screen to enable notifications and sign in.</li>
                </ol>
              </div>
            ) : (
              <div
                style={{
                  padding: "0.85rem",
                  borderRadius: "12px",
                  background: "rgba(59, 130, 246, 0.08)",
                  border: "1px solid rgba(59, 130, 246, 0.25)",
                  fontSize: "0.84rem",
                  lineHeight: 1.5,
                  marginBottom: "1rem",
                }}
              >
                {hasInstallPrompt ? (
                  <span style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                    <Smartphone size={16} color="#60a5fa" /> Ready to install directly on your device.
                  </span>
                ) : preparingInstall ? (
                  <span>Preparing install... checking browser install prompt.</span>
                ) : (
                  <span>
                    If your browser does not show the automatic install dialog, open your browser menu (<strong>⋮</strong>) and choose{" "}
                    <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                  </span>
                )}
              </div>
            )}

            {postInstallNotice && (
              <div
                role="status"
                style={{
                  padding: "0.75rem",
                  borderRadius: "10px",
                  background: "rgba(16, 185, 129, 0.14)",
                  border: "1px solid rgba(16, 185, 129, 0.4)",
                  fontSize: "0.84rem",
                  marginBottom: "0.85rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.45rem",
                }}
              >
                <CheckCircle2 size={16} color="#10b981" /> {postInstallNotice}
              </div>
            )}

            {statusNote && (
              <div style={{ fontSize: "0.82rem", color: "#fbbf24", marginBottom: "0.85rem" }}>
                {statusNote}
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", justifyContent: "flex-end" }}>
              {canDismissInCurrentMode && (
                <button
                  type="button"
                  onClick={() => handleInstallConfirmedOrDismissed("dismissed")}
                  disabled={busy}
                  style={{
                    padding: "0.6rem 1rem",
                    borderRadius: "10px",
                    border: "1px solid var(--border-color, rgba(255,255,255,0.2))",
                    background: "transparent",
                    color: "var(--text-primary, #f8fafc)",
                    fontSize: "0.88rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Not now
                </button>
              )}

              {env.platform === "ios" ? (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => handleInstallConfirmedOrDismissed("accepted")}
                  style={{
                    padding: "0.6rem 1.15rem",
                    borderRadius: "10px",
                    border: "none",
                    background: "#2563eb",
                    color: "#ffffff",
                    fontSize: "0.88rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  I added it
                </button>
              ) : (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={handleInstallApp}
                  disabled={busy}
                  style={{
                    padding: "0.6rem 1.15rem",
                    borderRadius: "10px",
                    border: "none",
                    background: "#2563eb",
                    color: "#ffffff",
                    fontSize: "0.88rem",
                    fontWeight: 700,
                    cursor: busy ? "wait" : "pointer",
                  }}
                >
                  {busy ? "Opening..." : "Install app"}
                </button>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: NOTIFICATIONS */}
        {step === "notifications" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", marginBottom: "0.5rem" }}>
              <Bell size={22} color="#3b82f6" />
              <h2 id="onboarding-title" style={{ margin: 0, fontSize: "1.2rem", fontWeight: 700 }}>
                Enable School Notifications
              </h2>
            </div>

            <p style={{ margin: "0 0 0.85rem 0", fontSize: "0.86rem", color: "var(--text-secondary, #cbd5e1)", lineHeight: 1.5 }}>
              Why we ask: Receive instant attendance alerts, direct teacher/parent messages, bus updates, and urgent school announcements.
            </p>

            {isIosNotInstalledForPush ? (
              <div
                style={{
                  padding: "0.9rem",
                  borderRadius: "12px",
                  background: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.35)",
                  fontSize: "0.85rem",
                  lineHeight: 1.5,
                  marginBottom: "1rem",
                }}
              >
                <strong>Install first to enable notifications:</strong> On iPhone/iPad (iOS 16.4+), push notifications only work when you open{" "}
                <strong>SRT Portal</strong> from your Home Screen.
              </div>
            ) : !env.pushSupported || env.notificationPermission === "unsupported" ? (
              <div
                style={{
                  padding: "0.9rem",
                  borderRadius: "12px",
                  background: "rgba(148, 163, 184, 0.14)",
                  border: "1px solid rgba(148, 163, 184, 0.3)",
                  fontSize: "0.85rem",
                  lineHeight: 1.5,
                  marginBottom: "1rem",
                }}
              >
                Push notifications are not supported in this browser. You can still sign in and view all updates inside the portal.
              </div>
            ) : env.notificationPermission === "denied" ? (
              <div
                style={{
                  padding: "0.9rem",
                  borderRadius: "12px",
                  background: "rgba(239, 68, 68, 0.12)",
                  border: "1px solid rgba(239, 68, 68, 0.35)",
                  fontSize: "0.85rem",
                  lineHeight: 1.5,
                  marginBottom: "1rem",
                }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", fontWeight: 700, marginBottom: "0.3rem" }}>
                  <AlertCircle size={16} color="#ef4444" /> Notifications Blocked
                </div>
                To enable alerts: click the lock / site-settings icon in your browser address bar, set <strong>Notifications</strong> to{" "}
                <strong>Allow</strong>, and reload.
              </div>
            ) : null}

            {statusNote && (
              <div style={{ fontSize: "0.82rem", color: "#fbbf24", marginBottom: "0.85rem" }}>
                {statusNote}
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", justifyContent: "flex-end" }}>
              {isIosNotInstalledForPush ? (
                <>
                  {canDismissInCurrentMode && (
                    <button
                      type="button"
                      onClick={() => handleNotificationsAnswered("dismissed")}
                      style={{
                        padding: "0.6rem 1rem",
                        borderRadius: "10px",
                        border: "1px solid var(--border-color, rgba(255,255,255,0.2))",
                        background: "transparent",
                        color: "var(--text-primary, #f8fafc)",
                        fontSize: "0.88rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Not now
                    </button>
                  )}
                  <button
                    ref={primaryBtnRef}
                    type="button"
                    onClick={() => setStep("install")}
                    style={{
                      padding: "0.6rem 1.15rem",
                      borderRadius: "10px",
                      border: "none",
                      background: "#2563eb",
                      color: "#ffffff",
                      fontSize: "0.88rem",
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    Back to Install Guide
                  </button>
                </>
              ) : !env.pushSupported || env.notificationPermission === "unsupported" ? (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => handleNotificationsAnswered("unsupported")}
                  style={{
                    padding: "0.6rem 1.15rem",
                    borderRadius: "10px",
                    border: "none",
                    background: "#2563eb",
                    color: "#ffffff",
                    fontSize: "0.88rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Continue
                </button>
              ) : env.notificationPermission === "denied" ? (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={() => handleNotificationsAnswered("denied")}
                  style={{
                    padding: "0.6rem 1.15rem",
                    borderRadius: "10px",
                    border: "none",
                    background: "#2563eb",
                    color: "#ffffff",
                    fontSize: "0.88rem",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Continue
                </button>
              ) : (
                <>
                  {canDismissInCurrentMode && (
                    <button
                      type="button"
                      onClick={() => handleNotificationsAnswered("dismissed")}
                      disabled={busy}
                      style={{
                        padding: "0.6rem 1rem",
                        borderRadius: "10px",
                        border: "1px solid var(--border-color, rgba(255,255,255,0.2))",
                        background: "transparent",
                        color: "var(--text-primary, #f8fafc)",
                        fontSize: "0.88rem",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Not now
                    </button>
                  )}
                  <button
                    ref={primaryBtnRef}
                    type="button"
                    onClick={handleEnableNotifications}
                    disabled={busy}
                    style={{
                      padding: "0.6rem 1.15rem",
                      borderRadius: "10px",
                      border: "none",
                      background: "#2563eb",
                      color: "#ffffff",
                      fontSize: "0.88rem",
                      fontWeight: 700,
                      cursor: busy ? "wait" : "pointer",
                    }}
                  >
                    {busy ? "Enabling..." : "Enable notifications"}
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
