import { NextResponse } from "next/server";
import { RateLimiter } from "@/backend/lib/rate-limit";
import { createRequestId, jsonError } from "@/lib/auth/routeAuth";

export const sendRateLimiter = new RateLimiter(20, 60 * 1000);

/**
 * Verifies same-origin / CSRF protection for state-changing notification & broadcast endpoints.
 * Rejects cross-site browser requests (`Sec-Fetch-Site: cross-site` or mismatched `Origin` vs `Host`).
 */
export function verifySameOriginCsrf(
  req: Request,
  requestId: string = createRequestId()
): NextResponse | null {
  const secFetchSite = req.headers.get("sec-fetch-site")?.toLowerCase();
  if (secFetchSite === "cross-site") {
    return jsonError(403, "Forbidden: Cross-site request blocked.", requestId);
  }

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const host = (req.headers.get("host") || "").toLowerCase();
      const configuredUrl = process.env.NEXTAUTH_URL;
      const configuredHost = configuredUrl ? new URL(configuredUrl).host.toLowerCase() : "";

      const allowedHosts = new Set([host, configuredHost].filter(Boolean));
      if (allowedHosts.size > 0 && !allowedHosts.has(originHost)) {
        return jsonError(403, "Forbidden: Origin mismatch.", requestId);
      }
    } catch {
      return jsonError(403, "Forbidden: Invalid Origin header.", requestId);
    }
  }

  return null;
}

export function enforceSendRateLimit(
  userId: string,
  requestId: string = createRequestId()
): NextResponse | null {
  const allowed = sendRateLimiter.check(`send:${userId}`);
  if (!allowed) {
    return jsonError(
      429,
      "Too many notification requests. Please wait a minute before trying again.",
      requestId,
      { "Retry-After": "60" }
    );
  }
  return null;
}

export function validatePushPayload(
  body: Record<string, unknown> | null,
  requestId: string = createRequestId()
):
  | { ok: true; title: string; body: string; url: string }
  | { ok: false; response: NextResponse } {
  if (!body || typeof body !== "object") {
    return { ok: false, response: jsonError(400, "Invalid JSON payload.", requestId) };
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  const messageBody = typeof body.body === "string" ? body.body.trim() : "";

  if (!title || !messageBody) {
    return { ok: false, response: jsonError(400, "title and body are required.", requestId) };
  }
  if (title.length > 160) {
    return { ok: false, response: jsonError(400, "title must be 160 characters or fewer.", requestId) };
  }
  if (messageBody.length > 1000) {
    return { ok: false, response: jsonError(400, "body must be 1000 characters or fewer.", requestId) };
  }

  const rawUrl = typeof body.url === "string" ? body.url.trim() : "/dashboard";
  if (!rawUrl.startsWith("/") || rawUrl.startsWith("//")) {
    return { ok: false, response: jsonError(400, "url must be a relative path starting with /.", requestId) };
  }

  return { ok: true, title, body: messageBody, url: rawUrl };
}
