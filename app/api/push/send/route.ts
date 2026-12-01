import { NextResponse } from "next/server";
import { requireRole, jsonError } from "@/lib/auth/routeAuth";
import { dispatchNotification } from "@/lib/dispatcher";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

/**
 * POST /api/push/send
 * Dispatches push notifications asynchronously in 500-token FCM batches and returns 202 fast.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireRole(["ADMIN", "SUPER_ADMIN", "TEACHER"], req);
    if (!auth.ok) {
      return auth.response;
    }

    const body = await req.json().catch(() => null);
    if (!body || !body.title || !body.body) {
      return jsonError(400, "title and body are required.", auth.requestId);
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
      excludeUserId: auth.user.id,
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
