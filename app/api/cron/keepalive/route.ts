import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { dispatchNotification } from "@/lib/dispatcher";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const KEEPALIVE_LOCK_ID = 92837461;
let consecutiveFailures = 0;
let lastAlertSentAt = 0;

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function isAuthorized(req: Request): boolean {
  const expected = process.env.CRON_SECRET || "";
  if (!expected) return false;

  const headerSecret = req.headers.get("x-cron-secret") || "";
  const authHeader = req.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";

  if (headerSecret && constantTimeEquals(headerSecret, expected)) return true;
  if (bearer && constantTimeEquals(bearer, expected)) return true;
  return false;
}

async function recordLog(entry: {
  target: string;
  ok: boolean;
  statusCode: number;
  durationMs: number;
  error?: string;
}) {
  try {
    await prisma.healthCheckLog.create({
      data: {
        target: entry.target,
        ok: entry.ok,
        statusCode: entry.statusCode,
        durationMs: entry.durationMs,
        error: entry.error ? entry.error.slice(0, 300) : null,
      },
    });
    // 7-day retention cleanup (lightweight, runs probabilistically or on each keepalive)
    const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    await prisma.healthCheckLog.deleteMany({
      where: { checkedAt: { lt: cutoff } },
    });
  } catch {
    // Graceful no-op if HealthCheckLog table is not yet migrated
  }
}

async function maybeAlertAdminsOnFailure(reason: string) {
  consecutiveFailures += 1;
  const now = Date.now();
  if (consecutiveFailures < 3) return;
  if (now - lastAlertSentAt < 60 * 60 * 1000) return; // Max 1 alert per hour per incident

  lastAlertSentAt = now;
  try {
    const admins = await prisma.user.findMany({
      where: { status: "ACTIVE", role: { in: ["ADMIN", "SUPER_ADMIN"] } },
      select: { id: true },
    });
    const adminIds = admins.map((a) => a.id);
    if (adminIds.length > 0) {
      await dispatchNotification({
        type: "ADMIN_ALERT",
        title: "System Health Alert: Database Keep-Alive Failed",
        body: `Keep-alive failed ${consecutiveFailures} consecutive times: ${reason.slice(0, 120)}`,
        url: "/dashboard/admin/system-health",
        priority: "URGENT",
        tag: "system-health-db-alert",
        audience: { userIds: adminIds },
      });
    }
  } catch (err) {
    console.error("[keepalive] Admin alert failed:", err instanceof Error ? err.message : String(err));
  }
}

async function handleKeepalive(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const overallStart = Date.now();
  let lockAcquired = false;

  try {
    const lockRows = await withDbRetry(() =>
      prisma.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_lock(${KEEPALIVE_LOCK_ID}) AS locked`
    );
    lockAcquired = Boolean(lockRows?.[0]?.locked);

    if (!lockAcquired) {
      return NextResponse.json(
        { ok: true, skipped: true, reason: "Another keepalive run is active." },
        { status: 200 }
      );
    }

    // 1. SELECT 1 ping
    const pingStart = Date.now();
    await withDbRetry(() => prisma.$queryRaw`SELECT 1`);
    const pingMs = Date.now() - pingStart;

    // 2. Lightweight real query (bounded)
    const queryStart = Date.now();
    const userSample = await withDbRetry(() =>
      prisma.$queryRaw<Array<{ cnt: number }>>`SELECT count(*)::int AS cnt FROM (SELECT id FROM "User" LIMIT 100) t`
    );
    const queryMs = Date.now() - queryStart;

    // 3. Optional self-warm of /api/health if APP_BASE_URL is configured
    let healthStatus: number | null = null;
    let healthMs: number | null = null;
    const baseUrl = process.env.APP_BASE_URL || process.env.NEXT_PUBLIC_APP_URL;
    if (baseUrl) {
      try {
        const hStart = Date.now();
        const res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/health`, {
          cache: "no-store",
          signal: AbortSignal.timeout(4000),
        });
        healthStatus = res.status;
        healthMs = Date.now() - hStart;
      } catch {
        healthStatus = 0;
      }
    }

    const totalMs = Date.now() - overallStart;
    consecutiveFailures = 0;

    await recordLog({
      target: "db_keepalive",
      ok: true,
      statusCode: 200,
      durationMs: totalMs,
    });

    return NextResponse.json({
      ok: true,
      time: new Date().toISOString(),
      pingMs,
      queryMs,
      sampleCount: userSample?.[0]?.cnt ?? 0,
      healthStatus,
      healthMs,
      totalMs,
    });
  } catch (err) {
    const totalMs = Date.now() - overallStart;
    const message = err instanceof Error ? err.message : "Keepalive failure";
    console.error(
      JSON.stringify({
        level: "error",
        route: "/api/cron/keepalive",
        message: message.slice(0, 300),
        totalMs,
      })
    );
    await recordLog({
      target: "db_keepalive",
      ok: false,
      statusCode: 503,
      durationMs: totalMs,
      error: message,
    });
    await maybeAlertAdminsOnFailure(message);

    return NextResponse.json(
      { ok: false, error: "Database keepalive check failed.", totalMs },
      { status: 503 }
    );
  } finally {
    if (lockAcquired) {
      await prisma.$queryRaw`SELECT pg_advisory_unlock(${KEEPALIVE_LOCK_ID})`.catch(() => {});
    }
  }
}

export async function GET(req: Request) {
  return handleKeepalive(req);
}

export async function POST(req: Request) {
  return handleKeepalive(req);
}
