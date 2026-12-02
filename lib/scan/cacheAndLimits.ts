interface HashCacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 200;
const scanHashCache = new Map<string, HashCacheEntry<unknown>>();

export function getCachedScanByHash<T>(sha256: string, namespace: string): T | null {
  if (!sha256) return null;
  const key = `${namespace}:${sha256}`;
  const hit = scanHashCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    scanHashCache.delete(key);
    return null;
  }
  return hit.value as T;
}

export function setCachedScanByHash<T>(sha256: string, namespace: string, value: T): void {
  if (!sha256) return;
  if (scanHashCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = scanHashCache.keys().next().value;
    if (oldestKey) scanHashCache.delete(oldestKey);
  }
  scanHashCache.set(`${namespace}:${sha256}`, {
    value,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

// Per-user burst (1 min) + daily quota tracking (in-memory; resets on cold lambda)
const userMinuteMap = new Map<string, number[]>();
const userDailyMap = new Map<string, { day: string; count: number }>();

const BURST_LIMIT_PER_MIN = 30;
const DEFAULT_DAILY_LIMIT = Number(process.env.SCAN_DAILY_LIMIT_PER_USER || "150") || 150;

export function checkAndConsumeScanQuota(userId: string): {
  allowed: boolean;
  reason?: string;
  remainingToday: number;
} {
  const now = Date.now();
  const recent = (userMinuteMap.get(userId) || []).filter((ts) => now - ts < 60_000);
  if (recent.length >= BURST_LIMIT_PER_MIN) {
    return {
      allowed: false,
      reason: "Too many scan requests per minute. Please wait a moment.",
      remainingToday: 0,
    };
  }
  recent.push(now);
  userMinuteMap.set(userId, recent);

  const today = new Date().toISOString().slice(0, 10);
  const daily = userDailyMap.get(userId);
  const currentCount = daily && daily.day === today ? daily.count : 0;
  if (currentCount >= DEFAULT_DAILY_LIMIT) {
    return {
      allowed: false,
      reason: `Daily AI scan limit (${DEFAULT_DAILY_LIMIT}) reached for today.`,
      remainingToday: 0,
    };
  }
  userDailyMap.set(userId, { day: today, count: currentCount + 1 });
  return { allowed: true, remainingToday: DEFAULT_DAILY_LIMIT - (currentCount + 1) };
}

// Global concurrency limiter (prevents Lambda memory/429 spikes)
let activeWorkers = 0;
const MAX_CONCURRENT_SCANS = 4;
const waitQueue: Array<() => void> = [];

export async function withScanConcurrencyLimit<T>(fn: () => Promise<T>): Promise<T> {
  if (activeWorkers >= MAX_CONCURRENT_SCANS) {
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeWorkers++;
  try {
    return await fn();
  } finally {
    activeWorkers--;
    const next = waitQueue.shift();
    if (next) next();
  }
}

export function logScanUsage(meta: {
  requestId: string;
  userId: string;
  kind: string;
  provider: string;
  model?: string;
  durationMs: number;
  cacheHit: boolean;
  ok: boolean;
}): void {
  // Structured usage log: counts/timings only, never PII or document contents
  console.info(
    JSON.stringify({
      event: "SCAN_USAGE",
      timestamp: new Date().toISOString(),
      ...meta,
    })
  );
}
