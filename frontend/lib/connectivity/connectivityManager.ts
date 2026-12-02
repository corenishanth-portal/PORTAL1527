export type ConnectivityState =
  | "online"
  | "offline"
  | "reconnecting"
  | "server_unreachable"
  | "reconnected";

export const HEALTH_ENDPOINT = "/api/health/live";
export const WAS_OFFLINE_KEY = "srt_conn_was_offline";
export const RELOAD_IN_PROGRESS_KEY = "srt_conn_reload_in_progress";
export const LAST_RELOAD_AT_KEY = "srt_conn_last_reload_at";
export const DRAFT_BACKUP_PREFIX = "srt_form_draft_backup:";
export const RELOAD_COOLDOWN_MS = 8000;
export const HEALTH_TIMEOUT_MS = 2500;

declare global {
  interface Window {
    __SRT_OFFLINE__?: boolean;
    __SRT_ACTIVE_UPLOADS__?: number;
  }
}

export function incrementActiveUploads(): void {
  if (typeof window === "undefined") return;
  window.__SRT_ACTIVE_UPLOADS__ = (window.__SRT_ACTIVE_UPLOADS__ || 0) + 1;
}

export function decrementActiveUploads(): void {
  if (typeof window === "undefined") return;
  window.__SRT_ACTIVE_UPLOADS__ = Math.max(0, (window.__SRT_ACTIVE_UPLOADS__ || 0) - 1);
}

export function hasActiveUpload(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if ((window.__SRT_ACTIVE_UPLOADS__ || 0) > 0) return true;
  return Boolean(document.querySelector('[data-upload-active="true"]'));
}

export interface FormDraftField {
  key: string;
  tag: string;
  type: string;
  value: string;
  checked?: boolean;
}

/**
 * Saves non-sensitive form inputs on the current route into sessionStorage
 * before an automatic reload so user-entered text is not silently lost.
 */
export function backupUnsavedFormDrafts(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const fields: FormDraftField[] = [];
    const elements = document.querySelectorAll("form input, form textarea, form select");
    elements.forEach((el, idx) => {
      if (el instanceof HTMLInputElement) {
        const t = (el.type || "text").toLowerCase();
        if (["password", "file", "hidden", "submit", "button", "reset"].includes(t)) return;
        const key = el.name || el.id || `idx:${idx}`;
        if (t === "checkbox" || t === "radio") {
          fields.push({ key, tag: "input", type: t, value: el.value, checked: el.checked });
        } else if (el.value.trim()) {
          fields.push({ key, tag: "input", type: t, value: el.value });
        }
      } else if (el instanceof HTMLTextAreaElement) {
        const key = el.name || el.id || `idx:${idx}`;
        if (el.value.trim()) {
          fields.push({ key, tag: "textarea", type: "textarea", value: el.value });
        }
      } else if (el instanceof HTMLSelectElement) {
        const key = el.name || el.id || `idx:${idx}`;
        if (el.value) {
          fields.push({ key, tag: "select", type: "select", value: el.value });
        }
      }
    });

    if (fields.length > 0) {
      const storageKey = `${DRAFT_BACKUP_PREFIX}${window.location.pathname}`;
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ savedAt: Date.now(), fields })
      );
    }
  } catch {
    // Ignore storage quota/security errors
  }
}

/**
 * Restores recently backed-up form drafts after an automatic reconnection reload.
 */
