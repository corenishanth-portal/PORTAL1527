import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import webpush from "web-push";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { prisma } from "@/backend/db/prisma";
import { resolveVapidCredentials } from "@/backend/services/push/webPushService";
import { getFirebaseAdminStatus, sendFcmMulticast } from "@/lib/firebaseAdmin";
import { invalidateAllStatsCaches } from "@/backend/services/stats/cache";

const {
  publicKey: VAPID_PUBLIC_KEY,
  privateKey: VAPID_PRIVATE_KEY,
  subject: VAPID_SUBJECT,
} = resolveVapidCredentials();

let vapidReady = false;
try {
  if (VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    vapidReady = true;
  }
} catch {}

export const dynamic = "force-dynamic";

type AudienceFilter = "all" | "teachers" | "parents" | "staff" | "class";

type BroadcastJobStatus = {
  jobId: string;
  status: "queued" | "completed" | "failed";
  audience: AudienceFilter;
  totalUsers: number;
  totalDevices: number;
  delivered: number;
  failed: number;
  removedTokens: number;
  durationMs: number;
  sentBy: string;
  createdAt: string;
  error?: string;
};

const RATE_LIMIT_MS = 60_000;
const JOB_TTL_MS = 15 * 60_000;
const lastBroadcastByAdmin = new Map<string, number>();
const broadcastJobs = new Map<string, BroadcastJobStatus>();

function isAdminRole(role?: string | null): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

function normalizeAudience(value?: string | null): AudienceFilter {
  const v = (value || "all").toLowerCase();
  if (v === "teachers" || v === "parents" || v === "staff" || v === "class") {
    return v;
  }
  return "all";
}

function buildUserAudienceWhere(audience: AudienceFilter, classId?: string | null): Prisma.UserWhereInput {
  const baseUserWhere: Prisma.UserWhereInput = {
    notificationsEnabled: true,
    status: "ACTIVE",
  };

  if (audience === "teachers") {
    baseUserWhere.role = "TEACHER";
  } else if (audience === "parents") {
    baseUserWhere.role = "PARENT";
  } else if (audience === "staff") {
    baseUserWhere.role = { in: ["STAFF", "NON_TEACHING_STAFF"] };
  } else if (audience === "class" && classId) {
    baseUserWhere.OR = [
      {
        teacher: {
          classes: { some: { id: classId } },
        },
      },
      {
        parent: {
          children: {
            some: {
              student: { classId, isActive: true },
            },
          },
        },
      },
    ];
  }

  return baseUserWhere;
}

interface UnifiedBroadcastTarget {
  id: string;
  userId: string | null;
  token?: string | null;
  endpoint?: string | null;
  p256dh?: string | null;
  auth?: string | null;
}

async function collectUnifiedAudienceTargets(
  audience: AudienceFilter,
  classId?: string | null
): Promise<UnifiedBroadcastTarget[]> {
  const userWhere = buildUserAudienceWhere(audience, classId);
  const [primarySubs, pwaSubs, registrySubs] = await Promise.all([
    prisma.pushSubscription.findMany({
      where: { isActive: true, user: userWhere },
      select: {
        id: true,
        userId: true,
        token: true,
        endpoint: true,
        p256dh: true,
        auth: true,
      },
    }),
    prisma.pwaSubscription
      .findMany({
        where: { user: userWhere },
        select: {
          id: true,
          userId: true,
          endpoint: true,
          p256dhKey: true,
          authKey: true,
        },
      })
      .catch(() => []),
    prisma.deviceNotificationsRegistry
      .findMany({
        where: { user: userWhere },
        select: {
          id: true,
          userId: true,
          endpoint: true,
          p256dh: true,
          auth: true,
        },
      })
      .catch(() => []),
  ]);

  const byKey = new Map<string, UnifiedBroadcastTarget>();
  for (const s of primarySubs) {
    const key = s.endpoint || s.token || s.id;
    byKey.set(key, s);
  }
  for (const s of pwaSubs) {
    if (s.endpoint && !byKey.has(s.endpoint)) {
      byKey.set(s.endpoint, {
        id: s.id,
        userId: s.userId,
        endpoint: s.endpoint,
        p256dh: s.p256dhKey,
        auth: s.authKey,
      });
    }
  }
  for (const s of registrySubs) {
    if (s.endpoint && !byKey.has(s.endpoint)) {
      byKey.set(s.endpoint, {
        id: s.id,
        userId: s.userId,
        endpoint: s.endpoint,
        p256dh: s.p256dh,
        auth: s.auth,
      });
    }
  }
  return Array.from(byKey.values());
}

function pruneOldJobs() {
  const cutoff = Date.now() - JOB_TTL_MS;
  for (const [id, job] of broadcastJobs.entries()) {
    if (new Date(job.createdAt).getTime() < cutoff) {
      broadcastJobs.delete(id);
    }
  }
}

