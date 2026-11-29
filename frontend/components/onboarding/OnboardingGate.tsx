"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { Download, Bell, Share, CheckCircle2, X } from "lucide-react";

const ONBOARDING_STORAGE_KEY = "srt_onboarding_v1";
const PENDING_PUSH_KEY = "srt_pending_push_sub";

interface OnboardingState {
  install: "pending" | "accepted" | "dismissed" | "standalone";
  notifications: "pending" | "granted" | "denied" | "dismissed" | "unsupported";
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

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

function loadOnboardingState(): OnboardingState {
  try {
    const raw = localStorage.getItem(ONBOARDING_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OnboardingState>;
      return {
        install: parsed.install || "pending",
        notifications: parsed.notifications || "pending",
      };
    }
  } catch {}
  return { install: "pending", notifications: "pending" };
}

function saveOnboardingState(state: OnboardingState) {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

export default function OnboardingGate({
  onComplete,
}: {
  onComplete: () => void;
}) {
  const [step, setStep] = useState<"checking" | "install" | "notifications" | "done">("checking");
  const [isIos, setIsIos] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [permMessage, setPermMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const primaryBtnRef = useRef<HTMLButtonElement | null>(null);

  const finish = useCallback(() => {
    setStep("done");
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = navigator.userAgent || "";
    const ios = /iphone|ipad|ipod/i.test(ua);
    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsIos(ios);
    setIsStandalone(standalone);

    const handleBip = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handleBip);

    const state = loadOnboardingState();
    if (standalone && state.install === "pending") {
      state.install = "standalone";
      saveOnboardingState(state);
    }

    if (state.install !== "pending" && state.notifications !== "pending") {
      finish();
    } else if (state.install === "pending" && !standalone) {
      setStep("install");
    } else if (state.notifications === "pending") {
      setStep("notifications");
    } else {
      finish();
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBip);
    };
  }, [finish]);

  useEffect(() => {
    if (step === "install" || step === "notifications") {
      primaryBtnRef.current?.focus();
    }
  }, [step]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (step === "install") {
          handleSkipInstall();
        } else if (step === "notifications") {
          handleSkipNotifications();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const advanceFromInstall = (outcome: OnboardingState["install"]) => {
    const state = loadOnboardingState();
    state.install = outcome;
    saveOnboardingState(state);
    if (state.notifications === "pending") {
      setStep("notifications");
    } else {
      finish();
    }
  };

  const handleInstallClick = async () => {
    setBusy(true);
    try {
      if (deferredPrompt) {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        advanceFromInstall(choice.outcome === "accepted" ? "accepted" : "dismissed");
      } else {
        advanceFromInstall("dismissed");
      }
    } catch {
      advanceFromInstall("dismissed");
    } finally {
      setBusy(false);
    }
  };

  const handleSkipInstall = () => {
    advanceFromInstall("dismissed");
  };

  const handleAllowNotifications = async () => {
    setBusy(true);
    setPermMessage(null);
    const state = loadOnboardingState();
    try {
      if (typeof Notification === "undefined" || !("Notification" in window)) {
        state.notifications = "unsupported";
        saveOnboardingState(state);
        setPermMessage("Notifications are not supported in this browser.");
        finish();
        return;
      }

      const perm = await Notification.requestPermission();
      if (perm === "granted") {
        state.notifications = "granted";
        saveOnboardingState(state);

        // Prepare push subscription and queue it in localStorage until user logs in
        if ("serviceWorker" in navigator) {
          try {
            const reg = await Promise.race([
              navigator.serviceWorker
                .getRegistration("/")
                .then((r) => r || navigator.serviceWorker.register("/sw.js")),
              new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 3500)),
            ]);
            if (reg?.pushManager) {
              let sub = await reg.pushManager.getSubscription();
              if (!sub) {
                const keyRes = await fetch("/api/notifications/push/public-key").catch(() => null);
                const keyData = await keyRes?.json().catch(() => null);
                if (keyData?.publicKey) {
                  sub = await reg.pushManager
                    .subscribe({
                      userVisibleOnly: true,
                      applicationServerKey: urlBase64ToUint8Array(keyData.publicKey) as unknown as BufferSource,
                    })
                    .catch(() => null);
                }
              }
              if (sub) {
                localStorage.setItem(PENDING_PUSH_KEY, JSON.stringify(sub.toJSON()));
              }
            }
          } catch {}
        }
        finish();
      } else if (perm === "denied") {
        state.notifications = "denied";
        saveOnboardingState(state);
        setPermMessage("Notifications were blocked. You can re-enable them anytime in browser site settings.");
        setTimeout(() => finish(), 1200);
      } else {
        state.notifications = "dismissed";
        saveOnboardingState(state);
        finish();
      }
    } catch {
      state.notifications = "dismissed";
      saveOnboardingState(state);
      finish();
    } finally {
      setBusy(false);
    }
  };

  const handleSkipNotifications = () => {
    const state = loadOnboardingState();
    state.notifications = "dismissed";
    saveOnboardingState(state);
    finish();
  };

  if (step === "checking" || step === "done") {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "rgba(6, 10, 40, 0.88)",
        backdropFilter: "blur(10px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "1rem",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "420px",
          backgroundColor: "#ffffff",
          color: "#0f172a",
          borderRadius: "18px",
          padding: "1.5rem",
          boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
          position: "relative",
        }}
      >
        <button
          type="button"
          aria-label="Close onboarding step"
          onClick={step === "install" ? handleSkipInstall : handleSkipNotifications}
          style={{
            position: "absolute",
            top: "0.9rem",
            right: "0.9rem",
            background: "transparent",
            border: "none",
            color: "#64748b",
            cursor: "pointer",
            padding: "0.25rem",
          }}
        >
          <X size={20} />
        </button>

