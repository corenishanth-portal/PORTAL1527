import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const actionsDir = path.join(ROOT, "backend/api/actions");
const results = [];

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.ts$/.test(e.name)) {
      const content = fs.readFileSync(full, "utf8");
      const isUseServer = /^['"]use server['"]/m.test(content);
      const hasAuth = /getCachedServerSession|getServerSession|getValidatedSession|requireSessionRole|requireAdmin|requireAuth|requireRole|getSession/i.test(content);
      const exportedFns = [...content.matchAll(/export\s+async\s+function\s+([a-zA-Z0-9_]+)/g)].map((m) => m[1]);
      results.push({
        file: path.relative(ROOT, full).replace(/\\/g, "/"),
        isUseServer,
        hasAuth,
        exportedFns,
      });
    }
  }
}
walk(actionsDir);

const missingAuth = results.filter((r) => r.isUseServer && !r.hasAuth && !r.file.includes("resolveRoleAction") && !r.file.includes("logoutAction"));
console.log("Total action files:", results.length);
console.log("Server action files missing session check:", missingAuth);
