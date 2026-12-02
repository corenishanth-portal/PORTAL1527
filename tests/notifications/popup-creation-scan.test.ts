import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue;
      out.push(...collectTsFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx"))) {
      out.push(full);
    }
  }
  return out;
}

describe("Notification Creation Paths Audit", () => {
  it("every prisma.notification.create/createMany creates per-user rows without accidentally marking recipient popupSeenAt", () => {
    const dirs = ["app", "backend", "lib", "frontend"].map((d) => path.join(ROOT, d));
    const files = dirs.flatMap(collectTsFiles);
    const creators: Array<{ file: string; hasUserId: boolean; hasUnexpectedPopupSeenAt: boolean }> = [];

    for (const file of files) {
      const content = fs.readFileSync(file, "utf8");
      if (!content.includes("prisma.notification.create")) continue;
      const rel = path.relative(ROOT, file).replace(/\\/g, "/");
      const hasUserId = content.includes("userId");
      // Only createNotificationAction.ts is allowed to set popupSeenAt on the admin sender's tracking masterNotification
      const hasUnexpectedPopupSeenAt =
        content.includes("popupSeenAt:") &&
        !rel.endsWith("createNotificationAction.ts");
      creators.push({ file: rel, hasUserId, hasUnexpectedPopupSeenAt });
    }

    expect(creators.length).toBeGreaterThanOrEqual(8);
    for (const c of creators) {
      expect(c.hasUserId, `${c.file} must set userId per-user`).toBe(true);
      expect(c.hasUnexpectedPopupSeenAt, `${c.file} must leave popupSeenAt null on creation`).toBe(false);
    }
  });
});
