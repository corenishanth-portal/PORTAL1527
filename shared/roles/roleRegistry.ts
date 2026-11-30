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
};

export function normalizeRole(role?: string | null): string {
  return String(role || "USER").trim().toUpperCase();
}

export function getRoleConfig(role?: string | null): RoleConfig {
  const key = normalizeRole(role);
  return ROLE_REGISTRY[key] || { ...DEFAULT_ROLE_CONFIG, id: key };
}

export function getRoleDashboardPath(role?: string | null): string {
  return getRoleConfig(role).dashboardPath;
}

export function getRoleNotificationsPath(role?: string | null): string {
  return getRoleConfig(role).notificationsPath;
}

export function isUrlAllowedForRole(targetUrl: string, role?: string | null): boolean {
  if (!targetUrl || !targetUrl.startsWith("/")) return false;
  const key = normalizeRole(role);
  if (key === "ADMIN" || key === "SUPER_ADMIN") return true;

  // Prevent lower-privilege roles from opening admin/other-role routes via push click
  if (targetUrl.startsWith("/dashboard/admin") || targetUrl.startsWith("/admin")) {
    return false;
  }
  if (targetUrl.startsWith("/dashboard/teacher") && key !== "TEACHER") {
    return false;
  }
  if (targetUrl.startsWith("/dashboard/parent") && key !== "PARENT") {
    return false;
  }
  if (targetUrl.startsWith("/staff") && key !== "STAFF" && key !== "NON_TEACHING_STAFF") {
    return false;
  }

  return true;
}

export function resolveSafeUrlForRole(targetUrl: string | undefined | null, role?: string | null): string {
  if (targetUrl && isUrlAllowedForRole(targetUrl, role)) {
    return targetUrl;
  }
  return getRoleDashboardPath(role);
}