export function restoreUnsavedFormDrafts(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  try {
    const storageKey = `${DRAFT_BACKUP_PREFIX}${window.location.pathname}`;
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return;
    sessionStorage.removeItem(storageKey);

    const parsed = JSON.parse(raw) as { savedAt?: number; fields?: FormDraftField[] };
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > 120_000 || !Array.isArray(parsed.fields)) {
      return;
    }

    const elements = document.querySelectorAll("form input, form textarea, form select");
    const byKey = new Map<string, Element>();
    elements.forEach((el, idx) => {
      const htmlEl = el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const key = htmlEl.name || htmlEl.id || `idx:${idx}`;
      if (!byKey.has(key)) byKey.set(key, el);
    });

    for (const f of parsed.fields) {
      const target = byKey.get(f.key);
      if (!target) continue;
      if (target instanceof HTMLInputElement) {
        const t = (target.type || "text").toLowerCase();
        if (t === "checkbox" || t === "radio") {
          target.checked = Boolean(f.checked);
        } else if (!target.value) {
          target.value = f.value;
        }
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (target instanceof HTMLTextAreaElement && !target.value) {
        target.value = f.value;
        target.dispatchEvent(new Event("input", { bubbles: true }));
      } else if (target instanceof HTMLSelectElement && f.value) {
        target.value = f.value;
        target.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }
  } catch {
    // Ignore restore errors
  }
}

export interface ConnectivityAdapter {
  isNavigatorOnline: () => boolean;
  probeServer: () => Promise<boolean>;
  reloadPage: () => void;
  getSessionItem: (key: string) => string | null;
  setSessionItem: (key: string, value: string) => void;
  removeSessionItem: (key: string) => void;
  hasActiveUpload: () => boolean;
  backupDrafts: () => void;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer: (id: ReturnType<typeof setTimeout>) => void;
  onStateChange?: (state: ConnectivityState) => void;
  dispatchConnectivityEvent?: (isOnline: boolean) => void;
}

export function createBrowserConnectivityAdapter(
  onStateChange?: (state: ConnectivityState) => void
): ConnectivityAdapter {
  return {
    isNavigatorOnline: () => (typeof navigator !== "undefined" ? navigator.onLine !== false : true),
    probeServer: async () => {
      if (typeof fetch === "undefined") return false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
      try {
        const res = await fetch(`${HEALTH_ENDPOINT}?_t=${Date.now()}`, {
          method: "GET",
          cache: "no-store",
          headers: { "Cache-Control": "no-cache" },
          signal: controller.signal,
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        clearTimeout(timer);
      }
    },
    reloadPage: () => {
      if (typeof window !== "undefined") {
        window.location.reload();
      }
    },
    getSessionItem: (k) => {
      try {
        return typeof sessionStorage !== "undefined" ? sessionStorage.getItem(k) : null;
      } catch {
        return null;
      }
    },
    setSessionItem: (k, v) => {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem(k, v);
      } catch {}
    },
    removeSessionItem: (k) => {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(k);
      } catch {}
    },
    hasActiveUpload,
    backupDrafts: backupUnsavedFormDrafts,
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
    onStateChange,
    dispatchConnectivityEvent: (isOnline) => {
      if (typeof window !== "undefined") {
        window.__SRT_OFFLINE__ = !isOnline;
        try {
          window.dispatchEvent(new CustomEvent("srt:connectivity-change", { detail: { isOnline } }));
        } catch {}
      }
    },
  };
}

/**
 * Centralized Offline-to-Online Detection & Safe Full-Page Reload Controller.
 */
export class ConnectivityController {
  private state: ConnectivityState = "online";
  private wasOffline = false;
  private reloadTriggered = false;
  private probeInFlight = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private uploadWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private retryAttempt = 0;
  private uploadWaitStartMs = 0;
  private destroyed = false;

  constructor(private readonly adapter: ConnectivityAdapter) {
    // Clear previous reload-in-progress guard on clean startup
    this.adapter.removeSessionItem(RELOAD_IN_PROGRESS_KEY);

    if (this.adapter.getSessionItem(WAS_OFFLINE_KEY) === "1") {
      this.wasOffline = true;
    }

    if (!this.adapter.isNavigatorOnline()) {
      this.markOffline();
    } else if (this.wasOffline) {
      // Browser/PWA resumed while online after an earlier offline session
      void this.verifyAndReload();
    }
  }

  public getState(): ConnectivityState {
    return this.state;
  }

  private setState(next: ConnectivityState): void {
    if (this.state === next) return;
    this.state = next;
    this.adapter.onStateChange?.(next);
  }

  private clearTimers(): void {
    if (this.retryTimer !== null) {
      this.adapter.clearTimer(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.uploadWaitTimer !== null) {
      this.adapter.clearTimer(this.uploadWaitTimer);
      this.uploadWaitTimer = null;
    }
  }

  public markOffline(): void {
    if (this.destroyed) return;
    this.clearTimers();
    this.wasOffline = true;
    this.retryAttempt = 0;
    this.adapter.setSessionItem(WAS_OFFLINE_KEY, "1");
    this.adapter.dispatchConnectivityEvent?.(false);
    this.setState("offline");
  }

  public handlePossibleReconnect(): void {
    if (this.destroyed) return;
    if (!this.adapter.isNavigatorOnline()) {
      this.markOffline();
      return;
    }
    this.adapter.dispatchConnectivityEvent?.(true);
    if (!this.wasOffline || this.reloadTriggered) {
      return;
    }
    void this.verifyAndReload();
  }

  public async verifyAndReload(): Promise<void> {
    if (this.destroyed || !this.wasOffline || this.reloadTriggered || this.probeInFlight) {
      return;
    }
    if (!this.adapter.isNavigatorOnline()) {
      this.markOffline();
      return;
    }

    this.probeInFlight = true;
    if (this.state === "offline") {
      this.setState("reconnecting");
    }

    try {
      const reachable = await this.adapter.probeServer();
      if (this.destroyed || !this.wasOffline || this.reloadTriggered) return;

      if (!reachable) {
        if (!this.adapter.isNavigatorOnline()) {
          this.markOffline();
          return;
        }
        this.setState("server_unreachable");
        this.scheduleRetry();
        return;
      }

      // Server is reachable: check reload loop guards
      const now = this.adapter.now();
      const inProgress = this.adapter.getSessionItem(RELOAD_IN_PROGRESS_KEY) === "1";
      const lastReloadAt = Number(this.adapter.getSessionItem(LAST_RELOAD_AT_KEY) || "0");
      if (inProgress || (lastReloadAt > 0 && now - lastReloadAt < RELOAD_COOLDOWN_MS)) {
        this.wasOffline = false;
        this.adapter.removeSessionItem(WAS_OFFLINE_KEY);
        this.setState("online");
        return;
      }

      // Wait briefly if an active file upload is in progress (up to 15s)
      if (this.adapter.hasActiveUpload()) {
        this.uploadWaitStartMs = this.uploadWaitStartMs || now;
        if (now - this.uploadWaitStartMs < 15_000) {
          this.setState("reconnecting");
          this.uploadWaitTimer = this.adapter.setTimer(() => {
            this.uploadWaitTimer = null;
            void this.verifyAndReload();
          }, 500);
          return;
        }
      }

      // Trigger single atomic full-page reload
      this.reloadTriggered = true;
      this.clearTimers();
      this.adapter.backupDrafts();
      this.adapter.removeSessionItem(WAS_OFFLINE_KEY);
      this.adapter.setSessionItem(RELOAD_IN_PROGRESS_KEY, "1");
      this.adapter.setSessionItem(LAST_RELOAD_AT_KEY, String(now));
      this.setState("reconnected");
      this.adapter.reloadPage();
    } finally {
      this.probeInFlight = false;
    }
  }

  private scheduleRetry(): void {
    if (this.retryTimer !== null || this.destroyed) return;
    const delays = [1000, 1500, 2000, 3000];
    const delay = delays[Math.min(this.retryAttempt, delays.length - 1)]!;
    this.retryAttempt++;
    this.retryTimer = this.adapter.setTimer(() => {
      this.retryTimer = null;
      void this.verifyAndReload();
    }, delay);
  }

  public destroy(): void {
    this.destroyed = true;
    this.clearTimers();
  }
}
