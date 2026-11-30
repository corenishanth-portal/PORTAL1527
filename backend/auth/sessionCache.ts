import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { decode } from "next-auth/jwt";
import type { Session } from "next-auth";

/**
 * Request-scoped memoized session getter using React 19's cache().
 * Verifies the signed httpOnly NextAuth JWT cookie directly in-process with ZERO DB queries
 * so layouts and page shells stream immediately without waiting on Postgres.
 */
export const getCachedServerSession = cache(async (): Promise<Session | null> => {
  try {
    const secret = process.env.NEXTAUTH_SECRET || process.env.SUPABASE_JWT_SECRET;
    if (!secret) {
      return null;
    }

    const cookieStore = await cookies();
    const rawToken =
      cookieStore.get("__Secure-next-auth.session-token")?.value ||
      cookieStore.get("next-auth.session-token")?.value;

    if (!rawToken) {
      return null;
    }

    const decoded = await decode({ token: rawToken, secret });
    if (!decoded || !decoded.id || decoded.isRevoked) {
      return null;
    }

    const role = String(decoded.role || "USER");
    const availableRoles = Array.isArray(decoded.availableRoles)
      ? (decoded.availableRoles as string[])
      : [role];

    return {
      user: {
        id: String(decoded.id),
        name: decoded.name ? String(decoded.name) : "User",
        email: decoded.email ? String(decoded.email) : "",
        role,
        availableRoles,
        theme: decoded.theme ? String(decoded.theme) : undefined,
        notificationsEnabled:
          typeof decoded.notificationsEnabled === "boolean"
            ? decoded.notificationsEnabled
            : true,
        sessionId: decoded.sessionId ? String(decoded.sessionId) : undefined,
      },
      expires:
        typeof decoded.exp === "number"
          ? new Date(decoded.exp * 1000).toISOString()
          : new Date(Date.now() + 86400_000).toISOString(),
    } as Session;
  } catch (err: any) {
    if (err?.digest === "DYNAMIC_SERVER_USAGE" || err?.digest?.startsWith?.("NEXT_")) {
      throw err;
    }
    console.warn("[SessionCache] Warning verifying session cookie:", err);
    return null;
  }
});
