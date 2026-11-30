"use client";

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms?: string[];
  readonly userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform?: string;
  }>;
  prompt(): Promise<void>;
}

type Listener = () => void;

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
let appInstalled = false;
let initialized = false;
const listeners = new Set<Listener>();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {}
  }
}

export function initInstallPromptCapture(): void {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;

  window.addEventListener("beforeinstallprompt", (e: Event) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    appInstalled = true;
    notifyListeners();
  });
}

export function getDeferredInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferredInstallPrompt;
}

export function isAppInstalledFlag(): boolean {
  return appInstalled;
}

export function clearDeferredInstallPrompt(): void {
  deferredInstallPrompt = null;
  notifyListeners();
}

export function subscribeInstallPrompt(listener: Listener): () => void {
  initInstallPromptCapture();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
