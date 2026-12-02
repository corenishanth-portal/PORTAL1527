"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { AdminDashboardSummary } from "@/shared/types/stats";
import {
  getCachedDashboardBootstrap,
  setCachedDashboardBootstrap,
} from "@/frontend/lib/pwa/dashboardCache";
import { updateUnreadStatsLocally } from "@/frontend/lib/notifications/unreadCountPoller";

const STATS_EVENT = "srt:stats-updated";

/**
 * Emits a cross-component & cross-tab event so any mounted stats view
 * refreshes cleanly from `/api/stats/summary` without a hard browser reload.
 */
export function notifyStatsUpdated(): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent(STATS_EVENT));
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel("srt-stats-sync");
      ch.postMessage({ type: "UPDATED", at: Date.now() });
      ch.close();
    }
  } catch {}
}

/**
 * Live-syncs stats summary from `/api/stats/summary` on mutation events and tab focus,
 * maintaining an explicit `isLoading` flag so initial client loads can render skeletons
 * rather than flashing a misleading "0".
 */
export function useStatsLiveRefresh(
  initialSummary: AdminDashboardSummary | null = null,
  userScope?: { userId?: string; role?: string }
) {
  const [summary, setSummary] = useState<AdminDashboardSummary | null>(initialSummary);
  const [isLoading, setIsLoading] = useState<boolean>(initialSummary === null);
  const [error, setError] = useState<string | null>(null);
  const userId = userScope?.userId || "";
  const role = userScope?.role || "ADMIN";
  const summaryRef = useRef<AdminDashboardSummary | null>(initialSummary);
  const inFlightRef = useRef<boolean>(false);
  const lastFetchAtRef = useRef<number>(0);

  useEffect(() => {
    summaryRef.current = summary;
  }, [summary]);

  useEffect(() => {
    if (initialSummary !== null) {
      setSummary(initialSummary);
      setIsLoading(false);
      setError(null);
      if (userId) {
        void setCachedDashboardBootstrap(userId, role, initialSummary, null);
      }
      return;
    }

    if (userId) {
      void getCachedDashboardBootstrap(userId, role).then((cached) => {
        if (cached?.stats) {
          setSummary(cached.stats as AdminDashboardSummary);
          setIsLoading(false);
        }
      });
    }
  }, [initialSummary, userId, role]);

  const refresh = useCallback(async (force = false) => {
    if (inFlightRef.current) return;
    const now = Date.now();
    if (!force && lastFetchAtRef.current > 0 && now - lastFetchAtRef.current < 5000) {
      return;
    }
    inFlightRef.current = true;
    lastFetchAtRef.current = now;
    if (summaryRef.current === null) {
      setIsLoading(true);
    }
    setError(null);
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (!res.ok) {
        setError(`Failed to load dashboard stats (HTTP ${res.status})`);
        return;
      }
      const data = await res.json();
      if (data?.success && data.stats) {
        summaryRef.current = data.stats;
        setSummary(data.stats);
        setError(null);
        if (data.unread) {
          updateUnreadStatsLocally(data.unread);
        }
        if (userId) {
          void setCachedDashboardBootstrap(userId, role, data.stats, data.unread);
        }
      } else {
        setError(data?.error || "Failed to load dashboard stats");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error loading dashboard stats");
    } finally {
      inFlightRef.current = false;
      setIsLoading(false);
    }
  }, [userId, role]);

  useEffect(() => {
    if (initialSummary === null) {
      void refresh(true);
    }

    const onEvent = () => {
      void refresh(true);
    };
    const onVisible = () => {
      if (!document.hidden) {
        void refresh(false);
      }
    };

    window.addEventListener(STATS_EVENT, onEvent);
    window.addEventListener("focus", onEvent);
    document.addEventListener("visibilitychange", onVisible);

    let channel: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        channel = new BroadcastChannel("srt-stats-sync");
        channel.onmessage = () => void refresh();
      }
    } catch {}

    return () => {
      window.removeEventListener(STATS_EVENT, onEvent);
      window.removeEventListener("focus", onEvent);
      document.removeEventListener("visibilitychange", onVisible);
      try {
        channel?.close();
      } catch {}
    };
  }, [initialSummary, refresh]);

  return { summary, isLoading, error, refresh };
}
