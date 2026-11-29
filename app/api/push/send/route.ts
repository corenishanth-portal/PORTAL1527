import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { dispatchNotification } from "@/lib/dispatcher";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/**
 * POST /api/push/send
 * Dispatches push notifications asynchronously in 500-token FCM batches and returns 202 fast.
 */
export async function POST(req: Request) {
  try {
    const session = await getServerSession(getAuthOptions());
    if (!session?.user?.id) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const role = String(session.user.role || "").toUpperCase();
    if (role !== "ADMIN" && role !== "SUPER_ADMIN" && role !== "TEACHER") {
      return NextResponse.json({ success: false, error: "Forbidden" }, { status: 403 });
    }

    const body = await req.json().catch(() => null);
    if (!body || !body.title || !body.body) {
      return NextResponse.json(
        { success: false, error: "title and body are required." },
        { status: 400 }
      );
    }

    void dispatchNotification({
      type: body.type || "ANNOUNCEMENT",
      title: String(body.title),
      body: String(body.body),
      url: typeof body.url === "string" ? body.url : "/dashboard",
      priority: body.priority || "HIGH",
      tag: typeof body.tag === "string" ? body.tag : undefined,
      audience: body.audience,
      recipients: body.recipients,
      excludeUserId: session.user.id,
    }).catch((err) => {
      console.error("[POST /api/push/send] Async dispatch error:", err instanceof Error ? err.message : String(err));
    });

    return NextResponse.json(
      {
        success: true,
        queued: true,
        message: "Notification queued for asynchronous batch delivery.",
      },
      { status: 202 }
    );
  } catch (err) {
    console.error("[POST /api/push/send] Error:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ success: false, error: "Internal server error" }, { status: 500 });
  }
}
