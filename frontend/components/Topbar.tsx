"use client";

import styles from "./Topbar.module.css";
import { usePathname, useRouter } from "next/navigation";
import ThemeToggle from "./ThemeToggle";
import { Bell, Send, CheckCircle2, AlertCircle, AlertTriangle } from "lucide-react";
import { useEffect, useState, useCallback, useRef } from "react";
import { setAppBadgeCount, clearAppBadgeCount } from "@/frontend/lib/pwa/badgeManager";
import RoleSwitcher from "@/frontend/components/auth/RoleSwitcher";
import { getUserInitials, formatDisplayName } from "@/frontend/lib/initials";
import {
  getUnreadNotificationStats,
  subscribeToUnreadStats,
  resetUnreadStatsLocally,
  updateUnreadStatsLocally,
  type UnreadStats,
} from "@/frontend/lib/notifications/unreadCountPoller";

// Matches the key used in NotificationPopupModal
const CLEARED_KEY = "srt_portal_notif_cleared_v1";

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

export default function Topbar({
  user,
}: {
  user: { id?: string | null; name?: string | null; role?: string | null };
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [showRedDot, setShowRedDot] = useState(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [hasBusAlert, setHasBusAlert] = useState<boolean>(false);
  const [isTestingPush, setIsTestingPush] = useState<boolean>(false);
  const isTestingPushRef = useRef<boolean>(false);
  const [testPushSuccess, setTestPushSuccess] = useState<boolean>(false);
  const [showPushModal, setShowPushModal] = useState<boolean>(false);
  const [broadcastAudience, setBroadcastAudience] = useState<"all" | "teachers" | "parents" | "staff" | "class">("all");
  const [broadcastClassId, setBroadcastClassId] = useState<string>("");
  const [broadcastClasses, setBroadcastClasses] = useState<Array<{ id: string; name: string; section: string }>>([]);
  const [broadcastPreview, setBroadcastPreview] = useState<{ userCount: number; deviceCount: number } | null>(null);
  const [loadingBroadcastPreview, setLoadingBroadcastPreview] = useState<boolean>(false);
  const [isBroadcastingAll, setIsBroadcastingAll] = useState<boolean>(false);
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "warning" | "error";
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (
    message: string,
    type: "success" | "warning" | "error",
    durationMs = 4000,
    action?: { label: string; onClick: () => void }
  ) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, type, action });
    toastTimerRef.current = setTimeout(() => setToast(null), durationMs);
  };

  const handleEnablePushAndRetry = async () => {
    setToast(null);
    const perm =
      typeof Notification !== "undefined" && typeof Notification.requestPermission === "function"
        ? await Notification.requestPermission()
        : "default";
    const granted = perm === "granted";
    if (!granted) {
      if (typeof Notification !== "undefined" && Notification.permission === "denied") {
        showToast(
          "Notifications are blocked in browser settings. Click the lock icon near the URL to allow them.",
          "warning",
          6000
        );
      } else {
        showToast("Please allow browser notifications to receive alerts on this device.", "warning", 4500);
      }
      return;
    }
    await handleTestLockScreenNotification();
  };

  const handleTestLockScreenNotification = async () => {
    if (isTestingPushRef.current) return;
    isTestingPushRef.current = true;
    setIsTestingPush(true);
    try {
      // Ensure current device has permission & OneSignal opt-in + external_id before server dispatch
      if (typeof window !== "undefined" && "serviceWorker" in navigator) {
        try {
          if (typeof Notification !== "undefined" && Notification.permission === "denied") {
            showToast(
              "Notifications are blocked in browser settings. Click the lock icon near the URL to allow them.",
              "warning",
              6000
            );
            return;
          }

          const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
            Promise.race([
              promise,
              new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
            ]);

          let granted = typeof Notification !== "undefined" && Notification.permission === "granted";
          if (!granted && typeof Notification !== "undefined" && Notification.permission !== "denied") {
            const perm = await withTimeout(Notification.requestPermission(), 4000, "default" as NotificationPermission);
            granted = perm === "granted";
          }

          if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
            showToast("Please allow browser notifications to receive alerts on this device.", "warning", 4000);
            return;
          }

          let reg = await withTimeout(
            navigator.serviceWorker.getRegistration("/").then((r) => r || navigator.serviceWorker.register("/sw.js")),
            4000,
            undefined
          );
          if (!reg) {
            reg = await withTimeout(navigator.serviceWorker.ready, 3000, undefined);
          }
          if (reg?.pushManager) {
            let sub = await reg.pushManager.getSubscription();
            const keyRes = await fetch("/api/notifications/push/public-key").catch(() => null);
            const keyData = await keyRes?.json().catch(() => null);
            const serverPublicKey = typeof keyData?.publicKey === "string" ? keyData.publicKey.trim() : "";

            if (sub && serverPublicKey && sub.options?.applicationServerKey) {
              try {
                const bytes = new Uint8Array(sub.options.applicationServerKey);
                let binary = "";
                for (let i = 0; i < bytes.byteLength; i++) {
                  binary += String.fromCharCode(bytes[i]);
                }
                const currentSubKey = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
                if (currentSubKey !== serverPublicKey) {
                  await sub.unsubscribe().catch(() => {});
                  sub = null;
                }
              } catch {}
            }

            if (!sub && serverPublicKey) {
              const keyArr = urlBase64ToUint8Array(serverPublicKey);
              sub = await reg.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: keyArr as unknown as BufferSource,
              }).catch(() => null);
            }

            if (sub) {
              const subJson = sub.toJSON();
              let p256dh = subJson.keys?.p256dh;
              let auth = subJson.keys?.auth;

              if ((!p256dh || !auth) && sub.getKey) {
                try {
                  const rawKey = sub.getKey("p256dh");
                  if (rawKey) {
                    p256dh = btoa(String.fromCharCode(...new Uint8Array(rawKey)))
                      .replace(/\+/g, "-")
                      .replace(/\//g, "_")
                      .replace(/=+$/, "");
                  }
                  const rawAuth = sub.getKey("auth");
                  if (rawAuth) {
                    auth = btoa(String.fromCharCode(...new Uint8Array(rawAuth)))
                      .replace(/\+/g, "-")
                      .replace(/\//g, "_")
                      .replace(/=+$/, "");
                  }
                } catch {}
              }

              if (subJson.endpoint && p256dh && auth) {
                await fetch("/api/push/subscribe", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    endpoint: subJson.endpoint,
                    keys: { p256dh, auth },
                    platform: /android/i.test(navigator.userAgent) ? "ANDROID" : /iphone|ipad/i.test(navigator.userAgent) ? "IOS" : "WEB",
                    userAgent: navigator.userAgent,
                  }),
                }).catch(() => {});
              }
            }
          }
        } catch (err) {
          console.warn("[Topbar] Push registration warning:", err);
        }
      }

      // Generate a unique idempotency key per click; server dispatches ONE notification strictly to this admin
      const idempotencyKey =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 12000);
      const res = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          title: "🔔 SRT Portal Alert",
          message: `${user.name || "Administrator"}: Test push alert is active on your device!`,
          url: "/dashboard",
          broadcast: false,
          idempotencyKey,
        }),
      }).finally(() => clearTimeout(timeoutId));
      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success && (data.delivered ?? 0) >= 1) {
        setTestPushSuccess(true);
        showToast(`Test notification sent (${data.delivered} device${data.delivered > 1 ? "s" : ""}).`, "success", 3500);
        setTimeout(() => setTestPushSuccess(false), 2500);
      } else if (data?.code === "NO_ACTIVE_SUBSCRIPTION") {
        showToast(
          data.error || "No active device registered for this account. Enable notifications on this device.",
          "warning",
          7000,
          { label: "Enable Notifications", onClick: handleEnablePushAndRetry }
        );
      } else {
        showToast(data?.error || data?.message || "Could not send test notification.", "error", 5500);
      }
    } catch {
      showToast("Network error while sending test notification.", "error", 4000);
    } finally {
      isTestingPushRef.current = false;
      setIsTestingPush(false);
    }
  };

  const fetchBroadcastPreview = async (
    audience: "all" | "teachers" | "parents" | "staff" | "class",
    classId?: string,
    includeClasses = false
  ) => {
    setLoadingBroadcastPreview(true);
    try {
      const params = new URLSearchParams({ audience });
      if (audience === "class" && classId) params.set("classId", classId);
      if (includeClasses) params.set("includeClasses", "1");

      const res = await fetch(`/api/admin/push/broadcast-test?${params.toString()}`);
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setBroadcastPreview({
          userCount: data.userCount ?? 0,
          deviceCount: data.deviceCount ?? 0,
        });
        if (Array.isArray(data.classes)) {
          setBroadcastClasses(data.classes);
          if (!classId && data.classes.length > 0) {
            setBroadcastClassId(data.classes[0].id);
          }
        }
      } else {
        setBroadcastPreview(null);
      }
    } catch {
      setBroadcastPreview(null);
    } finally {
      setLoadingBroadcastPreview(false);
    }
  };

  const openAdminPushModal = async () => {
    setShowPushModal(true);
    await fetchBroadcastPreview(broadcastAudience, broadcastClassId, broadcastClasses.length === 0);
  };

  const handleBroadcastTestToAll = async () => {
    if (isBroadcastingAll) return;
    setIsBroadcastingAll(true);
    try {
      const res = await fetch("/api/admin/push/broadcast-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audience: broadcastAudience,
          classId: broadcastAudience === "class" ? broadcastClassId : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data?.error || "Failed to queue broadcast test push.", "error", 5500);
        return;
      }

      setShowPushModal(false);

      if (data.status === "completed") {
        setTestPushSuccess((data.delivered ?? 0) > 0);
        showToast(
          `Broadcast done: ${data.delivered ?? 0} delivered, ${data.failed ?? 0} failed, ${data.removedTokens ?? 0} invalid removed (${data.durationMs ?? 0}ms).`,
          (data.failed ?? 0) > 0 && (data.delivered ?? 0) === 0 ? "warning" : "success",
          6500
        );
        setTimeout(() => setTestPushSuccess(false), 2500);
        return;
      }

      showToast(
        `Broadcast queued for ${data.totalUsers ?? 0} user(s) / ${data.totalDevices ?? 0} device(s)...`,
        "success",
        3000
      );

      if (data.jobId) {
        const started = Date.now();
        const pollJob = async () => {
          if (Date.now() - started > 15000) return;
          const jobRes = await fetch(`/api/admin/push/broadcast-test?jobId=${encodeURIComponent(data.jobId)}`);
          const job = await jobRes.json().catch(() => null);
          if (job?.status === "completed") {
            setTestPushSuccess(true);
            showToast(
              `Broadcast done: ${job.delivered} delivered, ${job.failed} failed, ${job.removedTokens} invalid removed (${job.durationMs}ms).`,
              job.failed > 0 && job.delivered === 0 ? "warning" : "success",
              6500
            );
            setTimeout(() => setTestPushSuccess(false), 2500);
            return;
          }
          if (job?.status === "failed") {
            showToast(job?.error || "Broadcast delivery failed.", "error", 5500);
            return;
          }
          setTimeout(pollJob, 800);
        };
        setTimeout(pollJob, 600);
      }
    } catch {
      showToast("Network error while sending broadcast test push.", "error", 4500);
    } finally {
      setIsBroadcastingAll(false);
    }
  };

  // Shared unread notification listener via singleton deduplicator
  useEffect(() => {
    const unsubscribe = subscribeToUnreadStats((stats: UnreadStats) => {
      setUnreadCount(stats.unreadCount);
      setHasBusAlert(stats.hasBusAlert);
      setShowRedDot(stats.unreadCount > 0 || stats.hasBusAlert);
      setAppBadgeCount(stats.unreadCount).catch(() => {});
    });

    // Defer initial unread fetch briefly so dashboard shell & primary data paint first
    const initialTimer = setTimeout(() => {
      getUnreadNotificationStats(false).then((stats) => {
        if (stats) {
          setUnreadCount(stats.unreadCount);
          setHasBusAlert(stats.hasBusAlert);
          setShowRedDot(stats.unreadCount > 0 || stats.hasBusAlert);
          setAppBadgeCount(stats.unreadCount).catch(() => {});
        }
      });
    }, 650);

    const interval = setInterval(() => {
      if (!document.hidden) {
        getUnreadNotificationStats();
      }
    }, 60000); // 60s shared polling interval

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        getUnreadNotificationStats();
      }
    };

    const handleWindowFocus = () => {
      if (!document.hidden) {
        getUnreadNotificationStats(false);
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleWindowFocus);

    // Listen for notification-cleared event
    const handleCleared = () => {
      setShowRedDot(false);
      setUnreadCount(0);
      setHasBusAlert(false);
      resetUnreadStatsLocally();
      clearAppBadgeCount().catch(() => {});
    };

    // Listen for incremental/direct count change events
    const handleCountChanged = (e: Event) => {
      const customEvent = e as CustomEvent<{ unreadCount?: number; delta?: number }>;
      if (typeof customEvent.detail?.unreadCount === "number") {
        const c = Math.max(0, customEvent.detail.unreadCount);
        updateUnreadStatsLocally(c);
      } else if (typeof customEvent.detail?.delta === "number") {
        setUnreadCount((prev) => {
          const next = Math.max(0, prev + customEvent.detail.delta!);
          updateUnreadStatsLocally(next);
          return next;
        });
      }
    };

    // Listen for ServiceWorker badge changes (when push arrives in background)
    const handleSwMessage = (e: MessageEvent) => {
      if (e.data && e.data.type === "APP_BADGE_CHANGED") {
        const count = typeof e.data.count === "number" ? e.data.count : 0;
        if (count >= 0) {
          updateUnreadStatsLocally(count);
        } else if (count === -1) {
          // Midnight refresh signal: recheck notifications
          getUnreadNotificationStats(true);
        }
      }
    };

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    window.addEventListener("notifications-cleared", handleCleared);
    window.addEventListener("notification-count-changed", handleCountChanged);

    return () => {
      unsubscribe();
      clearTimeout(initialTimer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("notifications-cleared", handleCleared);
      window.removeEventListener("notification-count-changed", handleCountChanged);
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, []);

  return (
    <header className={styles.topbar}>
      <div className={styles.leftSection}></div>
      <div className={styles.userInfo}>
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent("open-notification-popup"));
          }}
          title={hasBusAlert ? "Urgent Bus Transit Alert! View Notifications" : "View Notifications"}
          aria-label="View Notifications"
          style={{
            background: hasBusAlert ? "rgba(239, 68, 68, 0.15)" : "var(--card-bg, #ffffff)",
            border: hasBusAlert ? "1.5px solid #ef4444" : "1px solid var(--border-color)",
            borderRadius: "50%",
            width: "38px",
            height: "38px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            color: hasBusAlert ? "#ef4444" : "#f59e0b",
            position: "relative",
            marginRight: "0.35rem",
            transition: "all 0.2s ease",
            boxShadow: hasBusAlert ? "0 0 10px rgba(239, 68, 68, 0.4)" : "0 2px 6px rgba(0,0,0,0.04)",
            flexShrink: 0,
          }}
          onMouseOver={(e) => {
            e.currentTarget.style.transform = "scale(1.06)";
            e.currentTarget.style.borderColor = hasBusAlert ? "#ef4444" : "var(--primary)";
          }}
          onMouseOut={(e) => {
            e.currentTarget.style.transform = "scale(1)";
            e.currentTarget.style.borderColor = hasBusAlert ? "#ef4444" : "var(--border-color)";
          }}
        >
          <Bell size={18} />
          {showRedDot && (
            <span
              style={{
                position: "absolute",
                top: "-2px",
                right: "-2px",
                minWidth: unreadCount > 0 ? "16px" : "8px",
                height: unreadCount > 0 ? "16px" : "8px",
                padding: unreadCount > 0 ? "0 4px" : "0",
                borderRadius: "10px",
                backgroundColor: hasBusAlert ? "#ef4444" : "#f59e0b",
                color: "#ffffff",
                fontSize: "0.68rem",
                fontWeight: 700,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: "1.5px solid var(--card-bg, #ffffff)",
                boxShadow: hasBusAlert ? "0 0 6px #ef4444" : "none",
              }}
            >
              {unreadCount > 0 ? (unreadCount > 9 ? "9+" : unreadCount) : ""}
            </span>
          )}
        </button>

        {/* Test Push button: Admin only (hidden for teachers, parents, students, staff) */}
        {user && (user.role === "ADMIN" || user.role === "SUPER_ADMIN") && (
          <button
            type="button"
            onClick={openAdminPushModal}
            disabled={isTestingPush || isBroadcastingAll}
            title="Send a test push notification to your device or all devices"
            aria-label="Test Push Notification"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "0.35rem",
              padding: "0.35rem 0.65rem",
              borderRadius: "8px",
              fontSize: "0.76rem",
              fontWeight: 700,
              background: testPushSuccess
                ? "linear-gradient(135deg, #059669, #10b981)"
                : "linear-gradient(135deg, #2563eb, #1d4ed8)",
              color: "#ffffff",
              border: "none",
              cursor: isTestingPush ? "wait" : "pointer",
              boxShadow: "0 2px 6px rgba(37, 99, 235, 0.3)",
              marginRight: "0.35rem",
              whiteSpace: "nowrap",
              transition: "all 0.15s ease",
            }}
          >
            <Send size={13} />
            <span>{isTestingPush ? "Testing..." : testPushSuccess ? "✓ Sent!" : "Test Push"}</span>
          </button>
        )}

        {/* Multi-role switcher pill for dual-role users (e.g. Teacher with enrolled child) */}
        <RoleSwitcher
          currentRole={user?.role || undefined}
          availableRoles={(user as any)?.availableRoles || undefined}
          style={{ marginRight: "0.4rem" }}
        />

        <ThemeToggle style={{ marginRight: "0.25rem" }} />
        <div className={styles.userDetails}>
          <span className={styles.userName}>{formatDisplayName(user?.name)}</span>
          <span className={styles.userRole}>{user?.role}</span>
        </div>
        <div className={styles.avatar}>{getUserInitials(user?.name)}</div>
      </div>

      {/* Admin Test Push Modal */}
      {showPushModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-test-push-title"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 99999,
            backgroundColor: "rgba(15, 23, 42, 0.65)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "1rem",
          }}
        >
          <div
            style={{
              background: "var(--card-bg, #ffffff)",
              color: "var(--text-primary, #0f172a)",
              border: "1px solid var(--border-color, #e2e8f0)",
              borderRadius: "14px",
              maxWidth: "420px",
              width: "100%",
              padding: "1.25rem",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.35)",
            }}
          >
            <h3 id="admin-test-push-title" style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
              Admin Test Push Notification
            </h3>
            <p style={{ marginTop: "0.5rem", fontSize: "0.86rem", color: "var(--text-secondary)" }}>
              Choose whether to test only your current device or broadcast to active users with notifications enabled.
            </p>
            <div style={{ marginTop: "0.75rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              <label htmlFor="broadcast-audience-select" style={{ fontSize: "0.8rem", fontWeight: 600 }}>
                Broadcast Audience
              </label>
              <select
                id="broadcast-audience-select"
                value={broadcastAudience}
                onChange={(e) => {
                  const nextAudience = e.target.value as "all" | "teachers" | "parents" | "staff" | "class";
                  setBroadcastAudience(nextAudience);
                  void fetchBroadcastPreview(nextAudience, broadcastClassId, false);
                }}
                style={{
                  padding: "0.45rem 0.65rem",
                  borderRadius: "8px",
                  border: "1px solid var(--border-color)",
                  background: "var(--bg-primary, #ffffff)",
                  color: "var(--text-primary)",
                  fontSize: "0.84rem",
                }}
              >
                <option value="all">All Active Users</option>
                <option value="teachers">Teachers Only</option>
                <option value="parents">Parents Only</option>
                <option value="staff">Staff Only</option>
                <option value="class">Specific Class</option>
              </select>
              {broadcastAudience === "class" && broadcastClasses.length > 0 && (
                <select
                  aria-label="Select Target Class"
                  value={broadcastClassId}
                  onChange={(e) => {
                    const nextClassId = e.target.value;
                    setBroadcastClassId(nextClassId);
                    void fetchBroadcastPreview("class", nextClassId, false);
                  }}
                  style={{
                    padding: "0.45rem 0.65rem",
                    borderRadius: "8px",
                    border: "1px solid var(--border-color)",
                    background: "var(--bg-primary, #ffffff)",
                    color: "var(--text-primary)",
                    fontSize: "0.84rem",
                  }}
                >
                  {broadcastClasses.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name} - {cls.section}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div
              style={{
                marginTop: "0.75rem",
                padding: "0.75rem",
                borderRadius: "10px",
                background: "rgba(37, 99, 235, 0.08)",
                border: "1px solid rgba(37, 99, 235, 0.25)",
                fontSize: "0.84rem",
              }}
            >
              {loadingBroadcastPreview ? (
                <span>Counting active users and devices...</span>
              ) : broadcastPreview ? (
                <span>
                  Target audience: <strong>{broadcastPreview.userCount}</strong> user(s) across{" "}
                  <strong>{broadcastPreview.deviceCount}</strong> active device(s).
                </span>
              ) : (
                <span>Could not load active device count right now.</span>
              )}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem", marginTop: "1rem", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setShowPushModal(false)}
                style={{
                  padding: "0.45rem 0.85rem",
                  borderRadius: "8px",
                  border: "1px solid var(--border-color)",
                  background: "transparent",
                  color: "var(--text-primary)",
                  fontSize: "0.82rem",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPushModal(false);
                  void handleTestLockScreenNotification();
                }}
                disabled={isTestingPush}
                style={{
                  padding: "0.45rem 0.85rem",
                  borderRadius: "8px",
                  border: "1px solid #2563eb",
                  background: "transparent",
                  color: "#2563eb",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Test This Device
              </button>
              <button
                type="button"
                onClick={handleBroadcastTestToAll}
                disabled={isBroadcastingAll || loadingBroadcastPreview}
                style={{
                  padding: "0.45rem 0.9rem",
                  borderRadius: "8px",
                  border: "none",
                  background: "#2563eb",
                  color: "#ffffff",
                  fontSize: "0.82rem",
                  fontWeight: 700,
                  cursor: isBroadcastingAll ? "wait" : "pointer",
                }}
              >
                {isBroadcastingAll ? "Sending..." : "Test Push to All"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating non-intrusive toast - Zero browser alert popups */}
      {toast && (
        <div
          role="status"
          style={{
            position: "fixed",
            bottom: "24px",
            right: "24px",
            zIndex: 999999,
            backgroundColor: "#1e293b",
            color: "#f8fafc",
            padding: "0.85rem 1.25rem",
            borderRadius: "14px",
            border:
              toast.type === "success"
                ? "1px solid #10b981"
                : toast.type === "warning"
                ? "1px solid #f59e0b"
                : "1px solid #ef4444",
            boxShadow: "0 10px 30px rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            gap: "0.65rem",
            fontSize: "0.88rem",
            fontWeight: 600,
            maxWidth: "min(440px, calc(100vw - 32px))",
            pointerEvents: toast.action ? "auto" : "none",
          }}
        >
          {toast.type === "success" && <CheckCircle2 size={18} color="#10b981" style={{ flexShrink: 0 }} />}
          {toast.type === "warning" && <AlertTriangle size={18} color="#f59e0b" style={{ flexShrink: 0 }} />}
          {toast.type === "error" && <AlertCircle size={18} color="#ef4444" style={{ flexShrink: 0 }} />}
          <span style={{ flex: 1 }}>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              onClick={toast.action.onClick}
              style={{
                padding: "0.35rem 0.65rem",
                borderRadius: "8px",
                border: "none",
                background: "#2563eb",
                color: "#ffffff",
                fontSize: "0.78rem",
                fontWeight: 700,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </header>
  );
}
