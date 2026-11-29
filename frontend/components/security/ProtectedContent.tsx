"use client";

import React, { useEffect, useState, useCallback, useMemo } from "react";
import { ShieldAlert } from "lucide-react";

export interface ProtectedContentProps {
  children: React.ReactNode;
  parentName?: string | null;
  userId?: string | null;
  enabled?: boolean;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

/**
 * Web-level screenshot & content protection wrapper for the Parent Portal only.
 * Note: Browsers cannot block OS-level screenshot tools; native FLAG_SECURE is
 * enabled when running inside a Capacitor shell with AndroidSecureScreen / PrivacyScreen.
 */
export default function ProtectedContent({
  children,
  parentName,
  userId,
  enabled = true,
}: ProtectedContentProps) {
  const [showWarning, setShowWarning] = useState(false);
  const [isConcealed, setIsConcealed] = useState(false);
  const [timestamp, setTimestamp] = useState<string>(() => new Date().toLocaleString());

  const triggerSecurityNotice = useCallback(() => {
    setShowWarning(true);
    setTimeout(() => setShowWarning(false), 3500);
  }, []);

  // Refresh watermark timestamp every 60s
  useEffect(() => {
    if (!enabled) return;
    setTimestamp(new Date().toLocaleString());
    const interval = setInterval(() => {
      setTimestamp(new Date().toLocaleString());
    }, 60_000);
    return () => clearInterval(interval);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    // 1. Native Capacitor / Android FLAG_SECURE activation (no package install required)
    const setNativeSecure = (active: boolean): boolean => {
      try {
        const win = window as unknown as {
          AndroidSecureScreen?: { setSecureMode: (enabled: boolean) => void };
          Capacitor?: {
            Plugins?: {
              PrivacyScreen?: { enable: () => Promise<void>; disable: () => Promise<void> };
            };
          };
        };
        if (win.AndroidSecureScreen?.setSecureMode) {
          win.AndroidSecureScreen.setSecureMode(active);
          return true;
        }
        if (win.Capacitor?.Plugins?.PrivacyScreen) {
          if (active) {
            win.Capacitor.Plugins.PrivacyScreen.enable().catch(() => {});
          } else {
            win.Capacitor.Plugins.PrivacyScreen.disable().catch(() => {});
          }
          return true;
        }
      } catch {}
      return false;
    };

    if (!setNativeSecure(true)) {
      const retryTimer = setInterval(() => {
        if (setNativeSecure(true)) clearInterval(retryTimer);
      }, 300);
      setTimeout(() => clearInterval(retryTimer), 4000);
    }

    document.body.classList.add("parent-portal-secure");

    // 2. Visibility, window blur, and pagehide concealment
    const handleVisibilityChange = () => {
      setIsConcealed(document.visibilityState === "hidden");
    };
    const handleWindowBlur = () => setIsConcealed(true);
    const handleWindowFocus = () => setIsConcealed(false);
    const handlePageHide = () => setIsConcealed(true);
    const handlePageShow = () => setIsConcealed(false);

    // 3. Multi-touch 3-finger screenshot gesture detection
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches && e.touches.length >= 3) {
        setIsConcealed(true);
        triggerSecurityNotice();
      }
    };

    // 4. Intercept PrintScreen, Ctrl/Cmd+P, Ctrl/Cmd+S, Ctrl/Cmd+Shift+S, Cmd+Shift+3/4/5
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || "").toLowerCase();
      const mod = e.ctrlKey || e.metaKey;

      if (e.key === "PrintScreen") {
        e.preventDefault();
        try {
          if (navigator.clipboard?.writeText) {
            navigator.clipboard.writeText("").catch(() => {});
          }
        } catch {}
        setIsConcealed(true);
        triggerSecurityNotice();
        return;
      }

      if (mod && (key === "p" || key === "s")) {
        e.preventDefault();
        if (e.shiftKey) setIsConcealed(true);
        triggerSecurityNotice();
        return;
      }

