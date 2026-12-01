import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { prisma } from "@/backend/db/prisma";
import { getFirebaseAdminStatus, sendFcmMulticast } from "@/lib/firebaseAdmin";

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

function buildAudienceWhere(audience: AudienceFilter, classId?: string | null): Prisma.PushSubscriptionWhereInput {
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

  return {
    isActive: true,
    user: baseUserWhere,
  };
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
    prisma.pushSubscription.findMany({
      where: buildAudienceWhere(audience, classId),
      select: {
        userId: true,
        token: true,
      },
    }),
    req.nextUrl.searchParams.get("includeClasses") === "1"
      ? prisma.class.findMany({
          where: { isActive: true },
          select: { id: true, name: true, section: true },
          orderBy: [{ name: "asc" }, { section: "asc" }],
        })
      : Promise.resolve(undefined),
  ]);

  const fcmSubs = subs.filter((s) => Boolean(s.token && !s.token.startsWith("http")));
  const userCount = new Set(fcmSubs.map((s) => s.userId)).size;
  const deviceCount = fcmSubs.length;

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
  if (!fbStatus.app) {
    return NextResponse.json(
      {
        success: false,
        error:
          fbStatus.error ||
          "Firebase Admin SDK is not configured. Check FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, and FIREBASE_PRIVATE_KEY.",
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

  const subs = await prisma.pushSubscription.findMany({
    where: buildAudienceWhere(audience, classId),
    select: {
      userId: true,
      token: true,
    },
  });

  const fcmSubs = subs.filter((s) => Boolean(s.token && !s.token.startsWith("http")));
  const tokens = Array.from(new Set(fcmSubs.map((s) => s.token as string)));
  const totalUsers = new Set(fcmSubs.map((s) => s.userId)).size;
  const totalDevices = tokens.length;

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

  void (async () => {
    try {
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

      const status: BroadcastJobStatus = {
        jobId,
        status: result.configured ? "completed" : "failed",
        audience,
        totalUsers,
        totalDevices,
        delivered: result.successCount,
        failed: result.failureCount,
        removedTokens: result.removedTokens,
        durationMs: result.durationMs,
        sentBy: session.user.id,
        createdAt,
        error: result.error,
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
          delivered: result.successCount,
          failed: result.failureCount,
          removedTokens: result.removedTokens,
          durationMs: result.durationMs,
        })
      );

      await prisma.notification
        .create({
          data: {
            userId: session.user.id,
            title: `Admin Test Push Broadcast (${audience})`,
            content: `Sent by ${session.user.name || session.user.email || session.user.id} [audience=${audience}${classId ? `, classId=${classId}` : ""}] to ${totalUsers} user(s) / ${totalDevices} device(s). Delivered: ${result.successCount}, Failed: ${result.failureCount}, Removed invalid tokens: ${result.removedTokens}.`,
            body: `Audience: ${audience}. Delivered: ${result.successCount}, Failed: ${result.failureCount}.`,
            type: "SYSTEM",
            category: "GENERAL",
            isRead: true,
          },
        })
        .catch((auditErr) => {
          console.warn("[admin/push/broadcast-test] Audit record note:", auditErr);
        });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      broadcastJobs.set(jobId, {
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
      });
    }
  })();

  return NextResponse.json(
    {
      success: true,
      queued: true,
      jobId,
      audience,
      totalUsers,
      totalDevices,
    },
    { status: 202 }
  );
}
