"use client";

import { useEffect, useState } from "react";
import { WifiOff, Wifi, RefreshCw } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import {
  ConnectivityController,
  createBrowserConnectivityAdapter,
  restoreUnsavedFormDrafts,
  type ConnectivityState,
} from "@/frontend/lib/connectivity/connectivityManager";

export default function OfflineBanner() {
  const [connState, setConnState] = useState<ConnectivityState>("online");

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Restore any form drafts backed up prior to an automatic reconnection reload
    restoreUnsavedFormDrafts();

    const adapter = createBrowserConnectivityAdapter((nextState) => {
      setConnState(nextState);
    });
    const controller = new ConnectivityController(adapter);
    setConnState(controller.getState());

    const onOffline = () => controller.markOffline();
    const onOnline = () => controller.handlePossibleReconnect();
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        controller.handlePossibleReconnect();
      }
    };
    const onFocus = () => controller.handlePossibleReconnect();

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);

    let netListenerRemove: (() => Promise<void>) | null = null;
    let appListenerRemove: (() => Promise<void>) | null = null;

    if (Capacitor.isNativePlatform()) {
      import("@capacitor/network")
        .then(async ({ Network }) => {
          const status = await Network.getStatus().catch(() => null);
          if (status && !status.connected) {
            controller.markOffline();
          }
          const handle = await Network.addListener("networkStatusChange", (st) => {
            if (!st.connected) {
              controller.markOffline();
            } else {
              controller.handlePossibleReconnect();
            }
          });
          netListenerRemove = () => handle.remove();
        })
        .catch(() => {});

      import("@capacitor/app")
        .then(async ({ App }) => {
          const handle = await App.addListener("appStateChange", ({ isActive }) => {
            if (isActive) {
              controller.handlePossibleReconnect();
            }
          });
          appListenerRemove = () => handle.remove();
        })
        .catch(() => {});
    }

    return () => {
      controller.destroy();
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      if (netListenerRemove) void netListenerRemove();
      if (appListenerRemove) void appListenerRemove();
    };
  }, []);

  if (connState === "online") {
    return null;
  }

  const isOffline = connState === "offline";
  const isWaitingServer = connState === "server_unreachable";
  const isReconnecting = connState === "reconnecting";

  const backgroundColor = isOffline
    ? "#ef4444"
    : isWaitingServer
    ? "#f59e0b"
    : "#10b981";

  return (
    <aside
      aria-label="Network status banner"
      role="status"
      data-testid="connectivity-banner"
      data-connectivity-state={connState}
      style={{
        position: "fixed",
        top: "max(12px, env(safe-area-inset-top, 12px))",
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 99999,
        display: "flex",
        alignItems: "center",
        gap: "8px",
        padding: "8px 16px",
        borderRadius: "9999px",
        fontSize: "13px",
        fontWeight: 600,
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.2)",
        transition: "all 0.25s ease",
        backgroundColor,
        color: "#ffffff",
        maxWidth: "calc(100vw - 24px)",
      }}
    >
      {isOffline ? (
        <>
          <WifiOff size={16} />
          <span>You are offline</span>
        </>
      ) : isWaitingServer ? (
        <>
          <RefreshCw size={16} />
          <span>Connection restored — waiting for server...</span>
        </>
      ) : isReconnecting ? (
        <>
          <RefreshCw size={16} />
          <span>Connection restored — verifying...</span>
        </>
      ) : (
        <>
          <Wifi size={16} />
          <span>Connection restored — refreshing...</span>
        </>
      )}
    </aside>
  );
}
