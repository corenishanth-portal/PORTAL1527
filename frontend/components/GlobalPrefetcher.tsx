"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  getRolePriorityRoutes,
  normalizePrefetchHref,
  shouldAllowPrefetch,
  SmartPrefetchQueue,
} from "@/frontend/lib/navigation/smartPrefetch";

/**
 * GlobalPrefetcher
 *
 * Centralized, network-aware Smart Page Prefetcher:
 * 1. Public login warm-up (/api/warmup) once per 20 mins.
 * 2. Idle priority prefetching of top role routes (max 5, staggered 150ms apart,
 *    skipping when offline, Save-Data, or 2G/slow-2G).
 * 3. Single global anticipatory prefetch on pointerover / focusin / touchstart.
 */
export default function GlobalPrefetcher() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const queueRef = useRef<SmartPrefetchQueue | null>(null);
  const lastWarmupRef = useRef<number>(Date.now());

  const getQueue = () => {
    if (queueRef.current == null) {
      queueRef.current = new SmartPrefetchQueue(
        (href) => router.prefetch(href),
        () => shouldAllowPrefetch()
      );
    }
    return queueRef.current;
  };

  const warmDatabase = () => {
    try {
      if (!shouldAllowPrefetch()) return;
      const now = Date.now();
      const lastStored = Number(sessionStorage.getItem("srt_db_warm_ts") || "0");
      if (now - lastStored < 20 * 60 * 1000) return;
      sessionStorage.setItem("srt_db_warm_ts", String(now));
      lastWarmupRef.current = now;
      fetch("/api/warmup", { priority: "low" as RequestPriority }).catch(() => {});
    } catch {}
  };

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (pathname === "/" || pathname.startsWith("/login")) {
      warmDatabase();
    }

    // Staggered idle prefetch of top priority routes for current role
    const routes = getRolePriorityRoutes(pathname).filter((r) => r !== pathname);
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const startTimer = setTimeout(() => {
      routes.forEach((route, idx) => {
        const t = setTimeout(() => {
          getQueue().prefetch(route);
        }, idx * 150);
        timers.push(t);
      });
    }, 900);
    timers.push(startTimer);

    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handleAnticipatoryPrefetch = (e: Event) => {
      const target = (e.target as HTMLElement)?.closest("a");
      if (!target || !target.href) return;
      if (
        target.hasAttribute("download") ||
        target.target === "_blank" ||
        target.rel?.includes("external")
      ) {
        return;
      }

      const normalized = normalizePrefetchHref(target.href, window.location.origin);
      if (normalized && normalized !== window.location.pathname) {
        getQueue().prefetch(normalized);
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden && Date.now() - lastWarmupRef.current > 15 * 60 * 1000) {
        warmDatabase();
      }
    };

    document.addEventListener("pointerover", handleAnticipatoryPrefetch, { passive: true });
    document.addEventListener("focusin", handleAnticipatoryPrefetch, { passive: true });
    document.addEventListener("touchstart", handleAnticipatoryPrefetch, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("pointerover", handleAnticipatoryPrefetch);
      document.removeEventListener("focusin", handleAnticipatoryPrefetch);
      document.removeEventListener("touchstart", handleAnticipatoryPrefetch);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [router]);

  return null;
}
