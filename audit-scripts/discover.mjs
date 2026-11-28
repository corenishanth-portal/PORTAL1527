import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "portal-complete-audit");
fs.mkdirSync(path.join(OUT_DIR, "screenshots"), { recursive: true });
fs.mkdirSync(path.join(OUT_DIR, "traces"), { recursive: true });

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function fileToRoutePath(relFile) {
  let clean = relFile.replace(/\\/g, "/");
  clean = clean.replace(/^(app|frontend\/app)/, "");
  clean = clean.replace(/\/(page|route|layout|loading|error|not-found)\.(ts|tsx|js|jsx)$/, "");
  clean = clean.replace(/\/manifest\.ts$/, "/manifest.webmanifest");
  clean = clean.replace(/\/sitemap\.ts$/, "/sitemap.xml");
  clean = clean.replace(/\/robots\.ts$/, "/robots.txt");
  // Strip route groups like (group)
  clean = clean.replace(/\/\([^)]+\)/g, "");
  return clean === "" ? "/" : clean;
}

function extractDynamicParams(routePath) {
  const matches = [...routePath.matchAll(/\[([^\]]+)\]/g)];
  return matches.map((m) => m[1]);
}

function inferAuthAndRoles(routePath, content) {
  const isApi = routePath.startsWith("/api/");
  const isPublicPage =
    routePath === "/" ||
    routePath.startsWith("/login") ||
    routePath === "/manifest.webmanifest" ||
    routePath === "/sitemap.xml" ||
    routePath === "/robots.txt" ||
    routePath === "/sw.js" ||
    routePath === "/OneSignalSDKWorker.js" ||
    routePath === "/offline.html";

  const isPublicApi =
    routePath === "/api/health" ||
    routePath === "/api/health/live" ||
    routePath === "/api/ping" ||
    routePath === "/api/warmup" ||
    routePath.startsWith("/api/auth/") ||
    routePath === "/api/push/public-key" ||
    routePath === "/api/notifications/push/public-key" ||
    routePath === "/api/transport/bus-trigger";

  let authRequired = !(isPublicPage || isPublicApi);
  let rolesAllowed = [];

  if (!authRequired) {
    rolesAllowed = ["PUBLIC", "ADMIN", "TEACHER", "PARENT", "STAFF"];
  } else if (routePath.startsWith("/dashboard/admin") || routePath.startsWith("/admin") || routePath.startsWith("/api/admin")) {
    rolesAllowed = ["ADMIN"];
  } else if (routePath.startsWith("/dashboard/teacher") || routePath.startsWith("/api/teacher")) {
    rolesAllowed = ["TEACHER", "ADMIN"];
  } else if (routePath.startsWith("/dashboard/parent") || routePath.startsWith("/parent") || routePath.startsWith("/api/parent")) {
    rolesAllowed = ["PARENT", "ADMIN"];
  } else if (routePath.startsWith("/staff") || routePath.startsWith("/api/staff")) {
    rolesAllowed = ["STAFF", "NON_TEACHING_STAFF", "ADMIN"];
  } else if (routePath.startsWith("/api/cron") || routePath.startsWith("/api/internal")) {
    rolesAllowed = ["CRON_SECRET", "ADMIN"];
  } else {
    rolesAllowed = ["ADMIN", "TEACHER", "PARENT", "STAFF"];
  }

  if (content && /getServerSession|getCachedServerSession|getToken/.test(content)) {
    authRequired = true;
  }

  return { authRequired, rolesAllowed };
}

function extractHttpMethods(content) {
  const methods = new Set();
  for (const m of content.matchAll(/export\s+(?:async\s+)?function\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)/g)) {
    methods.add(m[1]);
  }
  for (const m of content.matchAll(/export\s*\{([^}]+)\}\s*from/g)) {
    for (const tok of m[1].split(",")) {
      const clean = tok.trim();
      if (["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(clean)) {
        methods.add(clean);
      }
    }
  }
  return Array.from(methods);
}

// 1. Collect routes from app/ and public/
const appFiles = walk(path.join(ROOT, "app"));
const feFiles = walk(path.join(ROOT, "frontend", "app"));
const routeMap = new Map();

// Collect sidebar/nav links to mark discoveredBy and detect orphans
const navLinks = new Set();
const sidebarPath = path.join(ROOT, "frontend", "components", "Sidebar.tsx");
if (fs.existsSync(sidebarPath)) {
  const sb = fs.readFileSync(sidebarPath, "utf8");
  for (const m of sb.matchAll(/href:\s*["']([^"']+)["']/g)) {
    navLinks.add(m[1]);
  }
}

for (const absFile of appFiles) {
  const rel = path.relative(ROOT, absFile).replace(/\\/g, "/");
  const base = path.basename(rel);
  let type = null;
  if (/^page\.(ts|tsx)$/.test(base)) type = "page";
  else if (/^route\.(ts|tsx)$/.test(base)) type = "api";
  else if (/^(manifest|sitemap|robots)\.ts$/.test(base)) type = "static";
  else if (/^(error|not-found|loading|global-error)\.(ts|tsx)$/.test(base)) type = "boundary";
  else continue;

  const routePath = fileToRoutePath(rel);
  const content = fs.readFileSync(absFile, "utf8");
  const dynamicParams = extractDynamicParams(routePath);
  const { authRequired, rolesAllowed } = inferAuthAndRoles(routePath, content);
  const methods = type === "api" ? extractHttpMethods(content) : [];
  const discoveredBy = ["source"];
  if (navLinks.has(routePath)) discoveredBy.push("nav");

  const key = `${type}:${routePath}`;
  routeMap.set(key, {
    path: routePath,
    file: rel,
    type,
    methods,
    dynamicParams,
    authRequired,
    rolesAllowed,
    discoveredBy,
    isOrphan: type === "page" && !navLinks.has(routePath) && !routePath.startsWith("/login") && routePath !== "/" && routePath !== "/dashboard",
  });
}

