"use client";

const DB_NAME = "srt_portal_dashboard_swr_v1";
const STORE_NAME = "bootstrap_cache";

export interface CachedBootstrapPayload {
  userId: string;
  role: string;
  stats: unknown;
  unread: unknown;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IDB open error"));
  });
}

export async function getCachedDashboardBootstrap(
  userId: string,
  role: string
): Promise<CachedBootstrapPayload | null> {
  if (!userId) return null;
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(`${userId}:${role.toUpperCase()}`);
      req.onsuccess = () => resolve((req.result as CachedBootstrapPayload) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function setCachedDashboardBootstrap(
  userId: string,
  role: string,
  stats: unknown,
  unread: unknown
): Promise<void> {
  if (!userId) return;
  const activeKey = `${userId}:${role.toUpperCase()}`;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      // Evict any prior user or role keys so stale cross-user/cross-role cache never lingers
      const keysReq = store.getAllKeys();
      keysReq.onsuccess = () => {
        const existingKeys = keysReq.result || [];
        for (const k of existingKeys) {
          if (k !== activeKey) {
            store.delete(k);
          }
        }
        store.put(
          {
            userId,
            role: role.toUpperCase(),
            stats,
            unread,
            savedAt: Date.now(),
          } satisfies CachedBootstrapPayload,
          activeKey
        );
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore IDB quota/private-mode errors
  }
}

export async function clearAllDashboardCaches(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
  try {
    if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage({ type: "CLEAR_CACHES" });
    }
  } catch {
    // Ignore
  }
}
