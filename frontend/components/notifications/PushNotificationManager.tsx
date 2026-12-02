"use client";

import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { Bell, ShieldCheck, AlertCircle, Smartphone, Trash2, CheckCircle2 } from "lucide-react";
import styles from "./PushNotificationManager.module.css";
import {
  getUserNotificationPreferencesAction,
  updateUserNotificationPreferencesAction,
  deleteUserPushSubscriptionAction,
  UserNotificationPreferences,
} from "@/backend/api/actions/notifications/preferencesActions";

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

export default function PushNotificationManager() {
  const { data: session } = useSession();
  const isAdmin =
    session?.user?.role === "ADMIN" || session?.user?.role === "SUPER_ADMIN";
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [showInstallReminder, setShowInstallReminder] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testStatus, setTestStatus] = useState<string | null>(null);

  const [preferences, setPreferences] = useState<UserNotificationPreferences>({
    enabled: true,
    general: true,
    account: true,
    alerts: true,
    academic: true,
    admin: true,
    maintenance: true,
  });

  const [subscriptions, setSubscriptions] = useState<
    Array<{ id: string; deviceName: string | null; createdAt: Date }>
  >([]);

  // Check current browser subscription status
  const checkCurrentSubscription = useCallback(async () => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPermission("unsupported");
      return;
    }

    setPermission(Notification.permission);

    try {
      const registration = await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.getSubscription();
      setIsSubscribed(!!sub);
    } catch (err) {
      console.warn("[Push] Error checking subscription:", err);
    }
  }, []);

  // Load preferences and device list
  const loadData = useCallback(async () => {
    const res = await getUserNotificationPreferencesAction();
    if (res && res.preferences) {
      setPreferences(res.preferences);
    }
    if (res && res.subscriptions) {
      setSubscriptions(
        res.subscriptions.map((s) => ({
          ...s,
          createdAt: new Date(s.createdAt),
        }))
      );
    }
  }, []);

  useEffect(() => {
    checkCurrentSubscription();
    loadData();
    try {
      const standalone =
        window.matchMedia?.("(display-mode: standalone)")?.matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      const raw = window.localStorage.getItem("srt_onboarding_v2");
      const parsed = raw ? JSON.parse(raw) : null;
      if (!standalone && parsed?.install === "dismissed") {
        setShowInstallReminder(true);
      }
    } catch {}
  }, [checkCurrentSubscription, loadData]);

  // Request browser permission and register push
  const handleEnablePush = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      alert("Push notifications are not supported by this browser.");
      return;
    }

    setLoading(true);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);

      if (perm !== "granted") {
        setLoading(false);
        return;
      }

      // 1. Get VAPID public key
      const keyRes = await fetch("/api/notifications/push/public-key");
      const { publicKey } = await keyRes.json();
      if (!publicKey) {
        throw new Error("Missing public VAPID key");
      }

      // 2. Ensure service worker is ready
      const registration = await navigator.serviceWorker.ready;

      // 3. Subscribe with PushManager
      const applicationServerKey = urlBase64ToUint8Array(publicKey);
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
      });

      // 4. Send subscription JSON to backend
      const subJson = subscription.toJSON();
      const deviceName = `${navigator.userAgent.includes("Mobile") ? "Mobile" : "Desktop"} Browser`;

      await fetch("/api/notifications/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: subJson.keys,
          userAgent: navigator.userAgent,
          deviceName,
        }),
      });

      setIsSubscribed(true);
      await loadData();
    } catch (err) {
      console.error("[Push] Enable error:", err);
      alert("Failed to enable notifications. Please check browser permissions.");
    } finally {
      setLoading(false);
    }
  };

  // Unsubscribe this device
  const handleDisablePush = async () => {
    setLoading(true);
    try {
      const registration = await navigator.serviceWorker.ready;
      const sub = await registration.pushManager.getSubscription();
      if (sub) {
        const endpoint = sub.endpoint;
        await sub.unsubscribe();
        await fetch("/api/notifications/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
        });
      }
      setIsSubscribed(false);
      await loadData();
    } catch (err) {
      console.error("[Push] Disable error:", err);
    } finally {
      setLoading(false);
    }
  };

  // Toggle category preference or Master ON/OFF with true unsubscribe & rollback
  const handleTogglePreference = async (key: keyof UserNotificationPreferences) => {
    const updatedValue = !preferences[key];

    // Master Switch Special Handling
    if (key === "enabled") {
      if (!updatedValue) {
        // User is turning Master OFF: True client & server unsubscribe
        const prevPrefs = { ...preferences };
        setPreferences({ ...preferences, enabled: false });
        setLoading(true);
        try {
          if (typeof window !== "undefined" && "serviceWorker" in navigator) {
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.getSubscription();
            if (sub) {
              const endpoint = sub.endpoint;
              await sub.unsubscribe().catch(() => {});
              await Promise.allSettled([
                fetch("/api/push/unsubscribe", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ endpoint }),
                }),
                fetch("/api/notifications/push/unsubscribe", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ endpoint }),
                }),
              ]);
            }
          }
          setIsSubscribed(false);
          await updateUserNotificationPreferencesAction({ enabled: false });
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("notification-preference-changed", {
                detail: { enabled: false },
              })
            );
          }
          await loadData();
        } catch (err) {
          console.error("[Push] Error turning off:", err);
          setPreferences(prevPrefs);
        } finally {
          setLoading(false);
        }
        return;
      } else {
        // User is turning Master ON: Check browser permission first
        if (typeof window !== "undefined" && "Notification" in window) {
          if (Notification.permission === "denied") {
            alert(
              "Notifications are blocked by your browser settings. Please click the site settings/lock icon in your browser address bar and set Notifications to 'Allow'."
            );
            return;
          }
        }
        setPreferences({ ...preferences, enabled: true });
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("notification-preference-changed", {
              detail: { enabled: true },
            })
          );
        }
        await updateUserNotificationPreferencesAction({ enabled: true });
        await handleEnablePush();
        return;
      }
    }

    // Category switch
    const newPrefs = { ...preferences, [key]: updatedValue };
    setPreferences(newPrefs);
    try {
      await updateUserNotificationPreferencesAction({ [key]: updatedValue });
    } catch (err) {
      console.error("[Preferences] Error updating category:", err);
      setPreferences(preferences); // Rollback on failure
    }
  };

  // Remove specific registered device
  const handleRemoveDevice = async (subId: string) => {
    await deleteUserPushSubscriptionAction(subId);
    setSubscriptions((prev) => prev.filter((s) => s.id !== subId));
  };

  // Test server-to-device push notification with active self-healing
  const handleSendTest = async () => {
    setTestStatus("Sending server push to device...");
    try {
      if (!("Notification" in window) || Notification.permission !== "granted") {
        setTestStatus("Please enable notifications first.");
        setTimeout(() => setTestStatus(null), 4000);
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let sub = await registration.pushManager.getSubscription();

      // If no local subscription, subscribe fresh now
      if (!sub) {
        setTestStatus("Connecting push service with device...");
        const keyRes = await fetch("/api/notifications/push/public-key");
        const keyData = await keyRes.json();
        if (keyData?.publicKey) {
          const keyArr = urlBase64ToUint8Array(keyData.publicKey);
          sub = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyArr as unknown as BufferSource,
          });
          const raw = sub.toJSON();
          await fetch("/api/notifications/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              endpoint: sub.endpoint,
              keys: raw.keys,
              userAgent: navigator.userAgent,
            }),
          });
        }
      }

      let res = await fetch("/api/notifications/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub?.endpoint || null }),
      });

      let data = await res.json().catch(() => null);

      // Self-heal: If FCM reports 410 Gone / expired, renew the subscription automatically
      if (res.status === 410 || data?.expired) {
        setTestStatus("Refreshing expired FCM registration with Google...");
        try {
          if (sub) await sub.unsubscribe();
        } catch {}

        const keyRes = await fetch("/api/notifications/push/public-key");
        const keyData = await keyRes.json();
        if (keyData?.publicKey) {
          const keyArr = urlBase64ToUint8Array(keyData.publicKey);
          sub = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyArr as unknown as BufferSource,
          });
          const raw = sub.toJSON();
          await fetch("/api/notifications/push/subscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              endpoint: sub.endpoint,
              keys: raw.keys,
              userAgent: navigator.userAgent,
            }),
          });

          // Re-send test push to the brand new valid endpoint
          res = await fetch("/api/notifications/push/test", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ endpoint: sub.endpoint }),
          });
          data = await res.json().catch(() => null);
        }
      }

      if (res.ok && data?.success) {
        setTestStatus("High-urgency push dispatched to your device!");
        setIsSubscribed(true);
        await loadData();
      } else {
        setTestStatus(data?.error || "Push delivery failed.");
      }
      setTimeout(() => setTestStatus(null), 5000);
    } catch (err) {
      console.error("[Push Test Error]", err);
      setTestStatus("Error sending test push.");
      setTimeout(() => setTestStatus(null), 5000);
    }
  };

  return (
    <div className={styles.container}>
      {showInstallReminder && (
        <div
          style={{
            marginBottom: "0.75rem",
            padding: "0.85rem 1rem",
            borderRadius: "12px",
            border: "1px solid rgba(59, 130, 246, 0.35)",
            background: "rgba(59, 130, 246, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.75rem",
            flexWrap: "wrap",
            fontSize: "0.84rem",
          }}
        >
          <span>
            Install <strong>SRT Portal</strong> to your Home Screen for one-tap launch and reliable OS notifications.
          </span>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("open-install-prompt"))}
            style={{
              padding: "0.4rem 0.8rem",
              borderRadius: "8px",
              border: "none",
              background: "#2563eb",
              color: "#ffffff",
              fontSize: "0.78rem",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Install App
          </button>
        </div>
      )}
      {/* 1. Device Push Status Card */}
      <div className={styles.card}>
        <div className={styles.headerRow}>
          <div className={styles.titleArea}>
            <div className={styles.iconWrapper}>
              <Bell size={20} />
            </div>
            <div>
              <h3 className={styles.heading}>Device Push Notifications</h3>
              <p className={styles.subHeading}>
                Receive real-time alerts in your phone and desktop notification center
              </p>
            </div>
          </div>
          {isSubscribed && permission === "granted" && (
            <span className={styles.statusActive}>
              <CheckCircle2 size={14} /> Active
            </span>
          )}
        </div>

        {permission === "denied" && (
          <div className={styles.deniedAlert}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
              <AlertCircle size={16} /> Notification Permissions Blocked
            </div>
            <p style={{ marginTop: 4 }}>
              Your browser is currently blocking notifications for Nipo Portal. To enable:
              click the padlock/site settings icon next to the address bar, find <strong>Notifications</strong>, and set it to <strong>Allow</strong>.
            </p>
          </div>
        )}

        {permission === "unsupported" && (
          <div className={styles.deniedAlert}>
            Web Push notifications are unavailable in this browser context. On iPhone/iPad (iOS 16.4+), tap <strong>Share -&gt; Add to Home Screen</strong> and open the installed app to receive notifications. On desktop/Android, use modern Chrome, Edge, or Firefox.
          </div>
        )}

        <p style={{ marginTop: 10, fontSize: "0.78rem", color: "var(--text-secondary)", lineHeight: 1.45 }}>
          Permission status: <strong>{permission}</strong>. Note: Operating systems do not allow any web or mobile app to override Silent Mode or Do Not Disturb; high-priority alerts maximize lock-screen visibility and sound only when your device settings permit.
        </p>

        {permission === "default" && (
          <div className={styles.banner}>
            <div className={styles.bannerText}>
              Enable push notifications to get instantaneous alerts for important school announcements, exam updates, attendance, and administrative notices even when the portal is closed.
            </div>
            <button
              type="button"
              className={styles.enableButton}
              onClick={handleEnablePush}
              disabled={loading}
            >
              <Bell size={16} />
              {loading ? "Enabling..." : "Enable Push Notifications"}
            </button>
          </div>
        )}

        {permission === "granted" && (
          <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
            <p className={styles.bannerText}>
              {isSubscribed
                ? "This device is registered to receive instant operating-system notifications."
                : "Permission is granted, but push subscription is inactive on this device."}
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              {isSubscribed ? (
                <button
                  type="button"
                  className={styles.removeBtn}
                  onClick={handleDisablePush}
                  disabled={loading}
                >
                  Unsubscribe This Device
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.enableButton}
                  onClick={handleEnablePush}
                  disabled={loading}
                >
                  <Bell size={16} /> Subscribe Device
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleSendTest}
                  className={styles.enableButton}
                  style={{ background: "rgba(255, 255, 255, 0.1)", border: "1px solid rgba(255, 255, 255, 0.15)" }}
                >
                  Send Test Push
                </button>
              )}
              {testStatus && (
                <span style={{ fontSize: "0.82rem", color: "#60a5fa" }}>
                  {testStatus}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 2. Notification Category Preferences */}
      <div className={styles.card}>
        <div className={styles.headerRow}>
          <div className={styles.titleArea}>
            <div className={styles.iconWrapper} style={{ background: "rgba(16, 185, 129, 0.15)", color: "#10b981" }}>
              <ShieldCheck size={20} />
            </div>
            <div>
              <h3 className={styles.heading}>Notification Category Preferences</h3>
              <p className={styles.subHeading}>Choose the types of alerts you want to receive</p>
            </div>
          </div>
        </div>

        <div className={styles.categoriesGrid}>
          {/* Master Toggle */}
          <div className={styles.categoryItem} style={{ gridColumn: "1 / -1", background: "rgba(37, 99, 235, 0.08)", borderColor: "rgba(37, 99, 235, 0.2)" }}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName} style={{ fontSize: "0.95rem" }}>All Notifications</span>
              <span className={styles.categoryDesc}>Master switch to pause or resume all notifications</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.enabled}
                checked={preferences.enabled}
                onChange={() => handleTogglePreference("enabled")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>

          {/* General Announcements */}
          <div className={styles.categoryItem}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName}>General Announcements</span>
              <span className={styles.categoryDesc}>School programs, events, and notices</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.general}
                disabled={!preferences.enabled}
                checked={preferences.general}
                onChange={() => handleTogglePreference("general")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>

          {/* Account Updates */}
          <div className={styles.categoryItem}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName}>Account Updates</span>
              <span className={styles.categoryDesc}>Security, password, and session changes</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.account}
                disabled={!preferences.enabled}
                checked={preferences.account}
                onChange={() => handleTogglePreference("account")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>

          {/* Important Alerts */}
          <div className={styles.categoryItem}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName}>Important Alerts</span>
              <span className={styles.categoryDesc}>High priority emergency notifications</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.alerts}
                disabled={!preferences.enabled}
                checked={preferences.alerts}
                onChange={() => handleTogglePreference("alerts")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>

          {/* Academic Updates */}
          <div className={styles.categoryItem}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName}>Academic Updates</span>
              <span className={styles.categoryDesc}>Exams, marks, homework, and attendance</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.academic}
                disabled={!preferences.enabled}
                checked={preferences.academic}
                onChange={() => handleTogglePreference("academic")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>

          {/* Administrative Messages */}
          <div className={styles.categoryItem}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName}>Administrative Messages</span>
              <span className={styles.categoryDesc}>Circulars, teacher/parent correspondence</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.admin}
                disabled={!preferences.enabled}
                checked={preferences.admin}
                onChange={() => handleTogglePreference("admin")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>

          {/* System Maintenance */}
          <div className={styles.categoryItem}>
            <div className={styles.categoryInfo}>
              <span className={styles.categoryName}>System Maintenance</span>
              <span className={styles.categoryDesc}>Scheduled maintenance and system health</span>
            </div>
            <label className={styles.switch}>
              <input
                type="checkbox"
                role="switch"
                aria-checked={preferences.maintenance}
                disabled={!preferences.enabled}
                checked={preferences.maintenance}
                onChange={() => handleTogglePreference("maintenance")}
              />
              <span className={styles.slider}></span>
            </label>
          </div>
        </div>
      </div>

      {/* 3. Registered Devices List */}
      {subscriptions.length > 0 && (
        <div className={styles.card}>
          <div className={styles.headerRow}>
            <div className={styles.titleArea}>
              <div className={styles.iconWrapper} style={{ background: "rgba(168, 85, 247, 0.15)", color: "#a855f7" }}>
                <Smartphone size={20} />
              </div>
              <div>
                <h3 className={styles.heading}>Registered Devices ({subscriptions.length})</h3>
                <p className={styles.subHeading}>Devices receiving notifications for your account</p>
              </div>
            </div>
          </div>

          <div className={styles.devicesList}>
            {subscriptions.map((sub) => (
              <div key={sub.id} className={styles.deviceItem}>
                <div className={styles.deviceInfo}>
                  <span className={styles.deviceName}>{sub.deviceName || "Web Device"}</span>
                  <span className={styles.deviceDate}>
                    Registered on {sub.createdAt.toLocaleDateString()}
                  </span>
                </div>
                <button
                  type="button"
                  className={styles.removeBtn}
                  onClick={() => handleRemoveDevice(sub.id)}
                >
                  <Trash2 size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} />
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

