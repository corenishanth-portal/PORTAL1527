import { NextResponse } from "next/server";
import { requireRole, jsonError } from "@/lib/auth/routeAuth";
import { verifySameOriginCsrf, enforceSendRateLimit, validatePushPayload } from "@/lib/security/sendGuards";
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

    const csrfErr = verifySameOriginCsrf(req, auth.requestId);
    if (csrfErr) return csrfErr;

    const body = await req.json().catch(() => null);
    const validated = validatePushPayload(body, auth.requestId);
    if (!validated.ok) return validated.response;

    const rateErr = enforceSendRateLimit(auth.user.id, auth.requestId);
    if (rateErr) return rateErr;

    void dispatchNotification({
      type: body.type || "ANNOUNCEMENT",
      title: validated.title,
      body: validated.body,
      url: validated.url,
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
