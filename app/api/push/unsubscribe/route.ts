import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth/routeAuth";
import { prisma } from "@/backend/db/prisma";

export const dynamic = "force-dynamic";

/**
 * POST /api/push/unsubscribe
 * Deactivates or removes a push subscription endpoint.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await requireSession(req);
    if (!auth.ok) {
      return auth.response;
    }
    const userId = auth.user.id;

    const body = await req.json().catch(() => ({}));
    const { endpoint } = body;

    if (!endpoint || typeof endpoint !== "string") {
      return NextResponse.json(
        { error: "Endpoint string is required" },
        { status: 400 }
      );
    }

    // Deactivate or delete the subscription owned by the authenticated user
    await prisma.pushSubscription.updateMany({
      where: {
        endpoint,
        userId,
      },
      data: {
        isActive: false,
      },
    });

    return NextResponse.json({
      success: true,
      unsubscribedEndpoint: endpoint,
    });
  } catch (error) {
    console.error("POST /api/push/unsubscribe error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