export async function GET(req: NextRequest) {
  const session = await getCachedServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(session.user.role)) {
    return NextResponse.json({ error: "Forbidden: Admin access required" }, { status: 403 });
  }

  const jobId = req.nextUrl.searchParams.get("jobId");
  if (jobId) {
    const job = broadcastJobs.get(jobId);
    if (!job) {
      return NextResponse.json({ error: "Broadcast job not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, ...job });
  }

  const audience = normalizeAudience(req.nextUrl.searchParams.get("audience"));
  const classId = req.nextUrl.searchParams.get("classId");

  const [subs, classes] = await Promise.all([
    collectUnifiedAudienceTargets(audience, classId),
    req.nextUrl.searchParams.get("includeClasses") === "1"
      ? prisma.class.findMany({
          where: { isActive: true },
          select: { id: true, name: true, section: true },
          orderBy: [{ name: "asc" }, { section: "asc" }],
        })
      : Promise.resolve(undefined),
  ]);

  const activeSubs = subs.filter(
    (s) =>
      Boolean(s.token && !s.token.startsWith("http")) ||
      Boolean(s.endpoint && s.endpoint.startsWith("http") && s.p256dh && s.auth)
  );
  const userCount = new Set(activeSubs.map((s) => s.userId).filter(Boolean)).size;
  const deviceCount = activeSubs.length;

  return NextResponse.json({
    success: true,
    audience,
    userCount,
    deviceCount,
    ...(classes ? { classes } : {}),
  });
}

export async function POST(req: NextRequest) {
  const session = await getCachedServerSession();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isAdminRole(session.user.role)) {
    return NextResponse.json({ error: "Forbidden: Admin access required" }, { status: 403 });
  }

  const now = Date.now();
  const lastRun = lastBroadcastByAdmin.get(session.user.id) ?? 0;
  const elapsed = now - lastRun;
  if (elapsed < RATE_LIMIT_MS) {
    const retryAfterSeconds = Math.ceil((RATE_LIMIT_MS - elapsed) / 1000);
    return NextResponse.json(
      {
        success: false,
        error: `Rate limit exceeded. Please wait ${retryAfterSeconds}s before sending another broadcast.`,
        retryAfterSeconds,
      },
      { status: 429 }
    );
  }

  const fbStatus = getFirebaseAdminStatus();
  if (!fbStatus.app && !vapidReady) {
    return NextResponse.json(
      {
        success: false,
        error:
          fbStatus.error ||
          "Push delivery is not configured. Check Firebase Admin or VAPID keys.",
      },
      { status: 503 }
    );
  }

  let customTitle = "SRT Portal — Test Broadcast";
  let customBody = "High-priority admin test notification across active portal devices.";
  let audience: AudienceFilter = "all";
  let classId: string | null = null;

  try {
    const body = await req.json().catch(() => null);
    if (body?.title && typeof body.title === "string") {
      customTitle = body.title.slice(0, 120);
    }
    if (body?.body && typeof body.body === "string") {
      customBody = body.body.slice(0, 300);
    }
    if (body?.audience && typeof body.audience === "string") {
      audience = normalizeAudience(body.audience);
    }
    if (body?.classId && typeof body.classId === "string") {
      classId = body.classId;
    }
  } catch {
    // Use defaults
  }

  const [subs, audienceUsers] = await Promise.all([
    collectUnifiedAudienceTargets(audience, classId),
    prisma.user.findMany({
      where: buildUserAudienceWhere(audience, classId),
      select: { id: true },
    }),
  ]);

  const fcmSubs = subs.filter((s) => Boolean(s.token && !s.token.startsWith("http")));
  const webPushSubs = subs.filter((s) =>
    Boolean(s.endpoint && s.endpoint.startsWith("http") && s.p256dh && s.auth)
  );
  const tokens = Array.from(new Set(fcmSubs.map((s) => s.token as string)));
  const totalUsers = new Set([...fcmSubs, ...webPushSubs].map((s) => s.userId).filter(Boolean)).size;
  const totalDevices = tokens.length + webPushSubs.length;

  lastBroadcastByAdmin.set(session.user.id, now);
  pruneOldJobs();

  const jobId = randomUUID();
  const createdAt = new Date().toISOString();

  broadcastJobs.set(jobId, {
    jobId,
    status: "queued",
    audience,
    totalUsers,
    totalDevices,
    delivered: 0,
    failed: 0,
    removedTokens: 0,
    durationMs: 0,
    sentBy: session.user.id,
    createdAt,
  });

  const startMs = Date.now();
  try {
    let delivered = 0;
    let failed = 0;
    let removedTokens = 0;
    let fcmError: string | undefined;

    if (tokens.length > 0) {
      const result = await sendFcmMulticast(tokens, {
        title: customTitle,
        body: customBody,
        url: "/dashboard",
        tag: "admin-broadcast-test",
        data: {
          type: "ADMIN_BROADCAST_TEST",
          audience,
          sentBy: session.user.id,
          jobId,
        },
      });
      delivered += result.successCount;
      failed += result.failureCount;
      removedTokens += result.removedTokens;
      if (!result.configured) fcmError = result.error;
    }

    if (webPushSubs.length > 0 && vapidReady) {
      const uniqueTag = `admin-broadcast-${jobId}`;
      const webPayload = JSON.stringify({
        title: customTitle,
        body: customBody,
        icon: "/icon-192x192.png",
        badge: "/badge-72x72.png",
        url: "/dashboard",
        tag: uniqueTag,
        renotify: true,
        requireInteraction: true,
        vibrate: [200, 100, 200],
        priority: "high",
        data: {
          url: "/dashboard",
          tag: uniqueTag,
          type: "ADMIN_BROADCAST_TEST",
          audience,
          jobId,
          timestamp: Date.now(),
        },
      });
      const expiredEndpoints: string[] = [];
      await Promise.all(
        webPushSubs.map(async (sub) => {
          try {
            await webpush.sendNotification(
              { endpoint: sub.endpoint!, keys: { p256dh: sub.p256dh!, auth: sub.auth! } },
              webPayload,
              {
                TTL: 86400,
                urgency: "high",
                headers: { Urgency: "high" },
              }
            );
            delivered += 1;
          } catch (wpErr: unknown) {
            failed += 1;
            const statusCode = (wpErr as { statusCode?: number })?.statusCode;
            if ((statusCode === 403 || statusCode === 404 || statusCode === 410) && sub.endpoint) {
              expiredEndpoints.push(sub.endpoint);
            }
          }
        })
      );
      if (expiredEndpoints.length > 0) {
        removedTokens += expiredEndpoints.length;
        await Promise.allSettled([
          prisma.pushSubscription.updateMany({
            where: { endpoint: { in: expiredEndpoints } },
            data: { isActive: false },
          }),
          prisma.pwaSubscription.deleteMany({
            where: { endpoint: { in: expiredEndpoints } },
          }),
          prisma.deviceNotificationsRegistry.deleteMany({
            where: { endpoint: { in: expiredEndpoints } },
          }),
        ]);
      }
    }

    const durationMs = Date.now() - startMs;
    const status: BroadcastJobStatus = {
      jobId,
      status: delivered > 0 || totalDevices === 0 || !fcmError ? "completed" : "failed",
      audience,
      totalUsers,
      totalDevices,
      delivered,
      failed,
      removedTokens,
      durationMs,
      sentBy: session.user.id,
      createdAt,
      error: fcmError,
    };
    broadcastJobs.set(jobId, status);

    console.info(
      JSON.stringify({
        event: "ADMIN_PUSH_BROADCAST_TEST",
        jobId,
        audience,
        classId,
        adminUserId: session.user.id,
        adminRole: session.user.role,
        timestamp: createdAt,
        totalUsers,
        totalDevices,
        delivered,
        failed,
        removedTokens,
        durationMs,
      })
    );

    const recipientIds = audienceUsers
      .map((u) => u.id)
      .filter((id) => id !== session.user.id);

    if (recipientIds.length > 0) {
      await prisma.notification
        .createMany({
          data: recipientIds.map((uid) => ({
            userId: uid,
            title: customTitle,
            content: customBody,
            body: customBody,
            type: "SYSTEM",
            category: "GENERAL",
            priority: "URGENT",
            link: "/dashboard",
            isRead: false,
            dedupeKey: `admin-broadcast-${jobId}-${uid}`,
          })),
        })
        .catch((recErr) => {
          console.warn("[admin/push/broadcast-test] Recipient notification note:", recErr);
        });
    }

    await prisma.notification
      .create({
        data: {
          userId: session.user.id,
          title: `Admin Test Push Broadcast (${audience})`,
          content: `Sent by ${session.user.name || session.user.email || session.user.id} [audience=${audience}${classId ? `, classId=${classId}` : ""}] to ${totalUsers} user(s) / ${totalDevices} device(s). Delivered: ${delivered}, Failed: ${failed}, Removed invalid tokens: ${removedTokens}.`,
          body: `Audience: ${audience}. Delivered: ${delivered}, Failed: ${failed}.`,
          type: "SYSTEM",
          category: "GENERAL",
          isRead: true,
        },
      })
      .catch((auditErr) => {
        console.warn("[admin/push/broadcast-test] Audit record note:", auditErr);
      });

    await invalidateAllStatsCaches().catch(() => {});

    return NextResponse.json({ success: true, ...status }, { status: 200 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const failedStatus: BroadcastJobStatus = {
      jobId,
      status: "failed",
      audience,
      totalUsers,
      totalDevices,
      delivered: 0,
      failed: totalDevices,
      removedTokens: 0,
      durationMs: Date.now() - now,
      sentBy: session.user.id,
      createdAt,
      error: msg,
    };
    broadcastJobs.set(jobId, failedStatus);
    return NextResponse.json({ success: false, ...failedStatus }, { status: 500 });
  }
}
