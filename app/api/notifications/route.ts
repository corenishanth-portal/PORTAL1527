import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getToken } from "next-auth/jwt";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { getUnreadNotificationStats } from "@/backend/services/stats";

export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * GET /api/notifications
 * Paginated notification retrieval with filters for unreadOnly and type/category.
 */
export async function GET(req: NextRequest) {
  try {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    const session = !token?.id ? await getServerSession(getAuthOptions()) : null;

    const userId = (token?.id as string) || session?.user?.id;
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") || "20", 10)));
    const unreadOnly = searchParams.get("unreadOnly") === "true";
    const typeFilter = searchParams.get("type");
    const categoryFilter = searchParams.get("category");

    const where: Record<string, unknown> = {
      userId,
      ...(unreadOnly ? { readAt: null, isRead: false } : {}),
      ...(typeFilter ? { type: typeFilter.toUpperCase() } : {}),
      ...(categoryFilter ? { category: categoryFilter.toUpperCase() } : {}),
    };

    const [items, total, unreadStats] = await withDbRetry(() =>
      Promise.all([
        prisma.notification.findMany({
          where,
          orderBy: { createdAt: "desc" },
          skip: (page - 1) * limit,
          take: limit,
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
            readAt: true,
            createdAt: true,
          },
        }),
        prisma.notification.count({ where }),
        getUnreadNotificationStats(userId),
      ])
    );

    const totalPages = Math.ceil(total / limit);

    return NextResponse.json(
      {
        success: true,
        items,
        total,
        unreadCount: unreadStats.unreadCount,
        notificationCount: unreadStats.notificationCount,
        messageCount: unreadStats.messageCount,
        page,
        limit,
        totalPages,
        hasMore: page < totalPages,
      },
      {
        headers: {
          "Cache-Control": "private, max-age=10, stale-while-revalidate=20",
        },
      }
    );
  } catch (error: unknown) {
    console.error("[GET /api/notifications] Error:", error instanceof Error ? error.message : String(error));
    return NextResponse.json(
      { success: false, error: "Failed to load notifications." },
      { status: 500 }
    );
  }
}
