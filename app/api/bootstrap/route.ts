import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import {
  getAdminDashboardSummary,
  getUnreadNotificationStats,
  getClassCounts,
  getTotalStudents,
} from "@/backend/services/stats";
import { withDbRetry } from "@/lib/db";
import { ServerTimer } from "@/lib/perf/serverTimer";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function GET(req: NextRequest) {
  const timer = new ServerTimer("/api/bootstrap", "GET");

  try {
    const token = await timer.measure("auth", () =>
      getToken({
        req,
        secret: process.env.NEXTAUTH_SECRET || process.env.SUPABASE_JWT_SECRET,
      })
    );

    if (!token?.id || token.isRevoked) {
      timer.logSummary(401);
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        {
          status: 401,
          headers: {
            "Server-Timing": timer.getHeaderValue(),
            "Cache-Control": "no-store",
          },
        }
      );
    }

    const userId = String(token.id);
    const role = String(token.role || "USER").toUpperCase();

    const clearedTimeParam =
      req.headers.get("x-cleared-time") || req.nextUrl.searchParams.get("clearedTime");
    const parsedCleared = clearedTimeParam ? new Date(clearedTimeParam) : null;
    const clearedAfter = parsedCleared && !isNaN(parsedCleared.getTime()) ? parsedCleared : null;

    const [stats, unread] = await timer.measure("db-bootstrap", () =>
      withDbRetry(async () => {
        if (role === "ADMIN" || role === "SUPER_ADMIN") {
          return Promise.all([
            getAdminDashboardSummary({ role: "ADMIN", userId }),
            getUnreadNotificationStats(userId, { clearedAfter }),
          ]);
        }
        if (role === "TEACHER") {
          const [classes, students, unreadStats] = await Promise.all([
            getClassCounts({ role: "TEACHER", userId }).catch(() => null),
            getTotalStudents({ role: "TEACHER", userId }).catch(() => null),
            getUnreadNotificationStats(userId, { clearedAfter }),
          ]);
          return [{ classes, students }, unreadStats] as const;
        }
        const unreadStats = await getUnreadNotificationStats(userId, { clearedAfter });
        return [null, unreadStats] as const;
      })
    );

    timer.logSummary(200, role);

    return NextResponse.json(
      {
        success: true,
        timestamp: new Date().toISOString(),
        user: {
          id: userId,
          name: token.name || "User",
          email: token.email || null,
          role,
        },
        stats,
        unread,
      },
      {
        status: 200,
        headers: {
          "Server-Timing": timer.getHeaderValue(),
          "Cache-Control": "private, max-age=30, stale-while-revalidate=60",
        },
      }
    );
  } catch (err) {
    console.error(
      "[GET /api/bootstrap] Error:",
      err instanceof Error ? err.message : String(err)
    );
    timer.logSummary(500);
    return NextResponse.json(
      { success: false, error: "Failed to load bootstrap data." },
      {
        status: 503,
        headers: {
          "Server-Timing": timer.getHeaderValue(),
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
