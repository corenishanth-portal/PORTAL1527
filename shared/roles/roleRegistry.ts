export interface RoleConfig {
  id: string;
  label: string;
  dashboardPath: string;
  notificationsPath: string;
  allowedUrlPrefixes: string[];
}

const DEFAULT_ROLE_CONFIG: RoleConfig = {
  id: "USER",
  label: "Portal User",
  dashboardPath: "/dashboard",
  notificationsPath: "/dashboard",
  allowedUrlPrefixes: ["/dashboard", "/settings"],
};

export const ROLE_REGISTRY: Record<string, RoleConfig> = {
  ADMIN: {
    id: "ADMIN",
    label: "Administrator",
    dashboardPath: "/dashboard/admin",
    notificationsPath: "/dashboard/admin/notifications",
    allowedUrlPrefixes: ["/dashboard/admin", "/admin", "/dashboard", "/staff", "/settings"],
  },
  SUPER_ADMIN: {
    id: "SUPER_ADMIN",
    label: "Super Administrator",
    dashboardPath: "/dashboard/admin",
    notificationsPath: "/dashboard/admin/notifications",
    allowedUrlPrefixes: ["/dashboard/admin", "/admin", "/dashboard", "/staff", "/settings"],
  },
  TEACHER: {
    id: "TEACHER",
    label: "Teacher",
    dashboardPath: "/dashboard/teacher",
    notificationsPath: "/dashboard/teacher/notifications",
    allowedUrlPrefixes: ["/dashboard/teacher", "/dashboard", "/settings"],
  },
  PARENT: {
    id: "PARENT",
    label: "Parent",
    dashboardPath: "/dashboard/parent",
    notificationsPath: "/dashboard/parent/notifications",
    allowedUrlPrefixes: ["/dashboard/parent", "/dashboard", "/settings"],
  },
  STUDENT: {
    id: "STUDENT",
    label: "Student",
    dashboardPath: "/dashboard",
    notificationsPath: "/dashboard",
    allowedUrlPrefixes: ["/dashboard", "/settings"],
  },
  STAFF: {
    id: "STAFF",
    label: "Staff",
    dashboardPath: "/staff/my-bus",
    notificationsPath: "/staff/my-bus",
    allowedUrlPrefixes: ["/staff", "/dashboard", "/settings"],
  },
  NON_TEACHING_STAFF: {
    id: "NON_TEACHING_STAFF",
    label: "Non-Teaching Staff",
    dashboardPath: "/staff/my-bus",
    notificationsPath: "/staff/my-bus",
    allowedUrlPrefixes: ["/staff", "/dashboard", "/settings"],
  },
  USER: DEFAULT_ROLE_CONFIG,
};

export function normalizeRole(role?: string | null): string {
  return String(role || "").trim().toUpperCase();
}

export function isValidRoleClaim(role?: string | null): boolean {
  const key = normalizeRole(role);
  if (!key) return false;
  return /^[A-Z0-9_]{2,40}$/.test(key);
}

export function getRoleConfig(role?: string | null): RoleConfig {
  const key = normalizeRole(role);
  return ROLE_REGISTRY[key] || { ...DEFAULT_ROLE_CONFIG, id: key || "USER" };
}

export function getRoleDashboardPath(role?: string | null): string {
  return getRoleConfig(role).dashboardPath;
}

export function getRoleNotificationsPath(role?: string | null): string {
  return getRoleConfig(role).notificationsPath;
}

export function isUrlAllowedForRole(targetUrl: string, role?: string | null): boolean {
  if (!targetUrl || !targetUrl.startsWith("/") || targetUrl.startsWith("//") || targetUrl.includes("\\")) {
    return false;
  }
  const key = normalizeRole(role);
  if (!isValidRoleClaim(key)) return false;
  if (key === "ADMIN" || key === "SUPER_ADMIN") return true;

  if (targetUrl.startsWith("/dashboard/admin") || targetUrl.startsWith("/admin")) {
    return false;
  }
  if (targetUrl.startsWith("/dashboard/teacher") && key !== "TEACHER") {
    return false;
  }
  if (targetUrl.startsWith("/dashboard/parent") || targetUrl.startsWith("/parent")) {
    return key === "PARENT";
  }
  if (targetUrl.startsWith("/staff") && key !== "STAFF" && key !== "NON_TEACHING_STAFF") {
    return false;
  }

  return (
    targetUrl.startsWith("/dashboard") ||
    targetUrl.startsWith("/settings") ||
    targetUrl.startsWith("/staff") ||
    targetUrl.startsWith("/notifications") ||
    targetUrl.startsWith("/parent")
  );
}