        {step === "install" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "0.75rem" }}>
              <div style={{ width: 42, height: 42, borderRadius: 12, background: "#eff6ff", display: "flex", alignItems: "center", justifyContent: "center", color: "#2563eb" }}>
                {isIos ? <Share size={22} /> : <Download size={22} />}
              </div>
              <div>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#2563eb", textTransform: "uppercase" }}>Step 1 of 2</div>
                <h2 id="onboarding-title" style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800 }}>
                  Install SRT School Portal
                </h2>
              </div>
            </div>

            {isIos ? (
              <div style={{ fontSize: "0.9rem", color: "#334155", lineHeight: 1.55, marginBottom: "1.25rem" }}>
                <p style={{ margin: "0 0 0.6rem" }}>
                  Install the app on your iPhone/iPad for instant access and push notifications:
                </p>
                <ol style={{ margin: 0, paddingLeft: "1.25rem" }}>
                  <li>Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.</li>
                  <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                  <li>Open <strong>SRT Portal</strong> from your Home Screen.</li>
                </ol>
              </div>
            ) : (
              <p style={{ fontSize: "0.9rem", color: "#334155", lineHeight: 1.55, margin: "0 0 1.25rem" }}>
                Install SRT Portal on your device for faster launch, offline support, and native-style notifications.
              </p>
            )}

            <div style={{ display: "flex", gap: "0.65rem", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={handleSkipInstall}
                disabled={busy}
                style={{
                  padding: "0.6rem 1rem",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Not now
              </button>
              <button
                ref={primaryBtnRef}
                type="button"
                onClick={isIos || !deferredPrompt ? handleSkipInstall : handleInstallClick}
                disabled={busy}
                style={{
                  padding: "0.6rem 1.15rem",
                  borderRadius: "10px",
                  border: "none",
                  background: "#2563eb",
                  color: "#ffffff",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {isIos || !deferredPrompt ? "Continue" : busy ? "Installing..." : "Install"}
              </button>
            </div>
          </div>
        )}

        {step === "notifications" && (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.65rem", marginBottom: "0.75rem" }}>
              <div style={{ width: 42, height: 42, borderRadius: 12, background: "#fef3c7", display: "flex", alignItems: "center", justifyContent: "center", color: "#d97706" }}>
                <Bell size={22} />
              </div>
              <div>
                <div style={{ fontSize: "0.75rem", fontWeight: 700, color: "#d97706", textTransform: "uppercase" }}>Step 2 of 2</div>
                <h2 id="onboarding-title" style={{ margin: 0, fontSize: "1.15rem", fontWeight: 800 }}>
                  Enable Instant Alerts
                </h2>
              </div>
            </div>

            {isIos && !isStandalone ? (
              <p style={{ fontSize: "0.9rem", color: "#334155", lineHeight: 1.55, margin: "0 0 1.25rem" }}>
                On iPhone/iPad, notifications require installing the app via <strong>Share → Add to Home Screen</strong> first. You can continue to sign in now and enable notifications from the installed app later.
              </p>
            ) : (
              <p style={{ fontSize: "0.9rem", color: "#334155", lineHeight: 1.55, margin: "0 0 1.25rem" }}>
                Receive real-time alerts for attendance, homework, bus updates, report cards, and teacher messages.
              </p>
            )}

            {permMessage && (
              <div style={{ fontSize: "0.82rem", color: "#1e40af", background: "#eff6ff", padding: "0.55rem 0.75rem", borderRadius: "8px", marginBottom: "1rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                <CheckCircle2 size={16} />
                <span>{permMessage}</span>
              </div>
            )}

            <div style={{ display: "flex", gap: "0.65rem", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={handleSkipNotifications}
                disabled={busy}
                style={{
                  padding: "0.6rem 1rem",
                  borderRadius: "10px",
                  border: "1px solid #cbd5e1",
                  background: "#ffffff",
                  color: "#334155",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {isIos && !isStandalone ? "Continue to Login" : "Not now"}
              </button>
              {!(isIos && !isStandalone) && (
                <button
                  ref={primaryBtnRef}
                  type="button"
                  onClick={handleAllowNotifications}
                  disabled={busy}
                  style={{
                    padding: "0.6rem 1.15rem",
                    borderRadius: "10px",
                    border: "none",
                    background: "#2563eb",
                    color: "#ffffff",
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {busy ? "Enabling..." : "Allow Notifications"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
