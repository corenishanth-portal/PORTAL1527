import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import { withDbRetry } from "@/lib/db";
import { NextResponse } from "next/server";

const VALID_THEMES = ["light", "dark", "system"] as const;
type Theme = (typeof VALID_THEMES)[number];

export async function GET() {
  const session = await getServerSession(getAuthOptions());
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const user = await withDbRetry(() =>
      prisma.user.findUnique({
        where: { id: session.user.id },
        select: { theme: true, notificationsEnabled: true },
      })
    );

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({
      theme: user.theme,
      notificationsEnabled: user.notificationsEnabled,
    });
  } catch (error) {
    console.error("[GET /api/user/preferences] Error:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const session = await getServerSession(getAuthOptions());
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const updateData: { theme?: Theme; notificationsEnabled?: boolean } = {};

    if ("theme" in body) {
      if (typeof body.theme !== "string" || !VALID_THEMES.includes(body.theme as Theme)) {
        return NextResponse.json(
          { error: `Invalid theme. Must be one of: ${VALID_THEMES.join(", ")}` },
          { status: 400 }
        );
      }
      updateData.theme = body.theme as Theme;
    }

    if ("notificationsEnabled" in body) {
      if (typeof body.notificationsEnabled !== "boolean") {
        return NextResponse.json(
          { error: "notificationsEnabled must be a boolean." },
          { status: 400 }
        );
      }
      updateData.notificationsEnabled = body.notificationsEnabled;
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: "No valid preference fields provided." }, { status: 400 });
    }

    const updated = await withDbRetry(() =>
      prisma.user.update({
        where: { id: session.user.id },
        data: updateData,
        select: { id: true, theme: true, notificationsEnabled: true },
      })
    );

    // Optionally toggle per-device subscription state if endpoint is passed
    if (typeof body.notificationsEnabled === "boolean" && typeof body.endpoint === "string" && body.endpoint.trim()) {
      void prisma.pushSubscription
        .updateMany({
          where: { userId: session.user.id, endpoint: body.endpoint.trim() },
          data: { isActive: body.notificationsEnabled },
        })
        .catch(() => {});
    }

    return NextResponse.json({
      success: true,
      theme: updated.theme,
      notificationsEnabled: updated.notificationsEnabled,
    });
  } catch (error) {
    console.error("[PATCH /api/user/preferences] Error:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
