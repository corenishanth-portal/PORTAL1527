import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { deleteS3Object } from "@/backend/lib/storage/s3Storage";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * POST /api/uploads/cleanup
 * Protected cleanup endpoint (CRON_SECRET Bearer token or ADMIN session) that
 * removes orphaned or previously failed attachment objects from R2/S3 and DB.
 */
export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get("authorization") || "";
    const cronSecret = process.env.CRON_SECRET?.trim();
    const isCron = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    if (!isCron) {
      const session = await getServerSession(getAuthOptions());
      const role = String(session?.user?.role || "").toUpperCase();
      if (!session?.user?.id || (role !== "ADMIN" && role !== "SUPER_ADMIN")) {
        return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
      }
    }

    const now = new Date();
    const staleCandidates = await prisma.attachment.findMany({
      where: {
        OR: [
          { status: { in: ["PENDING_DELETE", "CLEANUP_FAILED"] } },
          { status: "PENDING", expiresAt: { lt: now } },
        ],
      },
      take: 100,
      select: { id: true, storageKey: true, status: true },
    });

    let deletedObjects = 0;
    let failedDeletes = 0;

    await Promise.allSettled(
      staleCandidates.map(async (att) => {
        const ok = att.storageKey ? await deleteS3Object(att.storageKey) : true;
        if (ok) {
          await prisma.attachment.delete({ where: { id: att.id } }).catch(() => {});
          deletedObjects++;
        } else {
          await prisma.attachment
            .update({ where: { id: att.id }, data: { status: "CLEANUP_FAILED" } })
            .catch(() => {});
          failedDeletes++;
        }
      })
    );

    return NextResponse.json({
      success: true,
      scanned: staleCandidates.length,
      deletedObjects,
      failedDeletes,
    });
  } catch (err) {
    console.error("[POST /api/uploads/cleanup] Error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Cleanup failed" }, { status: 500 });
  }
}
