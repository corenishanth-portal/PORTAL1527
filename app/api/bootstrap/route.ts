import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import {
  getAdminDashboardSummary,
  getUnreadNotificationStats,
  getClassCounts,
  getTotalStudents,
} from "@/backend/services/stats";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { ServerTimer } from "@/lib/perf/serverTimer";
import { normalizeRole } from "@/shared/roles/roleRegistry";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

type BootstrapStatsLoader = (ctx: { userId: string; role: string }) => Promise<unknown>;

/**
 * Role-driven bootstrap registry: adding a new role's summary payload is one entry.
 */
const BOOTSTRAP_LOADERS: Record<string, BootstrapStatsLoader> = {
  ADMIN: async ({ userId }) => getAdminDashboardSummary({ role: "ADMIN", userId }),
  SUPER_ADMIN: async ({ userId }) => getAdminDashboardSummary({ role: "ADMIN", userId }),
  TEACHER: async ({ userId }) => {
    const [classes, students] = await Promise.all([
      getClassCounts({ role: "TEACHER", userId }).catch(() => null),
      getTotalStudents({ role: "TEACHER", userId }).catch(() => null),
    ]);
    return { classes, students };
  },
  PARENT: async ({ userId }) => {
    const parent = await prisma.parent
      .findUnique({
        where: { userId },
        select: {
          id: true,
          children: {
            where: { student: { isActive: true } },
            select: {
              studentId: true,
              student: { select: { id: true, firstName: true, lastName: true, classId: true } },
            },
            take: 10,
          },
        },
      })
      .catch(() => null);
    return {
      childrenCount: parent?.children?.length ?? 0,
      children: parent?.children?.map((s) => s.student) ?? [],
    };
  },
  STAFF: async ({ userId }) => {
    const buses = await prisma.bus
      .findMany({
        where: {
          isActive: true,
          inChargeStaff: { userId },
        },
        select: { id: true, busNumber: true, name: true, status: true },
        take: 10,
      })
      .catch(() => []);
    return { busCount: buses.length, buses };
  },
  NON_TEACHING_STAFF: async (ctx) => BOOTSTRAP_LOADERS.STAFF(ctx),
};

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
    const role = normalizeRole(token.role ? String(token.role) : "USER");

    // Optional strict role-scope guard if a client requests ?scopeRole=...
    const requestedScope = req.nextUrl.searchParams.get("scopeRole");
    if (requestedScope) {
      const scopeUpper = normalizeRole(requestedScope);
      const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
      const available = Array.isArray(token.availableRoles)
        ? (token.availableRoles as string[]).map((r) => normalizeRole(r))
        : [role];
      if (!isAdmin && scopeUpper !== role && !available.includes(scopeUpper)) {
        timer.logSummary(403, role);
        return NextResponse.json(
          { success: false, error: "Forbidden: cannot access another role's bootstrap data" },
          {
            status: 403,
            headers: {
              "Server-Timing": timer.getHeaderValue(),
              "Cache-Control": "no-store",
            },
          }
        );
      }
    }

    const clearedTimeParam =
      req.headers.get("x-cleared-time") || req.nextUrl.searchParams.get("clearedTime");
    const parsedCleared = clearedTimeParam ? new Date(clearedTimeParam) : null;
    const clearedAfter = parsedCleared && !isNaN(parsedCleared.getTime()) ? parsedCleared : null;

    const loader = BOOTSTRAP_LOADERS[role];

    const [stats, unread] = await timer.measure("db-bootstrap", () =>
      withDbRetry(async () => {
        return Promise.all([
          loader ? loader({ userId, role }) : Promise.resolve(null),
          getUnreadNotificationStats(userId, { clearedAfter }),
        ]);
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
        status: 500,
        headers: {
          "Server-Timing": timer.getHeaderValue(),
          "Cache-Control": "no-store",
        },
      }
    );
  }
}
