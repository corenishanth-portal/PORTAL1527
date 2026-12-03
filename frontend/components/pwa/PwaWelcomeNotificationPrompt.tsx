"use client";

import { useState, useEffect, useCallback } from "react";
import { usePathname } from "next/navigation";
import { Capacitor } from "@capacitor/core";
import {
  Bell,
  CheckCircle2,
  Loader2,
  X,
  AlertTriangle,
  Share2,
  PlusSquare,
  Smartphone,
  RefreshCw,
} from "lucide-react";
import styles from "./PwaWelcomeNotificationPrompt.module.css";

function uint8ArrayToUrlBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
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

export default function PwaWelcomeNotificationPrompt() {
  const pathname = usePathname() || "/";
  const [isOpen, setIsOpen] = useState(false);
  const [showFloatingPill, setShowFloatingPill] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [loading, setLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Platform Detection
  const [isIOS, setIsIOS] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [browserName, setBrowserName] = useState<string>("Browser");

  const isAuthPortalPath =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/staff") ||
    pathname.startsWith("/parent") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/notifications") ||
    pathname.startsWith("/settings");

  const syncGrantedSubscription = useCallback(async (ua: string, iosDevice: boolean, bName: string) => {
    try {
      if (Capacitor.isNativePlatform()) {
        const { PushNotifications } = await import("@capacitor/push-notifications");
        const perm = await PushNotifications.checkPermissions();
        if (perm.receive === "granted") {
          await PushNotifications.register();
        }
        return;
      }

      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();

      const keyRes = await fetch("/api/notifications/push/public-key").catch(() => null);
      const keyData = await keyRes?.json().catch(() => null);
      const serverPublicKey = typeof keyData?.publicKey === "string" ? keyData.publicKey.trim() : "";

      if (sub && serverPublicKey && sub.options?.applicationServerKey) {
        try {
          const currentSubKey = uint8ArrayToUrlBase64(sub.options.applicationServerKey);
          if (currentSubKey !== serverPublicKey) {
            await sub.unsubscribe().catch(() => {});
            sub = null;
          }
        } catch {}
      }

      if (!sub && serverPublicKey) {
        const convertedKey = urlBase64ToUint8Array(serverPublicKey);
        sub = await reg.pushManager
          .subscribe({
            userVisibleOnly: true,
            applicationServerKey: convertedKey as unknown as BufferSource,
          })
          .catch(() => null);
      }

      if (sub) {
        const subJson = sub.toJSON();
        if (subJson.endpoint && subJson.keys?.p256dh && subJson.keys?.auth) {
          const payload = {
            endpoint: subJson.endpoint,
            token: subJson.endpoint,
            keys: subJson.keys,
            userAgent: ua,
            platform: iosDevice ? "IOS" : /Android/i.test(ua) ? "ANDROID" : "WEB",
            browser: bName,
            deviceName: `${bName} on ${iosDevice ? "iPhone" : /Android/i.test(ua) ? "Android" : "Desktop"}`,
          };
          await Promise.allSettled([
            fetch("/api/push/register", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }),
            fetch("/api/notifications/push/subscribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            }),
          ]);
        }
      }
    } catch {}
  }, []);

  // Check notification permission and platform capabilities on mount and route transitions
  useEffect(() => {
    if (typeof window === "undefined") return;

    const ua = navigator.userAgent;
    const iosDevice = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true ||
      Capacitor.isNativePlatform();

    setIsIOS(iosDevice);
    setIsStandalone(standalone);

    let detectedBrowser = "Browser";
    if (/Edg/i.test(ua)) detectedBrowser = "Edge";
    else if (/Chrome/i.test(ua)) detectedBrowser = "Chrome";
    else if (/Safari/i.test(ua)) detectedBrowser = "Safari";
    else if (/Firefox/i.test(ua)) detectedBrowser = "Firefox";
    setBrowserName(detectedBrowser);

    // Listen for custom trigger from login, settings, or install flow
    const handleOpenFromEvent = () => {
      setErrorMsg(null);
      setIsOpen(true);
      setShowFloatingPill(false);
    };
    window.addEventListener("open-notification-prompt", handleOpenFromEvent);

    // iOS Safari outside standalone mode: Notification API is unsupported by Apple
    if (iosDevice && !standalone) {
      setPermission("unsupported");
      const dismissUntil = parseInt(localStorage.getItem("srt_ios_install_prompt_dismiss") || "0", 10);
      if (isAuthPortalPath && Date.now() > dismissUntil && sessionStorage.getItem("srt_notif_session_dismissed") !== "true") {
        const timer = setTimeout(() => setIsOpen(true), 1800);
        return () => {
          clearTimeout(timer);
          window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
        };
      }
      return () => window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
    }

    if (!Capacitor.isNativePlatform() && (!("Notification" in window) || !("serviceWorker" in navigator))) {
      setPermission("unsupported");
      return () => window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
    }

    const currentPerm: NotificationPermission =
      typeof Notification !== "undefined" ? Notification.permission : "default";
    setPermission(currentPerm);

    // If permission already granted (including after reinstall): verify & repair device subscription silently
    if (currentPerm === "granted") {
      setIsOpen(false);
      setShowFloatingPill(false);
      if (isAuthPortalPath) {
        void syncGrantedSubscription(ua, iosDevice, detectedBrowser);
      }
      return () => window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
    }

    // Only auto-prompt on authenticated portal routes so login/install flows don't collide
    if (!isAuthPortalPath) {
      return () => window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
    }

    const sessionDismissed = sessionStorage.getItem("srt_notif_session_dismissed") === "true";
    if (sessionDismissed) {
      setShowFloatingPill(true);
      return () => window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
    }

    let cancelled = false;
    const evaluatePrompt = async () => {
      let hasActiveSub = false;
      try {
        if ("serviceWorker" in navigator && "PushManager" in window) {
          const reg = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
          ]);
          if (reg?.pushManager) {
            hasActiveSub = Boolean(await reg.pushManager.getSubscription().catch(() => null));
          }
        }
      } catch {}

      if (cancelled) return;

      const dismissUntil = parseInt(localStorage.getItem("srt_notif_dismiss_until") || "0", 10);
      // Reinstall / fresh standalone launch with no active push subscription bypasses old browser cooldown
      const shouldBypassCooldown = standalone && !hasActiveSub && currentPerm === "default";

      if (shouldBypassCooldown || Date.now() >= dismissUntil) {
        setIsOpen(true);
        setShowFloatingPill(false);
      } else {
        setShowFloatingPill(true);
      }
    };

    const timer = setTimeout(() => {
      void evaluatePrompt();
    }, 1100);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      window.removeEventListener("open-notification-prompt", handleOpenFromEvent);
    };
  }, [isAuthPortalPath, pathname, syncGrantedSubscription]);

  const handleDismiss = () => {
    try {
      sessionStorage.setItem("srt_notif_session_dismissed", "true");
      if (isIOS && !isStandalone) {
        localStorage.setItem("srt_ios_install_prompt_dismiss", String(Date.now() + 24 * 60 * 60 * 1000));
      } else {
        localStorage.setItem("srt_notif_dismiss_until", String(Date.now() + 24 * 60 * 60 * 1000));
      }
    } catch {}
    setIsOpen(false);
    setShowFloatingPill(true);
  };

  const handleOpenPrompt = () => {
    setErrorMsg(null);
    setIsOpen(true);
    setShowFloatingPill(false);
  };

  const handleCheckAgain = async () => {
    if (typeof Notification !== "undefined") {
      setPermission(Notification.permission);
      if (Notification.permission === "granted") {
        await handleEnableNotifications();
      }
    }
  };

  const handleEnableNotifications = async () => {
    setErrorMsg(null);
    setLoading(true);

    try {
      // 1. Request user permission
      const requestedPerm = await Notification.requestPermission();
      setPermission(requestedPerm);

      if (requestedPerm !== "granted") {
        setLoading(false);
        setErrorMsg(
          requestedPerm === "denied"
            ? "Notifications are blocked. Please tap the lock/tune icon in your address bar and change Notifications to 'Allow'."
            : "Notification permission was not granted."
        );
        return;
      }

      // 2. Register / retrieve active Service Worker
      let registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      }
      await navigator.serviceWorker.ready;

      // 3. Fetch VAPID Public Key from canonical endpoint
      const keyRes = await fetch("/api/notifications/push/public-key");
      const keyData = await keyRes.json();
      const vapidPublicKey = keyData?.publicKey || "BBIHzbc-DVhlpPB_plCE0gUMpCSsHiqA1Y5FVyP-ax6p0HWnFZILFISth4FYfyAp0gywswCBxz4GfDnXm_c-Agk";

      // 4. Subscribe with PushManager
      const convertedKey = urlBase64ToUint8Array(vapidPublicKey);
      let subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        try {
          await subscription.unsubscribe();
        } catch {}
      }

      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedKey as unknown as BufferSource,
      });

      // 5. Send subscription to backend API to register device
      const rawSub = subscription.toJSON();
      let p256dh = rawSub.keys?.p256dh;
      let auth = rawSub.keys?.auth;

      if ((!p256dh || !auth) && subscription.getKey) {
        try {
          const rawKey = subscription.getKey("p256dh");
          if (rawKey) {
            p256dh = btoa(String.fromCharCode(...new Uint8Array(rawKey)))
              .replace(/\+/g, "-")
              .replace(/\//g, "_")
              .replace(/=+$/, "");
          }
          const rawAuth = subscription.getKey("auth");
          if (rawAuth) {
            auth = btoa(String.fromCharCode(...new Uint8Array(rawAuth)))
              .replace(/\+/g, "-")
              .replace(/\//g, "_")
              .replace(/=+$/, "");
          }
        } catch {}
      }

      const payload = {
        endpoint: subscription.endpoint,
        keys: { p256dh, auth },
        userAgent: navigator.userAgent,
        platform: isIOS ? "iOS" : /Android/i.test(navigator.userAgent) ? "Android" : "Web",
        browser: browserName,
        deviceName: `${browserName} on ${isIOS ? "iPhone" : /Android/i.test(navigator.userAgent) ? "Android" : "Desktop"}`,
      };

      const [sub1, sub2] = await Promise.all([
        fetch("/api/notifications/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }).catch(() => null),
        fetch("/api/push/register", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payload,
            token: subscription.endpoint,
          }),
        }).catch(() => null),
      ]);

      if (!sub1?.ok && !sub2?.ok) {
        throw new Error("Could not register device with notification server. Please try again.");
      }

      // 6. Send immediate test confirmation push to this device
      fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "🔔 Notifications Enabled!",
          message: "You will now receive instant messages, attendance updates, and announcements.",
        }),
      }).catch(() => {});

      window.dispatchEvent(new CustomEvent("srt-push-registered"));

      setIsSuccess(true);
      setLoading(false);
      setShowFloatingPill(false);

      // Auto-close after showing success
      setTimeout(() => {
        setIsOpen(false);
      }, 2200);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error enabling notifications.";
      console.error("[PwaWelcome] Enable push error:", err);
      setErrorMsg(msg);
      setLoading(false);
    }
  };

  // If already granted, don't show prompt
  if (permission === "granted") {
    return null;
  }

  return (
    <>
      {/* Floating Action Pill */}
      {showFloatingPill && !isOpen && (
        <button
          type="button"
          className={styles.floatingEnablePill}
          onClick={handleOpenPrompt}
          aria-label="Enable notifications"
        >
          <Bell size={18} />
          <span>Enable Notifications</span>
        </button>
      )}

      {/* Main Notification Prompt Modal */}
      {isOpen && (
        <div
          className={styles.backdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="welcome-notif-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleDismiss();
          }}
        >
          <div className={styles.modal}>
            {/* Top Close (X) Button */}
            <button
              type="button"
              className={styles.topCloseBtn}
              onClick={handleDismiss}
              aria-label="Close"
              title="Close"
            >
              <X size={18} />
            </button>

            {/* Circular Bell Icon */}
            <div className={styles.iconContainer}>
              <div className={styles.iconOuterRing}>
                <div className={styles.iconInnerCircle}>
                  <Bell size={24} className={styles.bellIcon} />
                </div>
              </div>
            </div>

            {/* Content Area */}
            <div className={styles.contentArea}>
              <h3 id="welcome-notif-title" className={styles.title}>
                {isIOS && !isStandalone ? "Enable iPhone Notifications" : "Enable Notifications"}
              </h3>
              <p className={styles.desc}>
                {isIOS && !isStandalone
                  ? "To receive push notifications on iPhone / iPad, Apple requires adding the portal to your Home Screen first."
                  : "Stay updated with important announcements, messages, alerts and updates from SRT."}
              </p>

              {/* iOS Safari Step-by-Step Instructions */}
              {isIOS && !isStandalone && (
                <div style={{
                  backgroundColor: "rgba(99, 102, 241, 0.08)",
                  borderRadius: "12px",
                  padding: "12px 14px",
                  margin: "12px 0",
                  textAlign: "left",
                  fontSize: "0.82rem",
                  lineHeight: 1.5,
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  color: "var(--foreground, #1e293b)",
                }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Share2 size={16} color="#6366f1" style={{ flexShrink: 0 }} />
                    <span><strong>1.</strong> Tap the <strong>Share</strong> button at the bottom of Safari.</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <PlusSquare size={16} color="#6366f1" style={{ flexShrink: 0 }} />
                    <span><strong>2.</strong> Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <Smartphone size={16} color="#6366f1" style={{ flexShrink: 0 }} />
                    <span><strong>3.</strong> Open <strong>SRT Portal</strong> from your Home Screen to enable alerts!</span>
                  </div>
                </div>
              )}

              {/* Denied Alert with instructions */}
              {permission === "denied" && (
                <div className={styles.deniedAlert}>
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <div>
                    <div style={{ fontWeight: 600 }}>Notifications are blocked in {browserName}</div>
                    <div style={{ fontSize: "0.78rem", marginTop: "2px", opacity: 0.9 }}>
                      Tap the lock or tune icon in your address bar, set Notifications to <strong>Allow</strong>, then tap Check Again below.
                    </div>
                  </div>
                </div>
              )}

              {isSuccess ? (
                <div className={styles.successCard}>
                  <CheckCircle2 size={18} color="#059669" />
                  <span>Notifications enabled successfully!</span>
                </div>
              ) : errorMsg ? (
                <div className={styles.errorText}>
                  {errorMsg}
                </div>
              ) : null}
            </div>

            {/* Actions */}
            {!isSuccess && (
              <div className={styles.actions}>
                {isIOS && !isStandalone ? (
                  <button
                    type="button"
                    className={styles.enableBtn}
                    onClick={handleDismiss}
                  >
                    <span>Got it, I'll add to Home Screen</span>
                  </button>
                ) : permission === "denied" ? (
                  <button
                    type="button"
                    className={styles.enableBtn}
                    onClick={handleCheckAgain}
                  >
                    <RefreshCw size={16} />
                    <span>Check again</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.enableBtn}
                    onClick={handleEnableNotifications}
                    disabled={loading}
                  >
                    {loading ? (
                      <>
                        <Loader2 size={18} className="animate-spin" />
                        <span>Enabling...</span>
                      </>
                    ) : (
                      <span>Enable Notifications</span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDismiss}
                  style={{
                    marginTop: "0.5rem",
                    width: "100%",
                    padding: "0.6rem 1rem",
                    borderRadius: "10px",
                    border: "1px solid var(--border-color, #e2e8f0)",
                    background: "transparent",
                    color: "var(--text-secondary, #64748b)",
                    fontSize: "0.88rem",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Not Now
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
