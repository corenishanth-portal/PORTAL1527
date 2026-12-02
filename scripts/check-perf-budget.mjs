import fs from "fs";
import path from "path";

/**
 * Startup & Bundle Performance Budget Guard
 * Verifies `.next/static/chunks` sizes after `npm run build` so heavy libraries
 * (PDF, Excel, Charts) remain code-split and don't silently bloat initial JS.
 */

const ROOT_DIR = process.cwd();
const CHUNKS_DIR = path.join(ROOT_DIR, ".next", "static", "chunks");
const APP_CHUNKS_DIR = path.join(CHUNKS_DIR, "app");

// Budget thresholds (in bytes)
const MAX_TOTAL_CHUNKS_BYTES = 8 * 1024 * 1024; // 8.0 MiB across all client chunks
const MAX_SINGLE_NON_LAZY_CHUNK_BYTES = 750 * 1024; // 750 KiB for any single chunk outside lazy feature pages
const MAX_LAYOUT_CHUNK_BYTES = 300 * 1024; // 300 KiB for root/dashboard layout entry chunks

function walkJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkJsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      const stat = fs.statSync(full);
      results.push({
        file: path.relative(CHUNKS_DIR, full).replace(/\\/g, "/"),
        size: stat.size,
      });
    }
  }
  return results;
}

function formatKb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

if (!fs.existsSync(CHUNKS_DIR)) {
  console.error("❌ .next/static/chunks not found. Run 'npm run build' first.");
  process.exit(1);
}

const allChunks = walkJsFiles(CHUNKS_DIR).sort((a, b) => b.size - a.size);
const totalBytes = allChunks.reduce((sum, c) => sum + c.size, 0);

console.log("================================================================================");
console.log("PERFORMANCE & BUNDLE BUDGET CHECK");
console.log("================================================================================");
console.log(`Total JS chunks: ${allChunks.length} files, ${formatKb(totalBytes)} (${(totalBytes / (1024 * 1024)).toFixed(2)} MB)`);
console.log(`Budget limit   : ${(MAX_TOTAL_CHUNKS_BYTES / (1024 * 1024)).toFixed(2)} MB\n`);

console.log("Top 10 largest client chunks:");
for (const chunk of allChunks.slice(0, 10)) {
  console.log(`  - ${chunk.file.padEnd(55)} ${formatKb(chunk.size)}`);
}
console.log("");

let hasFailure = false;

if (totalBytes > MAX_TOTAL_CHUNKS_BYTES) {
  console.error(`❌ Total client chunk size ${formatKb(totalBytes)} exceeds ${formatKb(MAX_TOTAL_CHUNKS_BYTES)}`);
  hasFailure = true;
}

// Check layout chunks specifically (loaded on every dashboard/app startup)
if (fs.existsSync(APP_CHUNKS_DIR)) {
  const layoutChunks = walkJsFiles(APP_CHUNKS_DIR).filter((c) =>
    /(^|\/)(layout|dashboard\/layout)-[a-f0-9]+\.js$/i.test(c.file)
  );
  for (const lc of layoutChunks) {
    if (lc.size > MAX_LAYOUT_CHUNK_BYTES) {
      console.error(`❌ Startup layout chunk ${lc.file} (${formatKb(lc.size)}) exceeds ${formatKb(MAX_LAYOUT_CHUNK_BYTES)}`);
      hasFailure = true;
    } else {
      console.log(`✅ Layout chunk OK: ${lc.file} (${formatKb(lc.size)})`);
    }
  }
}

// Check framework/main/webpack chunks
const coreChunks = allChunks.filter((c) => /^(framework|main|webpack|polyfills)-/.test(c.file));
for (const cc of coreChunks) {
  if (cc.size > MAX_SINGLE_NON_LAZY_CHUNK_BYTES) {
    console.error(`❌ Core runtime chunk ${cc.file} (${formatKb(cc.size)}) exceeds ${formatKb(MAX_SINGLE_NON_LAZY_CHUNK_BYTES)}`);
    hasFailure = true;
  }
}

if (hasFailure) {
  process.exit(1);
}

console.log("\n✅ All startup bundle performance budgets passed.");
