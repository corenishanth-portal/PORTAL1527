import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { getToken } from "next-auth/jwt";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { normalizeRole } from "@/shared/roles/roleRegistry";

export interface AuthenticatedUser {
  id: string;
  role: string;
  email?: string | null;
  name?: string | null;
  availableRoles?: string[];
}

export function createRequestId(): string {
  return `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function jsonError(
  status: number,
  error: string,
  requestId: string = createRequestId(),
  headers?: Record<string, string>
): NextResponse {
  return NextResponse.json(
    { ok: false, error, requestId },
    { status, headers }
  );
}

/**
 * Shared authentication helper for API routes.
 * Fast-path: verifies the signed httpOnly NextAuth JWT cookie in-process (~1-2ms, 0 DB calls)
 * via getToken(req) / getCachedServerSession(), falling back to getServerSession() only
 * when no JWT cookie is present (e.g. test mocks).
 */
export async function requireSession(
  req?: NextRequest | Request
): Promise<
  | { ok: true; user: AuthenticatedUser; requestId: string }
  | { ok: false; response: NextResponse }
> {
  const requestId = createRequestId();

  if (req) {
    const token = await getToken({
      req: req as NextRequest,
      secret: process.env.NEXTAUTH_SECRET || process.env.SUPABASE_JWT_SECRET,
    }).catch(() => null);

    if (token?.id && !token.isRevoked) {
      return {
        ok: true,
        requestId,
        user: {
          id: String(token.id),
          role: normalizeRole(token.role ? String(token.role) : "USER"),
          email: typeof token.email === "string" ? token.email : null,
          name: typeof token.name === "string" ? token.name : null,
          availableRoles: Array.isArray(token.availableRoles)
            ? (token.availableRoles as string[]).map((r) => normalizeRole(String(r)))
            : undefined,
        },
      };
    }
  } else {
    const cachedSession = await getCachedServerSession().catch(() => null);
    const cachedUser = cachedSession?.user as
      | { id?: string; role?: string; email?: string | null; name?: string | null; availableRoles?: string[] }
      | undefined;
    if (cachedUser?.id) {
      return {
        ok: true,
        requestId,
        user: {
          id: String(cachedUser.id),
          role: normalizeRole(cachedUser.role ? String(cachedUser.role) : "USER"),
          email: cachedUser.email ?? null,
          name: cachedUser.name ?? null,
          availableRoles: Array.isArray(cachedUser.availableRoles)
            ? cachedUser.availableRoles.map((r) => normalizeRole(String(r)))
            : undefined,
        },
      };
    }
  }

  const session = await getServerSession(getAuthOptions()).catch(() => null);
  const sessionUser = session?.user as
    | { id?: string; role?: string; email?: string | null; name?: string | null; availableRoles?: string[] }
    | undefined;

  if (sessionUser?.id) {
    return {
      ok: true,
      requestId,
      user: {
        id: String(sessionUser.id),
        role: normalizeRole(sessionUser.role ? String(sessionUser.role) : "USER"),
        email: sessionUser.email ?? null,
        name: sessionUser.name ?? null,
        availableRoles: Array.isArray(sessionUser.availableRoles)
          ? sessionUser.availableRoles.map((r) => normalizeRole(String(r)))
          : undefined,
      },
    };
  }

  return {
    ok: false,
    response: jsonError(401, "Unauthorized", requestId, { "Cache-Control": "no-store" }),
  };
}

/**
 * Shared role-based authorization helper for API routes.
 * Ensures the caller is authenticated (401) and has one of `allowedRoles` (403).
 */
export async function requireRole(
  allowedRoles: string[],
  req?: NextRequest | Request
): Promise<
  | { ok: true; user: AuthenticatedUser; requestId: string }
  | { ok: false; response: NextResponse }
> {
  const auth = await requireSession(req);
  if (!auth.ok) return auth;

  const normalizedAllowed = new Set(allowedRoles.map((r) => normalizeRole(r)));
  if (!normalizedAllowed.has(auth.user.role)) {
    return {
      ok: false,
      response: jsonError(403, "Forbidden", auth.requestId, { "Cache-Control": "no-store" }),
    };
  }

  return auth;
}
