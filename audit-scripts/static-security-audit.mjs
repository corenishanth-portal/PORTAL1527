import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "portal-complete-audit/all-routes.json"), "utf8"));
const apis = data.routes.filter((r) => r.type === "api");

function resolveContent(filePath, visited = new Set()) {
  if (visited.has(filePath) || !fs.existsSync(filePath)) return "";
  visited.add(filePath);
  let content = fs.readFileSync(filePath, "utf8");
  const matches = [...content.matchAll(/from\s+["'](@\/(?:backend|frontend|lib)\/[^"']+)["']/g)];
  for (const m of matches) {
    const base = path.join(ROOT, m[1].replace(/^@\//, ""));
    for (const cand of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) {
      if (fs.existsSync(cand)) {
        content += "\n" + resolveContent(cand, visited);
        break;
      }
    }
  }
  return content;
}

const apiAudit = [];
for (const api of apis) {
  const fullPath = path.join(ROOT, api.file);
  const content = resolveContent(fullPath);

  const hasSessionCheck = /getServerSession|getCachedServerSession|getToken|requireAuth|getSession|verifyCron|CRON_SECRET|x-cron-secret|authorization|authHeader|bearer/i.test(content);
  const hasRoleCheck = /role|ADMIN|TEACHER|PARENT|STAFF|isSuperAdmin/i.test(content);
  const hasZod = /zod|z\.object|safeParse|parse\(/.test(content);
  const leaksStack = /error\.stack|err\.stack/.test(content);
  const hasTryCatch = /try\s*\{/.test(content);

  apiAudit.push({
    path: api.path,
    file: api.file,
    methods: api.methods,
    authRequiredExpected: api.authRequired,
    hasSessionCheck,
    hasRoleCheck,
    hasZod,
    leaksStack,
    hasTryCatch,
  });
}

const unguardedExpectedAuth = apiAudit.filter((a) => a.authRequiredExpected && !a.hasSessionCheck);
const stackLeaks = apiAudit.filter((a) => a.leaksStack);
const noTryCatch = apiAudit.filter((a) => !a.hasTryCatch && !a.file.includes("[...nextauth]") && !a.file.includes("[...catchall]"));

console.log("Deep API Audit Summary:");
console.log("Total APIs:", apiAudit.length);
console.log("Expected Auth but missing session/secret check:", unguardedExpectedAuth.map((a) => `${a.path} (${a.file})`));
console.log("Stack leaks:", stackLeaks.map((a) => `${a.path} (${a.file})`));
console.log("No try/catch:", noTryCatch.map((a) => `${a.path} (${a.file})`));

fs.writeFileSync(path.join(ROOT, "portal-complete-audit/api-static-audit.json"), JSON.stringify(apiAudit, null, 2));