// Also check special public worker/offline files
for (const special of ["sw.js", "OneSignalSDKWorker.js", "offline.html"]) {
  const p = path.join(ROOT, "public", special);
  if (fs.existsSync(p)) {
    routeMap.set(`worker:/${special}`, {
      path: `/${special}`,
      file: `public/${special}`,
      type: special.endsWith(".js") ? "worker" : "static",
      methods: ["GET"],
      dynamicParams: [],
      authRequired: false,
      rolesAllowed: ["PUBLIC", "ADMIN", "TEACHER", "PARENT", "STAFF"],
      discoveredBy: ["source"],
      isOrphan: false,
    });
  }
}

// Also scan frontend/app for any routes not in app/
for (const absFile of feFiles) {
  const rel = path.relative(ROOT, absFile).replace(/\\/g, "/");
  const base = path.basename(rel);
  if (!/^(page|route)\.(ts|tsx)$/.test(base)) continue;
  const type = base.startsWith("route.") ? "api" : "page";
  const routePath = fileToRoutePath(rel);
  const key = `${type}:${routePath}`;
  if (!routeMap.has(key)) {
    const content = fs.readFileSync(absFile, "utf8");
    const { authRequired, rolesAllowed } = inferAuthAndRoles(routePath, content);
    routeMap.set(key, {
      path: routePath,
      file: rel,
      type,
      methods: type === "api" ? extractHttpMethods(content) : [],
      dynamicParams: extractDynamicParams(routePath),
      authRequired,
      rolesAllowed,
      discoveredBy: ["source-frontend"],
      isOrphan: true,
    });
  }
}

const allRoutes = Array.from(routeMap.values()).sort((a, b) => a.path.localeCompare(b.path));
fs.writeFileSync(path.join(OUT_DIR, "all-routes.json"), JSON.stringify({
  generatedAt: new Date().toISOString(),
  totalDiscovered: allRoutes.length,
  counts: {
    pages: allRoutes.filter((r) => r.type === "page").length,
    apis: allRoutes.filter((r) => r.type === "api").length,
    staticAndWorkers: allRoutes.filter((r) => r.type === "static" || r.type === "worker").length,
    boundaries: allRoutes.filter((r) => r.type === "boundary").length,
  },
  routes: allRoutes,
}, null, 2));

// 2. Discover roles
const roles = [
  {
    role: "PUBLIC",
    storage: "Unauthenticated (no session cookie)",
    homeRoute: "/login",
    envEmailKey: null,
    envPasswordKey: null,
    hasCredentials: true,
    allowedPrefixes: ["/", "/login", "/manifest.webmanifest", "/sitemap.xml", "/robots.txt", "/sw.js", "/OneSignalSDKWorker.js", "/offline.html"],
  },
  {
    role: "ADMIN",
    storage: 'User.role = "ADMIN" (NextAuth JWT + UserSession)',
    homeRoute: "/dashboard/admin",
    envEmailKey: "AUDIT_ADMIN_EMAIL",
    envPasswordKey: "AUDIT_ADMIN_PASSWORD",
    hasCredentials: Boolean(process.env.AUDIT_ADMIN_EMAIL && process.env.AUDIT_ADMIN_PASSWORD),
    allowedPrefixes: ["/dashboard/admin", "/admin", "/settings", "/notifications", "/dashboard/users"],
  },
  {
    role: "TEACHER",
    storage: 'User.role = "TEACHER" + Teacher table (single-device UserSession)',
    homeRoute: "/dashboard/teacher",
    envEmailKey: "AUDIT_TEACHER_EMAIL",
    envPasswordKey: "AUDIT_TEACHER_PASSWORD",
    hasCredentials: Boolean(process.env.AUDIT_TEACHER_EMAIL && process.env.AUDIT_TEACHER_PASSWORD),
    allowedPrefixes: ["/dashboard/teacher", "/settings", "/notifications"],
  },
  {
    role: "PARENT",
    storage: 'User.role = "PARENT" + Parent table (single-device UserSession)',
    homeRoute: "/dashboard/parent",
    envEmailKey: "AUDIT_PARENT_EMAIL",
    envPasswordKey: "AUDIT_PARENT_PASSWORD",
    hasCredentials: Boolean(process.env.AUDIT_PARENT_EMAIL && process.env.AUDIT_PARENT_PASSWORD),
    allowedPrefixes: ["/dashboard/parent", "/parent", "/settings", "/notifications"],
  },
  {
    role: "STAFF",
    storage: 'User.role = "STAFF" | "NON_TEACHING_STAFF" + Staff table',
    homeRoute: "/staff/my-bus",
    envEmailKey: "AUDIT_STAFF_EMAIL",
    envPasswordKey: "AUDIT_STAFF_PASSWORD",
    hasCredentials: Boolean(process.env.AUDIT_STAFF_EMAIL && process.env.AUDIT_STAFF_PASSWORD),
    allowedPrefixes: ["/staff", "/settings", "/notifications"],
  },
];

fs.writeFileSync(path.join(OUT_DIR, "all-user-roles.json"), JSON.stringify({
  generatedAt: new Date().toISOString(),
  note: "Roles derived from prisma/schema.prisma, backend/auth/authOptions.ts, proxy.ts, and frontend/components/Sidebar.tsx. No credentials are stored in this file.",
  roles,
}, null, 2));

console.log(`Discovered ${allRoutes.length} routes and ${roles.length} roles.`);
