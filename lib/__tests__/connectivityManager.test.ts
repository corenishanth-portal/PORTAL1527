import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  ConnectivityController,
  LAST_RELOAD_AT_KEY,
  RELOAD_IN_PROGRESS_KEY,
  WAS_OFFLINE_KEY,
  type ConnectivityAdapter,
  type ConnectivityState,
} from "@/frontend/lib/connectivity/connectivityManager";

function createMockAdapter(overrides?: Partial<ConnectivityAdapter>) {
  const session = new Map<string, string>();
  const states: ConnectivityState[] = [];
  const reloadPage = vi.fn();
  const probeServer = vi.fn().mockResolvedValue(true);
  const backupDrafts = vi.fn();
  const dispatchConnectivityEvent = vi.fn();

  let currentTime = 1_000_000;

  const adapter: ConnectivityAdapter = {
    isNavigatorOnline: () => true,
    probeServer,
    reloadPage,
    getSessionItem: (k) => session.get(k) ?? null,
    setSessionItem: (k, v) => {
      session.set(k, v);
    },
    removeSessionItem: (k) => {
      session.delete(k);
    },
    hasActiveUpload: () => false,
    backupDrafts,
    now: () => currentTime,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (id) => clearTimeout(id),
    onStateChange: (s) => states.push(s),
    dispatchConnectivityEvent,
    ...overrides,
  };

  return {
    adapter,
    session,
    states,
    reloadPage,
    probeServer,
    backupDrafts,
    dispatchConnectivityEvent,
    advanceTime: (ms: number) => {
      currentTime += ms;
    },
  };
}

describe("ConnectivityController (Offline -> Online Full Page Refresh)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("1. Normal online startup does not probe server or reload", () => {
    const mock = createMockAdapter();
    const ctrl = new ConnectivityController(mock.adapter);
    expect(ctrl.getState()).toBe("online");
    expect(mock.probeServer).not.toHaveBeenCalled();
    expect(mock.reloadPage).not.toHaveBeenCalled();
    ctrl.destroy();
  });

  it("2. Detects offline immediately and ignores spurious online if still navigator offline", () => {
    let navOnline = true;
    const mock = createMockAdapter({ isNavigatorOnline: () => navOnline });
    const ctrl = new ConnectivityController(mock.adapter);

    navOnline = false;
    ctrl.markOffline();
    expect(ctrl.getState()).toBe("offline");
    expect(mock.session.get(WAS_OFFLINE_KEY)).toBe("1");
    expect(mock.dispatchConnectivityEvent).toHaveBeenCalledWith(false);

    // Still offline according to navigator
    ctrl.handlePossibleReconnect();
    expect(ctrl.getState()).toBe("offline");
    expect(mock.reloadPage).not.toHaveBeenCalled();
    ctrl.destroy();
  });

  it("3. Verifies server health and triggers one full page reload on online recovery", async () => {
    const mock = createMockAdapter();
    const ctrl = new ConnectivityController(mock.adapter);

    ctrl.markOffline();
    expect(ctrl.getState()).toBe("offline");

    await ctrl.verifyAndReload();

    expect(mock.probeServer).toHaveBeenCalledTimes(1);
    expect(mock.backupDrafts).toHaveBeenCalledTimes(1);
    expect(mock.reloadPage).toHaveBeenCalledTimes(1);
    expect(mock.states).toContain("reconnecting");
    expect(mock.states).toContain("reconnected");
    expect(mock.session.get(RELOAD_IN_PROGRESS_KEY)).toBe("1");
    expect(mock.session.get(WAS_OFFLINE_KEY)).toBeUndefined();
    ctrl.destroy();
  });

  it("4. Retries when internet returns but backend is unavailable, then reloads once backend recovers", async () => {
    const mock = createMockAdapter();
    mock.probeServer
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    const ctrl = new ConnectivityController(mock.adapter);
    ctrl.markOffline();

    await ctrl.verifyAndReload();
    expect(ctrl.getState()).toBe("server_unreachable");
    expect(mock.reloadPage).not.toHaveBeenCalled();

    // First retry at 1000ms -> still false
    await vi.advanceTimersByTimeAsync(1000);
    expect(ctrl.getState()).toBe("server_unreachable");
    expect(mock.reloadPage).not.toHaveBeenCalled();

    // Second retry at 1500ms -> true -> reloads!
    await vi.advanceTimersByTimeAsync(1500);
    expect(mock.probeServer).toHaveBeenCalledTimes(3);
    expect(mock.reloadPage).toHaveBeenCalledTimes(1);
    ctrl.destroy();
  });

  it("5. Prevents duplicate reloads from concurrent online, focus, and visibilitychange events", async () => {
    const mock = createMockAdapter();
    const ctrl = new ConnectivityController(mock.adapter);
    ctrl.markOffline();

    await Promise.all([
      ctrl.verifyAndReload(),
      ctrl.verifyAndReload(),
      Promise.resolve(ctrl.handlePossibleReconnect()),
    ]);

    expect(mock.reloadPage).toHaveBeenCalledTimes(1);
    ctrl.destroy();
  });

  it("6. Prevents infinite reload loops within cooldown window", async () => {
    const mock = createMockAdapter();
    mock.session.set(LAST_RELOAD_AT_KEY, String(1_000_000 - 2000)); // 2s ago (< 8000ms cooldown)
    const ctrl = new ConnectivityController(mock.adapter);

    ctrl.markOffline();
    await ctrl.verifyAndReload();

    expect(mock.probeServer).toHaveBeenCalledTimes(1);
    expect(mock.reloadPage).not.toHaveBeenCalled();
    expect(ctrl.getState()).toBe("online");
    ctrl.destroy();
  });

  it("7. Waits for an active file upload to finish before reloading", async () => {
    let uploading = true;
    const mock = createMockAdapter({ hasActiveUpload: () => uploading });
    const ctrl = new ConnectivityController(mock.adapter);

    ctrl.markOffline();
    await ctrl.verifyAndReload();
    expect(mock.reloadPage).not.toHaveBeenCalled();
    expect(ctrl.getState()).toBe("reconnecting");

    uploading = false;
    await vi.advanceTimersByTimeAsync(500);
    expect(mock.reloadPage).toHaveBeenCalledTimes(1);
    ctrl.destroy();
  });

  it("8. Clears reload-in-progress flag on clean startup", () => {
    const mock = createMockAdapter();
    mock.session.set(RELOAD_IN_PROGRESS_KEY, "1");
    const ctrl = new ConnectivityController(mock.adapter);
    expect(mock.session.get(RELOAD_IN_PROGRESS_KEY)).toBeUndefined();
    ctrl.destroy();
  });
});
