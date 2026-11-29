"use client";

import { useState, useEffect, useCallback } from "react";
import { Bell, BellOff, CheckCircle2, RotateCw, Send, Info } from "lucide-react";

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

export default function NotificationStatusCard({
  userId,
  userName = "User",
}: {
  userId: string;
  userName?: string;
  userRole?: string;
}) {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [userEnabled, setUserEnabled] = useState<boolean>(true);
  const [isIosNonPwa, setIsIosNonPwa] = useState<boolean>(false);
  const [isTogglingPref, setIsTogglingPref] = useState(false);
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const checkStatus = useCallback(() => {
    if (typeof window === "undefined") return;
    const ua = navigator.userAgent || "";
    const isIos = /iphone|ipad|ipod/i.test(ua);
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsIosNonPwa(isIos && !isStandalone);

    if (!("Notification" in window) || !("serviceWorker" in navigator)) {
      setPermission("unsupported");
      return;
    }
    setPermission(Notification.permission);
  }, []);

  useEffect(() => {
    checkStatus();
    fetch("/api/user/preferences")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.notificationsEnabled === "boolean") {
          setUserEnabled(d.notificationsEnabled);
        }
      })
      .catch(() => {});
  }, [checkStatus]);

  const syncSubscriptions = async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.getRegistration("/").then((r) => r || navigator.serviceWorker.register("/sw.js")),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 4000)),
      ]);
      if (!reg?.pushManager) return;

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
        const subJson = sub.toJSON();
        const p256dh = subJson.keys?.p256dh;
        const auth = subJson.keys?.auth;
        if (subJson.endpoint && p256dh && auth) {
          await fetch("/api/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId,
              endpoint: subJson.endpoint,
              keys: { p256dh, auth },
              platform: /android/i.test(navigator.userAgent)
                ? "ANDROID"
                : /iphone|ipad/i.test(navigator.userAgent)
                ? "IOS"
                : "WEB",
              userAgent: navigator.userAgent,
            }),
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn("[NotificationStatusCard] Sync note:", err);
    }
  };

  const handleToggleAccountNotifications = async () => {
    setIsTogglingPref(true);
    const nextValue = !userEnabled;
    try {
      let currentEndpoint: string | undefined;
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
        const sub = await reg?.pushManager?.getSubscription().catch(() => null);
        currentEndpoint = sub?.endpoint;
      }

      const res = await fetch("/api/user/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notificationsEnabled: nextValue, endpoint: currentEndpoint }),
      });
      if (res.ok) {
        setUserEnabled(nextValue);
        setFeedback(
          nextValue
            ? "Notifications enabled for your account and this device."
            : "Notifications paused for your account and this device."
        );
      } else {
        setFeedback("Could not update notification preference.");
      }
    } catch {
      setFeedback("Network error while updating preference.");
    } finally {
      setIsTogglingPref(false);
    }
  };

  const handleEnable = async () => {
    setIsSubscribing(true);
    setFeedback(null);
    try {
      if (isIosNonPwa) {
        setFeedback("On iPhone/iPad, tap Share → Add to Home Screen first, then open the installed app.");
        return;
      }
      if (typeof Notification === "undefined" || !("Notification" in window)) {
        setPermission("unsupported");
        setFeedback("This browser does not support web push notifications.");
        return;
      }
      const res = await Notification.requestPermission();
      setPermission(res);
      if (res === "granted") {
        await syncSubscriptions();
        setFeedback("Push notifications enabled on this device!");
      } else {
        setFeedback("Permission not granted. Check your browser site settings if blocked.");
      }
    } catch {
      setFeedback("Failed to request notification permission.");
    } finally {
      setIsSubscribing(false);
    }
  };

  const handleSendTest = async () => {
    setIsTesting(true);
    setFeedback(null);
    try {
      await syncSubscriptions();
      const res = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "🔔 SRT Portal Test Alert",
          message: `${userName}: Live notifications are active on this device!`,
          url: "/dashboard",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback(`Test notification delivered (${data.delivered || 1} device).`);
      } else {
        setFeedback(data?.error || "Could not deliver test notification.");
      }
    } catch {
      setFeedback("Network error while sending test notification.");
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div
      style={{
        padding: "1.1rem 1.25rem",
        borderRadius: "14px",
        border: "1px solid var(--border-color, #e2e8f0)",
        background: "var(--card-bg, #ffffff)",
        display: "flex",
        flexDirection: "column",
        gap: "0.85rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
          {permission === "granted" && userEnabled ? (
            <CheckCircle2 size={20} color="#16a34a" />
          ) : permission === "denied" || !userEnabled ? (
            <BellOff size={20} color="#dc2626" />
          ) : (
            <Bell size={20} color="#2563eb" />
          )}
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>Push Notifications</div>
            <div style={{ fontSize: "0.78rem", color: "var(--text-secondary, #64748b)" }}>
              Browser status: <strong>{permission}</strong> • Account alerts: <strong>{userEnabled ? "On" : "Off"}</strong>
            </div>
          </div>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={handleToggleAccountNotifications}
            disabled={isTogglingPref}
            style={{
              padding: "0.45rem 0.8rem",
              borderRadius: "8px",
              border: "1px solid var(--border-color, #cbd5e1)",
              background: userEnabled ? "#f1f5f9" : "#fee2e2",
              color: "#0f172a",
              fontSize: "0.8rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {isTogglingPref ? "Saving..." : userEnabled ? "Pause Alerts" : "Resume Alerts"}
          </button>

          {permission !== "granted" && permission !== "unsupported" && (
            <button
              type="button"
              onClick={handleEnable}
              disabled={isSubscribing}
              style={{
                padding: "0.45rem 0.85rem",
                borderRadius: "8px",
                border: "none",
                background: "#2563eb",
                color: "#ffffff",
                fontSize: "0.8rem",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {isSubscribing ? "Enabling..." : "Enable on This Device"}
            </button>
          )}

          <button
            type="button"
            onClick={handleSendTest}
            disabled={isTesting || permission === "unsupported"}
            style={{
              padding: "0.45rem 0.85rem",
              borderRadius: "8px",
              border: "none",
              background: "#0f172a",
              color: "#ffffff",
              fontSize: "0.8rem",
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem",
              cursor: "pointer",
            }}
          >
            {isTesting ? <RotateCw size={14} /> : <Send size={14} />}
            {isTesting ? "Sending..." : "Send Test Notification to Me"}
          </button>
        </div>
      </div>

      {isIosNonPwa && (
        <div style={{ fontSize: "0.8rem", color: "#92400e", background: "#fef3c7", padding: "0.55rem 0.75rem", borderRadius: "8px" }}>
          On iPhone/iPad (iOS 16.4+), push notifications only work after tapping <strong>Share → Add to Home Screen</strong> and opening the installed app.
        </div>
      )}

      {permission === "denied" && (
        <div style={{ fontSize: "0.8rem", color: "#991b1b", background: "#fef2f2", padding: "0.55rem 0.75rem", borderRadius: "8px" }}>
          Notifications are blocked by your browser. Click the <strong>lock / tune icon</strong> next to the URL bar → <strong>Notifications → Allow</strong>, then reload.
        </div>
      )}

      {permission === "unsupported" && (
        <div style={{ fontSize: "0.8rem", color: "#475569", background: "#f8fafc", padding: "0.55rem 0.75rem", borderRadius: "8px" }}>
          This browser or context does not support Web Push notifications. Try Chrome, Edge, Firefox, or Safari 16+ (installed PWA on iOS).
        </div>
      )}

      {feedback && (
        <div role="status" style={{ fontSize: "0.82rem", fontWeight: 600, color: "#1e40af" }}>
          {feedback}
        </div>
      )}

      <div style={{ fontSize: "0.75rem", color: "var(--text-secondary, #64748b)", display: "flex", alignItems: "center", gap: "0.4rem" }}>
        <Info size={14} style={{ flexShrink: 0 }} />
        <span>
          Note: Device Silent Mode or Do Not Disturb (DND) is controlled by your operating system and cannot be overridden by any web or mobile app.
        </span>
      </div>
    </div>
  );
}
