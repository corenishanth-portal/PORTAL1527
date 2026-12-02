export const dynamic = "force-dynamic";
export const maxDuration = 10;

import { NextRequest, NextResponse } from "next/server";
import { requireSession, jsonError } from "@/lib/auth/routeAuth";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { invalidatePopupCache } from "@/lib/notifications/popupCache";

const MAX_ACK_BATCH = 100;

/**
 * POST /api/notifications/popup/ack
 * Atomically marks the authenticated user's displayed popup notifications as seen (`popupSeenAt`).
 * Idempotent, rejects cross-user IDs with 403, and caps batch size at 100.
 */
export async function POST(req: NextRequest) {
  const auth = await requireSession(req);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const body = await req.json().catch(() => null);
    const rawIds = body?.ids;

    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      return jsonError(400, "ids must be a non-empty array.", auth.requestId);
    }

    const ids = Array.from(
      new Set(
        rawIds
          .filter((id): id is string => typeof id === "string")
          .map((id) => id.trim())
          .filter(Boolean)
      )
    );

    if (ids.length === 0) {
      return jsonError(400, "ids must contain valid string IDs.", auth.requestId);
    }

    if (ids.length > MAX_ACK_BATCH) {
      return jsonError(
        400,
        `Cannot acknowledge more than ${MAX_ACK_BATCH} notifications at once.`,
        auth.requestId
      );
    }

    // IDOR guard: reject if any supplied ID belongs to a different user
    const foreignRow = await withDbRetry(() =>
      prisma.notification.findFirst({
        where: {
          id: { in: ids },
          NOT: { userId: auth.user.id },
        },
        select: { id: true },
      })
    );

    if (foreignRow) {
      return jsonError(403, "Forbidden: Cannot acknowledge another user's notifications.", auth.requestId);
    }

    const now = new Date();
    const result = await withDbRetry(() =>
      prisma.notification.updateMany({
        where: {
          id: { in: ids },
          userId: auth.user.id,
          popupSeenAt: null,
        },
        data: {
          popupSeenAt: now,
        },
      })
    );

    invalidatePopupCache(auth.user.id);

    return NextResponse.json(
      {
        ok: true,
        acknowledgedCount: result.count,
        serverTime: now.toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error(`[POST /api/notifications/popup/ack][${auth.requestId}] Error:`, err);
    return jsonError(500, "Failed to acknowledge popup notifications.", auth.requestId, {
      "Cache-Control": "no-store",
    });
  }
}
