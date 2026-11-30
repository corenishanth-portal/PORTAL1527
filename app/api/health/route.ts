import { NextResponse } from "next/server";
import { prisma } from "@/backend/db/prisma";

export const dynamic = "force-dynamic";

// In-memory sliding-window rate limiter (30 requests per minute per IP)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 30;
const ipHits = new Map<string, number[]>();

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const prev = ipHits.get(ip) || [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= RATE_MAX) {
    ipHits.set(ip, recent);
    return true;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 1000) {
    // Bound memory
    const firstKey = ipHits.keys().next().value;
    if (firstKey) ipHits.delete(firstKey);
  }
  return false;
}

// Short 3-second cache to shield DB from health-check bursts
let cachedHealth: { ok: boolean; latencyMs: number; expiresAt: number } | null = null;

export async function GET(req: Request) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown";

  if (isRateLimited(ip)) {
    return NextResponse.json(
      { status: "rate_limited", time: new Date().toISOString() },
      { status: 429, headers: { "Retry-After": "60" } }
    );
  }

  const now = Date.now();
  if (cachedHealth && cachedHealth.expiresAt > now) {
    return NextResponse.json(
      {
        status: cachedHealth.ok ? "ok" : "degraded",
        time: new Date().toISOString(),
        db: { ok: cachedHealth.ok, latencyMs: cachedHealth.latencyMs },
      },
      { status: cachedHealth.ok ? 200 : 503 }
    );
  }

  const started = Date.now();
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error("DB timeout")), 3000)
      ),
    ]);
    const latencyMs = Date.now() - started;
    cachedHealth = { ok: true, latencyMs, expiresAt: now + 3000 };

    return NextResponse.json(
      {
        status: "ok",
        time: new Date().toISOString(),
        db: { ok: true, latencyMs },
      },
      { status: 200 }
    );
  } catch (err) {
    const latencyMs = Date.now() - started;
    cachedHealth = null;
    console.error(
      JSON.stringify({
        level: "error",
        route: "GET /api/health",
        message: err instanceof Error ? err.message : "DB unreachable",
        latencyMs,
      })
    );
    return NextResponse.json(
      {
        status: "degraded",
        time: new Date().toISOString(),
        db: { ok: false, latencyMs },
      },
      { status: 503 }
    );
  }
}
