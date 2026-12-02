export interface PopupNotificationItem {
  id: string;
  title: string;
  body: string;
  type: string;
  category: string;
  priority: string;
  link: string;
  isRead: boolean;
  createdAt: string;
}

export interface PopupFetchResponse {
  ok: boolean;
  items: PopupNotificationItem[];
  nextCursor: string | null;
  totalUnseen: number;
  serverTime: string;
}

const EXCLUDED_PATH_PREFIXES = ["/login", "/error", "/change-password", "/reset-password"];

export function isPopupEligiblePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return !EXCLUDED_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function formatIstTimestamp(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

/**
 * In-memory retry queue for failed popup acks with exponential backoff.
 * Never persists "seen" state to localStorage; server ack is the sole source of truth.
 */
export class PopupAckRetryQueue {
  private pendingIds = new Set<string>();
  private ackedInMemory = new Set<string>();
  private retryCount = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly ackFn: (ids: string[]) => Promise<boolean>) {}

  enqueue(ids: string[]) {
    for (const id of ids) {
      if (id && !this.ackedInMemory.has(id)) {
        this.pendingIds.add(id);
      }
    }
  }

  markAcked(ids: string[]) {
    for (const id of ids) {
      this.pendingIds.delete(id);
      this.ackedInMemory.add(id);
    }
    if (this.pendingIds.size === 0) {
      this.retryCount = 0;
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
      }
    }
  }

  hasLocallyAcked(id: string): boolean {
    return this.ackedInMemory.has(id);
  }

  getPendingCount(): number {
    return this.pendingIds.size;
  }

  async flush(): Promise<boolean> {
    if (this.pendingIds.size === 0) return true;
    const batch = Array.from(this.pendingIds).slice(0, 100);
    try {
      const ok = await this.ackFn(batch);
      if (ok) {
        this.markAcked(batch);
        if (this.pendingIds.size > 0) {
          return this.flush();
        }
        return true;
      }
    } catch {}

    this.retryCount += 1;
    const delayMs = Math.min(60_000, 1500 * Math.pow(2, Math.min(5, this.retryCount - 1)));
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      void this.flush();
    }, delayMs);
    return false;
  }

  destroy() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
