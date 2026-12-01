import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { getUnreadNotificationStats } from "@/backend/services/stats";
import { withDbRetry } from "@/lib/db";
import { ServerTimer } from "@/lib/perf/serverTimer";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const timer = new ServerTimer("/api/notifications/unread-count", "GET");

  try {
    const token = await timer.measure("auth", () =>
      getToken({
        req,
        secret: process.env.NEXTAUTH_SECRET || process.env.SUPABASE_JWT_SECRET,
      })
    );

    if (token?.isRevoked) {
      timer.logSummary(401);
      return NextResponse.json(
        { unreadCount: 0, hasBusAlert: false, messageCount: 0, notificationCount: 0, busAlertCount: 0 },
        {
          status: 401,
          headers: { "Server-Timing": timer.getHeaderValue() },
        }
      );
    }

    const session = !token?.id ? await getServerSession(getAuthOptions()) : null;
    const userId = (token?.id as string) || session?.user?.id;

    if (!userId) {
      timer.logSummary(401);
      return NextResponse.json(
        { unreadCount: 0, hasBusAlert: false, messageCount: 0, notificationCount: 0, busAlertCount: 0 },
        {
          status: 401,
          headers: { "Server-Timing": timer.getHeaderValue() },
        }
      );
    }
    // Prefer header 'x-cleared-time' so URL remains clean and static for deduplication
    const clearedTimeParam =
      req.headers.get("x-cleared-time") || req.nextUrl.searchParams.get("clearedTime");
    const parsedCleared = clearedTimeParam ? new Date(clearedTimeParam) : null;
    const clearedAfter = parsedCleared && !isNaN(parsedCleared.getTime()) ? parsedCleared : null;

    const stats = await timer.measure("db-unread-stats", () =>
      withDbRetry(() => getUnreadNotificationStats(userId, { clearedAfter }))
    );

    timer.logSummary(200, (token?.role as string) || session?.user?.role);

    return NextResponse.json(
      {
        success: true,
        ...stats,
      },
      {
        headers: {
          "Server-Timing": timer.getHeaderValue(),
          "Cache-Control": "private, max-age=15, stale-while-revalidate=30",
        },
      }
    );
  } catch (error: unknown) {
    const errMsg = error instanceof Error ? error.message : String(error);
    console.error("[GET /api/notifications/unread-count] Error:", errMsg);
    timer.logSummary(500);
    return NextResponse.json(
      { success: false, error: "Failed to load unread notification counts." },
      {
        status: 500,
        headers: { "Server-Timing": timer.getHeaderValue() },
      }
    );
  }
}
