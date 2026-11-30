import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const data = JSON.parse(fs.readFileSync(path.join(ROOT, "portal-complete-audit/all-routes.json"), "utf8"));
fs.mkdirSync(path.join(ROOT, "testing"), { recursive: true });

const pages = data.routes.filter((r) => r.type === "page");
const apis = data.routes.filter((r) => r.type === "api");
const boundaries = data.routes.filter((r) => r.type === "boundary");
const statics = data.routes.filter((r) => r.type === "static");

let routeMd = "# Route Inventory\n\n";
routeMd += `Generated: ${new Date().toISOString()}\n\n`;
routeMd += `- **Total Discovered Routes**: ${data.totalDiscovered}\n`;
routeMd += `- **Pages**: ${pages.length}\n`;
routeMd += `- **APIs**: ${apis.length}\n`;
routeMd += `- **Boundaries (layout/loading/error/not-found)**: ${boundaries.length}\n`;
routeMd += `- **Static/Workers**: ${statics.length}\n\n`;
routeMd += `## Pages (${pages.length})\n\n| # | Route Path | File | Auth Required | Roles Allowed | Dynamic Params | Orphan |\n|---|---|---|---|---|---|---|\n`;
pages.forEach((r, i) => {
  routeMd += `| ${i + 1} | \`${r.path}\` | \`${r.file}\` | ${r.authRequired} | ${r.rolesAllowed.join(", ")} | ${r.dynamicParams.join(", ") || "-"} | ${r.isOrphan} |\n`;
});
routeMd += `\n## Boundaries & Static (${boundaries.length + statics.length})\n\n| # | Type | Route Path | File |\n|---|---|---|---|\n`;
[...boundaries, ...statics].forEach((r, i) => {
  routeMd += `| ${i + 1} | ${r.type} | \`${r.path}\` | \`${r.file}\` |\n`;
});
fs.writeFileSync(path.join(ROOT, "testing/ROUTE_INVENTORY.md"), routeMd);

let apiMd = "# API Inventory\n\n";
apiMd += `Generated: ${new Date().toISOString()}\n\n`;
apiMd += `- **Total API Endpoints**: ${apis.length}\n\n`;
apiMd += `| # | Endpoint | Methods | File | Auth Required | Roles Allowed |\n|---|---|---|---|---|---|\n`;
apis.forEach((r, i) => {
  apiMd += `| ${i + 1} | \`${r.path}\` | ${r.methods.join(", ") || "UNKNOWN"} | \`${r.file}\` | ${r.authRequired} | ${r.rolesAllowed.join(", ")} |\n`;
});
fs.writeFileSync(path.join(ROOT, "testing/API_INVENTORY.md"), apiMd);

const compFiles = [];
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(tsx|ts)$/.test(e.name) && !/(page|route|layout|loading|error|not-found)\.(tsx|ts)$/.test(e.name)) {
      const content = fs.readFileSync(full, "utf8");
      const isClient = /^['"]use client['"]/m.test(content);
      const isServer = /import\s+['"]server-only['"]/m.test(content);
      compFiles.push({
        file: path.relative(ROOT, full).replace(/\\/g, "/"),
        kind: isClient ? "Client Component" : isServer ? "Server Module" : "Shared/Server Component",
        lines: content.split(/\r?\n/).length,
      });
    }
  }
}
walk(path.join(ROOT, "components"));
walk(path.join(ROOT, "frontend"));
walk(path.join(ROOT, "app"));

let compMd = "# Component & UI Module Inventory\n\n";
compMd += `Generated: ${new Date().toISOString()}\n\n`;
compMd += `- **Total Non-Route TSX/TS Modules**: ${compFiles.length}\n\n`;
compMd += `| # | File | Kind | Lines |\n|---|---|---|---|\n`;
compFiles.forEach((c, i) => {
  compMd += `| ${i + 1} | \`${c.file}\` | ${c.kind} | ${c.lines} |\n`;
});
fs.writeFileSync(path.join(ROOT, "testing/COMPONENT_INVENTORY.md"), compMd);
console.log("Generated inventories:", { pages: pages.length, apis: apis.length, components: compFiles.length });
