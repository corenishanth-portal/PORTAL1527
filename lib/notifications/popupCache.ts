interface PopupCacheEntry<T> {
  value: T;
  expiresAt: number;
}

const POPUP_CACHE_TTL_MS = 15_000;
const popupCache = new Map<string, PopupCacheEntry<unknown>>();

export async function withPopupPageCache<T>(
  userId: string,
  limit: number,
  loader: () => Promise<T>
): Promise<T> {
  if (process.env.VITEST || process.env.NODE_ENV === "test") {
    return loader();
  }

  const key = `${userId}:${limit}`;
  const now = Date.now();
  const hit = popupCache.get(key);
  if (hit && hit.expiresAt > now) {
    return hit.value as T;
  }

  const value = await loader();
  if (popupCache.size > 500) {
    popupCache.clear();
  }
  popupCache.set(key, { value, expiresAt: now + POPUP_CACHE_TTL_MS });
  return value;
}

export function invalidatePopupCache(userId?: string): void {
  if (!userId) {
    popupCache.clear();
    return;
  }
  const prefix = `${userId}:`;
  for (const key of popupCache.keys()) {
    if (key.startsWith(prefix)) {
      popupCache.delete(key);
    }
  }
}
