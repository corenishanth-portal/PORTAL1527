export interface NetworkInfoLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function normalizePrefetchHref(rawHref: string, origin: string): string | null {
  if (!rawHref) return null;
  try {
    const url = new URL(rawHref, origin);
    if (url.origin !== origin) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

export function shouldAllowPrefetch(options?: {
  isOnline?: boolean;
  connection?: NetworkInfoLike | null;
}): boolean {
  const isOnline =
    options?.isOnline !== undefined
      ? options.isOnline
      : typeof navigator !== "undefined"
      ? navigator.onLine !== false
      : true;

  if (!isOnline) return false;
  if (typeof window !== "undefined" && (window as { __SRT_OFFLINE__?: boolean }).__SRT_OFFLINE__) {
    return false;
  }

  const conn =
    options?.connection !== undefined
      ? options.connection
      : typeof navigator !== "undefined"
      ? (navigator as unknown as { connection?: NetworkInfoLike }).connection
      : null;

  if (conn?.saveData) return false;
  if (conn?.effectiveType === "slow-2g" || conn?.effectiveType === "2g") return false;
  return true;
}

export function getRolePriorityRoutes(pathname: string): string[] {
  const p = pathname || "/";
  if (p.startsWith("/dashboard/admin") || p.startsWith("/admin")) {
    return [
      "/dashboard/admin",
      "/dashboard/admin/main-roles",
      "/dashboard/admin/students",
      "/dashboard/admin/teachers",
      "/dashboard/admin/notifications",
    ];
  }
  if (p.startsWith("/dashboard/teacher")) {
    return [
      "/dashboard/teacher",
      "/dashboard/teacher/classes",
      "/dashboard/teacher/attendance",
      "/dashboard/teacher/report-cards",
      "/dashboard/teacher/timetable",
    ];
  }
  if (p.startsWith("/dashboard/parent") || p.startsWith("/parent")) {
    return [
      "/dashboard/parent",
      "/dashboard/parent/attendance",
      "/dashboard/parent/report-cards",
      "/dashboard/parent/assignments",
      "/parent/bus",
    ];
  }
  if (p.startsWith("/staff")) {
    return ["/staff/my-bus", "/notifications"];
  }
  if (p.startsWith("/dashboard")) {
    return ["/dashboard", "/notifications", "/settings"];
  }
  return [];
}

/**
 * Deduplicated, network-aware smart prefetch queue.
 */
export class SmartPrefetchQueue {
  private readonly seen = new Set<string>();

  constructor(
    private readonly doPrefetch: (href: string) => void,
    private readonly canPrefetch: () => boolean = () => shouldAllowPrefetch()
  ) {}

  public prefetch(href: string): boolean {
    if (!href || this.seen.has(href) || !this.canPrefetch()) {
      return false;
    }
    this.seen.add(href);
    try {
      this.doPrefetch(href);
      return true;
    } catch {
      return false;
    }
  }

  public hasPrefetched(href: string): boolean {
    return this.seen.has(href);
  }

  public size(): number {
    return this.seen.size;
  }
}
