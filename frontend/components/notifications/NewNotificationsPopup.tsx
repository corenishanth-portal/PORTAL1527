"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, X } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import styles from "./NewNotificationsPopup.module.css";
import {
  formatIstTimestamp,
  isPopupEligiblePath,
  PopupAckRetryQueue,
  type PopupFetchResponse,
  type PopupNotificationItem,
} from "@/frontend/lib/notifications/popupSync";
import { getUnreadNotificationStats } from "@/frontend/lib/notifications/unreadCountPoller";

const BROADCAST_CHANNEL_NAME = "srt_popup_notif_sync";
const SESSION_OPENED_KEY = "srt_notif_popup_opened_session";

export default function NewNotificationsPopup({
  isAuthenticated = false,
}: {
  isAuthenticated?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();

  const [items, setItems] = useState<PopupNotificationItem[]>([]);
  const [totalUnseen, setTotalUnseen] = useState<number>(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  const inFlightRef = useRef(false);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const ackedDuringSessionRef = useRef<Set<string>>(new Set());

  const ackRequest = useCallback(async (ids: string[]): Promise<boolean> => {
    if (ids.length === 0) return true;
    const res = await fetch("/api/notifications/popup/ack", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) return false;
    try {
      channelRef.current?.postMessage({ type: "ACKED", ids });
    } catch {}
    return true;
  }, []);

  const ackQueueRef = useRef<PopupAckRetryQueue | null>(null);
  const getAckQueue = useCallback(() => {
    if (ackQueueRef.current == null) {
      ackQueueRef.current = new PopupAckRetryQueue(ackRequest);
    }
    return ackQueueRef.current;
  }, [ackRequest]);

  const eligible = isPopupEligiblePath(pathname);

  const fetchUnseenPopup = useCallback(async () => {
    if (typeof window === "undefined" || !eligible) return;
    if (!isAuthenticated && pathname === "/") return;
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    try {
      // Flush any previously failed acks before fetching
      const ackQueue = getAckQueue();
      await ackQueue.flush();

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch("/api/notifications/popup?limit=25", {
        cache: "no-store",
        signal: controller.signal,
      }).finally(() => clearTimeout(timeoutId));
      if (!res.ok) return;

      const data = (await res.json()) as PopupFetchResponse;
      if (!data?.ok || !Array.isArray(data.items)) {
        return;
      }

      const fresh = data.items.filter(
        (item) =>
          !ackedDuringSessionRef.current.has(item.id) &&
          !ackQueue.hasLocallyAcked(item.id)
      );

      let alreadyOpenedSession = false;
      try {
        alreadyOpenedSession = sessionStorage.getItem(SESSION_OPENED_KEY) === "1";
      } catch {}

      if (fresh.length === 0) {
        if (!alreadyOpenedSession) {
          try {
            sessionStorage.setItem(SESSION_OPENED_KEY, "1");
          } catch {}
          setItems([]);
          setTotalUnseen(0);
          setNextCursor(null);
          setIsOpen(true);
        }
        return;
      }

      try {
        sessionStorage.setItem(SESSION_OPENED_KEY, "1");
      } catch {}

      setItems((prev) => {
        const existingIds = new Set(prev.map((p) => p.id));
        const merged = [...prev];
        for (const item of fresh) {
          if (!existingIds.has(item.id)) merged.push(item);
        }
        return merged;
      });
      setTotalUnseen(Math.max(data.totalUnseen, fresh.length));
      setNextCursor(data.nextCursor || null);
      setIsOpen(true);

      // Immediately sync unread bell badge and notify any open notification list
      void getUnreadNotificationStats(true);
      window.dispatchEvent(new CustomEvent("srt:notifications-updated"));
    } catch {
      // Silent failure per spec: retry on next lifecycle trigger
    } finally {
      inFlightRef.current = false;
    }
  }, [eligible, getAckQueue, isAuthenticated, pathname]);

  const scheduleCheck = useCallback(
    (delayMs = 350) => {
      if (!eligible) return;
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = setTimeout(() => {
        void fetchUnseenPopup();
      }, delayMs);
    },
    [eligible, fetchUnseenPopup]
  );

  // Ack displayed items ONLY after the pop-up has actually rendered them
  useEffect(() => {
    if (!isOpen || items.length === 0) return;

    const toAck = items
      .map((i) => i.id)
      .filter((id) => !ackedDuringSessionRef.current.has(id));

    if (toAck.length === 0) return;

    for (const id of toAck) ackedDuringSessionRef.current.add(id);
    const ackQueue = getAckQueue();
    ackQueue.enqueue(toAck);
    void ackQueue.flush();
  }, [getAckQueue, isOpen, items]);

  // Focus close button on open & support Escape key
  useEffect(() => {
    if (!isOpen) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsOpen(false);
        setItems([]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen]);

  // Lifecycle hooks: mount, login transition, visibilitychange, focus, online, SW, Capacitor appStateChange
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("BroadcastChannel" in window) {
      try {
        const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
        channelRef.current = bc;
        bc.onmessage = (event: MessageEvent<{ type?: string; ids?: string[] }>) => {
          if (event.data?.type === "ACKED" && Array.isArray(event.data.ids)) {
            const ackedSet = new Set(event.data.ids);
            for (const id of ackedSet) ackedDuringSessionRef.current.add(id);
            setItems((prev) => {
              const next = prev.filter((item) => !ackedSet.has(item.id));
              if (next.length === 0) setIsOpen(false);
              return next;
            });
          }
        };
      } catch {}
    }

    scheduleCheck(950);

    // Lightweight foreground poll every 15s while tab is visible & online
    const pollInterval = setInterval(() => {
      if (document.visibilityState === "visible" && navigator.onLine !== false) {
        scheduleCheck(100);
      }
    }, 15000);

    const onVisibility = () => {
      if (document.visibilityState === "visible") scheduleCheck(250);
    };
    const onFocus = () => scheduleCheck(250);
    const onOnline = () => scheduleCheck(250);
    const onCustomTrigger = () => scheduleCheck(100);
    const onSwMessage = (e: MessageEvent) => {
      if (
        e.data &&
        (e.data.type === "APP_BADGE_CHANGED" ||
          e.data.type === "PUSH_RECEIVED" ||
          e.data.type === "FOREGROUND_NOTIFICATION" ||
          e.data.type === "NOTIFICATION_CLICKED")
      ) {
        scheduleCheck(150);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("popup-notifications-check", onCustomTrigger);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    let capRemove: (() => Promise<void>) | null = null;
    if (Capacitor.isNativePlatform()) {
      import("@capacitor/app")
        .then(async ({ App }) => {
          const handle = await App.addListener("appStateChange", ({ isActive }) => {
            if (isActive) scheduleCheck(150);
          });
          capRemove = () => handle.remove();
        })
        .catch(() => {});
    }

    return () => {
      clearInterval(pollInterval);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("popup-notifications-check", onCustomTrigger);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
      if (capRemove) void capRemove();
      if (channelRef.current) {
        channelRef.current.close();
        channelRef.current = null;
      }
      ackQueueRef.current?.destroy();
    };
  }, [scheduleCheck]);

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/notifications/popup?limit=25&cursor=${encodeURIComponent(nextCursor)}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as PopupFetchResponse;
      if (data?.ok && Array.isArray(data.items)) {
        setItems((prev) => {
          const existing = new Set(prev.map((p) => p.id));
          const merged = [...prev];
          for (const item of data.items) {
            if (!existing.has(item.id)) merged.push(item);
          }
          return merged;
        });
        setNextCursor(data.nextCursor || null);
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDismiss = () => {
    setIsOpen(false);
    setItems([]);
  };

  const handleItemClick = async (item: PopupNotificationItem) => {
    setIsOpen(false);
    setItems([]);
    void fetch("/api/notifications/mark-read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notificationId: item.id }),
    }).catch(() => {});
    const target = item.link && item.link.startsWith("/") ? item.link : "/notifications";
    router.push(target);
  };

  if (!isOpen || !eligible) {
    return null;
  }

  return (
    <div
      className={styles.backdrop}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-notif-popup-title"
      aria-live="polite"
      data-testid="new-notifications-popup"
    >
      <div className={styles.dialog}>
        <div className={styles.header}>
          <div className={styles.titleRow}>
            <div className={styles.iconBadge} aria-hidden="true">
              <Bell size={18} />
            </div>
            <h2 id="new-notif-popup-title" className={styles.title}>
              New Notifications
            </h2>
            <span className={styles.countPill} data-testid="new-notif-popup-count">
              {items.length}
              {totalUnseen > items.length ? ` of ${totalUnseen}` : ""}
            </span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className={styles.closeBtn}
            onClick={handleDismiss}
            aria-label="Close new notifications popup"
          >
            <X size={16} />
          </button>
        </div>

        <div className={styles.list}>
          {items.length === 0 ? (
            <div className={styles.emptyState} data-testid="new-notif-popup-empty">
              <div className={styles.emptyTitle}>No new notifications</div>
              <div className={styles.emptyBody}>
                You&apos;re all caught up. Any new alerts, messages, or school updates will appear here automatically.
              </div>
            </div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.itemBtn}
                onClick={() => handleItemClick(item)}
                data-testid={`popup-notif-item-${item.id}`}
              >
                <div className={styles.itemMeta}>
                  <span className={styles.categoryTag}>{item.category || item.type}</span>
                  <span>{formatIstTimestamp(item.createdAt)} IST</span>
                </div>
                <div className={styles.itemTitle}>{item.title}</div>
                <div className={styles.itemBody}>{item.body}</div>
              </button>
            ))
          )}
        </div>

        <div className={styles.footer}>
          {nextCursor ? (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={handleLoadMore}
              disabled={loadingMore}
            >
              {loadingMore
                ? "Loading..."
                : `Load more (${Math.max(0, totalUnseen - items.length)} remaining)`}
            </button>
          ) : (
            <button
              type="button"
              className={styles.secondaryBtn}
              onClick={() => {
                handleDismiss();
                router.push("/notifications");
              }}
            >
              View all notifications
            </button>
          )}
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={handleDismiss}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
