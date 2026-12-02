export const dynamic = "force-dynamic";
export const maxDuration = 10;

import { NextRequest, NextResponse } from "next/server";
import { requireSession, jsonError } from "@/lib/auth/routeAuth";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { ServerTimer } from "@/lib/perf/serverTimer";
import { withPopupPageCache } from "@/lib/notifications/popupCache";

interface PopupCursor {
  createdAt: string;
  id: string;
}

function decodeCursor(raw: string | null): PopupCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      parsed &&
      typeof parsed.createdAt === "string" &&
      typeof parsed.id === "string" &&
      !isNaN(new Date(parsed.createdAt).getTime()) &&
      parsed.id.length > 0
    ) {
      return { createdAt: parsed.createdAt, id: parsed.id };
    }
  } catch {}
  return null;
}

function encodeCursor(createdAt: Date, id: string): string {
  return Buffer.from(JSON.stringify({ createdAt: createdAt.toISOString(), id }), "utf8").toString("base64url");
}

function getMutedCategories(pref: {
  general: boolean;
  account: boolean;
  alerts: boolean;
  academic: boolean;
  admin: boolean;
  maintenance: boolean;
} | null): string[] {
  if (!pref) return [];
  const muted: string[] = [];
  if (!pref.general) muted.push("GENERAL", "ANNOUNCEMENT", "BIRTHDAY", "MESSAGE");
  if (!pref.account) muted.push("ACCOUNT", "SECURITY_ALERT");
  if (!pref.alerts) muted.push("ALERT", "BUS", "BUS_MESSAGE", "BUS_UPDATE", "URGENT");
  if (!pref.academic) muted.push("ACADEMIC", "EXAM", "MARKS", "REPORT_CARD", "HOMEWORK", "ATTENDANCE", "TIMETABLE");
  if (!pref.admin) muted.push("ADMIN", "ADMIN_ALERT", "MEETING", "FEE", "LEAVE");
  if (!pref.maintenance) muted.push("MAINTENANCE", "SYSTEM");
  return muted;
}

/**
 * GET /api/notifications/popup
 * Returns strictly the authenticated user's unseen popup notifications (popupSeenAt IS NULL),
 * ordered oldest-to-newest with stable (createdAt, id) cursor pagination.
 * Never mutates popupSeenAt on read.
 */
export async function GET(req: NextRequest) {
  const timer = new ServerTimer("/api/notifications/popup", "GET");
  const auth = await timer.measure("auth", () => requireSession(req));
  if (!auth.ok) {
    auth.response.headers.set("Server-Timing", timer.getHeaderValue());
    return auth.response;
  }

  try {
    const userId = auth.user.id;
    const rawLimit = Number(req.nextUrl.searchParams.get("limit") || "25");
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.floor(rawLimit))) : 25;
    const cursor = decodeCursor(req.nextUrl.searchParams.get("cursor"));

    const buildPayload = async () => {
      const [userRow, prefRow] = await timer.measure("db-prefs", () =>
        withDbRetry(() =>
          Promise.all([
            prisma.user.findUnique({
              where: { id: userId },
              select: { id: true, status: true, notificationsEnabled: true },
            }),
            prisma.notificationPreference.findUnique({
              where: { userId },
              select: {
                enabled: true,
                general: true,
                account: true,
                alerts: true,
                academic: true,
                admin: true,
                maintenance: true,
              },
            }),
          ])
        )
      );

      if (
        !userRow ||
        userRow.status !== "ACTIVE" ||
        userRow.notificationsEnabled === false ||
        prefRow?.enabled === false
      ) {
        return {
          ok: true,
          items: [] as Array<{
            id: string;
            title: string;
            body: string;
            type: string;
            category: string;
            priority: string;
            link: string;
            isRead: boolean;
            createdAt: string;
          }>,
          nextCursor: null as string | null,
          totalUnseen: 0,
        };
      }

      const mutedCategories = getMutedCategories(prefRow);
      const baseWhere: Prisma.NotificationWhereInput = {
        userId,
        popupSeenAt: null,
        ...(mutedCategories.length > 0
          ? {
              AND: [
                { OR: [{ category: null }, { category: { notIn: mutedCategories } }] },
                { type: { notIn: mutedCategories } },
              ],
            }
          : {}),
      };

      const pageWhere: Prisma.NotificationWhereInput = cursor
        ? {
            ...baseWhere,
            OR: [
              { createdAt: { gt: new Date(cursor.createdAt) } },
              { createdAt: new Date(cursor.createdAt), id: { gt: cursor.id } },
            ],
          }
        : baseWhere;

      const rows = await timer.measure("db-rows", () =>
        withDbRetry(() =>
          prisma.notification.findMany({
            where: pageWhere,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: limit + 1,
            select: {
              id: true,
              title: true,
              content: true,
              body: true,
              type: true,
              category: true,
              priority: true,
              link: true,
              isRead: true,
              createdAt: true,
            },
          })
        )
      );

      const hasMore = rows.length > limit;
      const pageRows = hasMore ? rows.slice(0, limit) : rows;
      const totalUnseen =
        !cursor && !hasMore
          ? pageRows.length
          : await timer.measure("db-count", () =>
              withDbRetry(() => prisma.notification.count({ where: baseWhere }))
            );
      const lastRow = pageRows[pageRows.length - 1];
      const nextCursor = hasMore && lastRow ? encodeCursor(lastRow.createdAt, lastRow.id) : null;

      return {
        ok: true,
        items: pageRows.map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body || n.content,
          type: n.type,
          category: n.category || "GENERAL",
          priority: n.priority || "NORMAL",
          link: n.link && n.link.startsWith("/") && !n.link.startsWith("//") ? n.link : "/notifications",
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString(),
        })),
        nextCursor,
        totalUnseen,
      };
    };

    const payload = !cursor
      ? await timer.measure("cache-or-db", () => withPopupPageCache(userId, limit, buildPayload))
      : await buildPayload();

    timer.logSummary(200, auth.user.role);
    return NextResponse.json(
      {
        ...payload,
        serverTime: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store", "Server-Timing": timer.getHeaderValue() } }
    );
  } catch (err) {
    console.error(`[GET /api/notifications/popup][${auth.requestId}] Error:`, err);
    return jsonError(500, "Failed to load unseen notifications.", auth.requestId, {
      "Cache-Control": "no-store",
    });
  }
}