export function sanitizeNextPath(nextPath: string | undefined | null, role?: string | null): string | null {
  if (!nextPath || typeof nextPath !== "string") return null;
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return null;
  }
  // Never redirect back into /login or /api
  if (trimmed === "/" || trimmed.startsWith("/login") || trimmed.startsWith("/api/")) {
    return null;
  }
  return isUrlAllowedForRole(trimmed, role) ? trimmed : null;
}

export function resolveSafeUrlForRole(targetUrl: string | undefined | null, role?: string | null): string {
  if (targetUrl && isUrlAllowedForRole(targetUrl, role)) {
    return targetUrl;
  }
  return getRoleDashboardPath(role);
}

export interface LaunchRedirectInput {
  pathname: string;
  isAuthenticated: boolean;
  isRevoked?: boolean;
  revokedReason?: string | null;
  role?: string | null;
  nextParam?: string | null;
  hasReasonParam?: boolean;
  loopCount?: number;
}

export interface LaunchRedirectDecision {
  action: "next" | "redirect";
  destination?: string;
  clearCookies?: boolean;
  incrementLoop?: boolean;
}

export const MAX_REDIRECT_HOPS = 2;

export function mapRevocationReasonParam(rawReason?: string | null): string {
  switch (rawReason) {
    case "LOGIN_ELSEWHERE":
      return "other-device";
    case "ADMIN_FORCED":
      return "admin-forced";
    case "PASSWORD_CHANGED":
      return "password-changed";
    case "LOGOUT":
      return "logout";
    default:
      return "timeout";
  }
}

/**
 * Single pure redirect decision engine shared across Edge Middleware and /login.
 */
export function resolveLaunchRedirect(input: LaunchRedirectInput): LaunchRedirectDecision {
  const {
    pathname,
    isAuthenticated,
    isRevoked = false,
    revokedReason,
    role,
    nextParam,
    hasReasonParam = false,
    loopCount = 0,
  } = input;

  if (loopCount >= MAX_REDIRECT_HOPS) {
    if (pathname === "/login") {
      return { action: "next", clearCookies: true };
    }
    return {
      action: "redirect",
      destination: "/login?reason=loop",
      clearCookies: true,
      incrementLoop: false,
    };
  }

  const isProtected =
    pathname.startsWith("/dashboard") ||
    pathname.startsWith("/admin") ||
    pathname.startsWith("/parent") ||
    pathname.startsWith("/notifications") ||
    pathname.startsWith("/settings") ||
    pathname.startsWith("/staff");

  if (!isAuthenticated) {
    if (isProtected) {
      const safeNext =
        pathname.startsWith("/") && !pathname.startsWith("//") && !pathname.startsWith("/login")
          ? pathname
          : null;
      const loginDest = safeNext ? `/login?callbackUrl=${encodeURIComponent(safeNext)}` : "/login";
      return { action: "redirect", destination: loginDest, incrementLoop: true };
    }
    return { action: "next" };
  }

  if (isRevoked) {
    const mapped = mapRevocationReasonParam(revokedReason);
    if (pathname === "/login") {
      return { action: "next", clearCookies: true };
    }
    return {
      action: "redirect",
      destination: `/login?reason=${mapped}`,
      clearCookies: true,
      incrementLoop: true,
    };
  }

  // Corrupt or missing role claim -> safe fallback to /login without looping
  if (!isValidRoleClaim(role)) {
    if (pathname === "/login") {
      return { action: "next", clearCookies: true };
    }
    return {
      action: "redirect",
      destination: "/login?reason=invalid-role",
      clearCookies: true,
      incrementLoop: true,
    };
  }

  const homeDashboard = getRoleDashboardPath(role);

  // Launch entry ('/', '/login', '/dashboard') -> single hop to role dashboard or validated next
  if ((pathname === "/" || pathname === "/login" || pathname === "/dashboard") && !hasReasonParam) {
    const safeNext = sanitizeNextPath(nextParam, role);
    const target = safeNext || homeDashboard;
    if (pathname !== target) {
      return { action: "redirect", destination: target, incrementLoop: true };
    }
  }

  // Protected route RBAC enforcement
  if (isProtected && !isUrlAllowedForRole(pathname, role)) {
    return { action: "redirect", destination: homeDashboard, incrementLoop: true };
  }

  return { action: "next" };
}