      if (e.metaKey && e.shiftKey && (key === "3" || key === "4" || key === "5")) {
        e.preventDefault();
        setIsConcealed(true);
        triggerSecurityNotice();
      }
    };

    // 5. Disable right-click, copy, and drag on protected areas (keep inputs usable)
    const handleContextMenu = (e: MouseEvent) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      triggerSecurityNotice();
    };

    const handleCopy = (e: ClipboardEvent) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
      triggerSecurityNotice();
    };

    const handleDragStart = (e: DragEvent) => {
      if (isEditableTarget(e.target)) return;
      e.preventDefault();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("focus", handleWindowFocus);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("contextmenu", handleContextMenu, true);
    document.addEventListener("copy", handleCopy, true);
    document.addEventListener("dragstart", handleDragStart, true);

    return () => {
      setNativeSecure(false);
      document.body.classList.remove("parent-portal-secure");
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("focus", handleWindowFocus);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("copy", handleCopy, true);
      document.removeEventListener("dragstart", handleDragStart, true);
    };
  }, [enabled, triggerSecurityNotice]);

  const watermarkText = useMemo(() => {
    const safeName = (parentName || "Parent").replace(/[<>&"']/g, "");
    const safeId = (userId || "ID").slice(-8).replace(/[<>&"']/g, "");
    return `${safeName} • ${safeId} • ${timestamp}`;
  }, [parentName, userId, timestamp]);

  const watermarkSvgDataUrl = useMemo(() => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="340" height="220"><text x="20" y="120" fill="rgba(128,128,128,0.16)" font-family="sans-serif" font-size="13" font-weight="600" transform="rotate(-30 170 110)">${watermarkText}</text></svg>`;
    return `url("data:image/svg+xml;utf8,${encodeURIComponent(svg)}")`;
  }, [watermarkText]);

  if (!enabled) {
    return <>{children}</>;
  }

  return (
    <div className="parent-protected-root" style={{ position: "relative" }}>
      <div
        style={{
          filter: isConcealed ? "blur(20px)" : "none",
          transition: "filter 120ms ease",
        }}
      >
        {children}
      </div>

      {/* Diagonal repeating semi-transparent watermark */}
      <div
        aria-hidden="true"
        style={{
          position: "fixed",
          inset: 0,
          pointerEvents: "none",
          zIndex: 9990,
          backgroundImage: watermarkSvgDataUrl,
          backgroundRepeat: "repeat",
        }}
      />

      {/* Concealment overlay on hidden/blur/pagehide/PrintScreen */}
      {isConcealed && (
        <div
          aria-hidden="true"
          onClick={() => setIsConcealed(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 99998,
            backgroundColor: "rgba(6, 10, 40, 0.96)",
            backdropFilter: "blur(24px)",
            WebkitBackdropFilter: "blur(24px)",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            color: "#ffffff",
            padding: "1.5rem",
            textAlign: "center",
            cursor: "pointer",
          }}
        >
          <ShieldAlert size={36} color="#f2b84b" style={{ marginBottom: "0.75rem" }} />
          <h3 style={{ fontSize: "1.15rem", fontWeight: 700, margin: "0 0 0.4rem" }}>
            Parent Portal • Protected View
          </h3>
          <p style={{ fontSize: "0.86rem", color: "rgba(255,255,255,0.75)", margin: "0 0 1rem", maxWidth: "340px" }}>
            Content is hidden while the window is inactive or capture keys are pressed.
          </p>
          <span style={{ fontSize: "0.78rem", color: "#f2b84b", fontWeight: 600 }}>
            Click or focus window to resume
          </span>
        </div>
      )}

      {/* Security Notice Toast */}
      {showWarning && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            bottom: "max(1.5rem, calc(env(safe-area-inset-bottom) + 1rem))",
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 99999,
            backgroundColor: "#060a28",
            border: "1px solid rgba(242, 184, 75, 0.5)",
            borderRadius: "12px",
            padding: "0.75rem 1.25rem",
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            color: "#ffffff",
            boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.5)",
            fontSize: "0.85rem",
            fontWeight: 600,
            maxWidth: "90vw",
          }}
        >
          <ShieldAlert size={20} color="#f2b84b" style={{ flexShrink: 0 }} />
          <span>Capture, printing, and copying are restricted in the Parent Portal.</span>
        </div>
      )}

      <style jsx global>{`
        body.parent-portal-secure {
          -webkit-user-select: none !important;
          user-select: none !important;
          -webkit-touch-callout: none !important;
        }
        body.parent-portal-secure input,
        body.parent-portal-secure textarea,
        body.parent-portal-secure select,
        body.parent-portal-secure [contenteditable="true"] {
          -webkit-user-select: text !important;
          user-select: text !important;
        }
        @media print {
          body {
            display: none !important;
            visibility: hidden !important;
          }
        }
      `}</style>
    </div>
  );
}
