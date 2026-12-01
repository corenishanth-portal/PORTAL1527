export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import crypto from "crypto";
import { prisma } from "@/backend/db/prisma";
import { deleteUser } from "@/backend/api/actions/dashboard/admin/users/actions";
import { cleanupExpiredSessions } from "@/backend/lib/session-manager";

function safeCompare(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function GET(request: Request) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    const cronHeader = request.headers.get("x-cron-secret");

    if (!cronSecret || (!safeCompare(authHeader, cronSecret) && !safeCompare(cronHeader, cronSecret))) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const expiredUsers = await prisma.user.findMany({
      where: {
        expiresAt: {
          lte: new Date(),
        },
      },
      select: { id: true },
    });

    for (const user of expiredUsers) {
      await deleteUser(user.id);
    }

    // Purge sessions revoked or expired more than 30 days ago
    const deletedSessionsCount = await cleanupExpiredSessions();

    return NextResponse.json({
      success: true,
      deletedUsersCount: expiredUsers.length,
      deletedSessionsCount,
    });
  } catch (error) {
    console.error("Error cleaning up users:", error);
    return NextResponse.json({ success: false, error: "Internal Server Error" }, { status: 500 });
  }
}
