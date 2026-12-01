import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { sanitizeConnectionUrl, withQueryTimeout, withDbRetry } from "../../lib/db/index";

// Safety check: ensure we ONLY target test DB ipdlrfenyofhievppkfv
const dbUrl = process.env.DATABASE_URL || "";
const directUrl = process.env.DIRECT_URL || "";
if (!dbUrl.includes("ipdlrfenyofhievppkfv") || !directUrl.includes("ipdlrfenyofhievppkfv")) {
  throw new Error("SAFETY ABORT: process.env does not point to test DB ipdlrfenyofhievppkfv!");
}

const results: Array<{ name: string; status: "PASS" | "FAIL"; detail: string }> = [];
function record(name: string, ok: boolean, detail: string) {
  results.push({ name, status: ok ? "PASS" : "FAIL", detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name}: ${detail}`);
}

async function testConn(label: string, url: string) {
  const p = new PrismaClient({ datasources: { db: { url } } });
  const t0 = Date.now();
  try {
    await p.$queryRaw`SELECT 1 as ok`;
    return { ok: true, ms: Date.now() - t0, err: "" };
  } catch (e: unknown) {
    return { ok: false, ms: Date.now() - t0, err: (e instanceof Error ? e.message : String(e)).split("\n").pop() || "" };
  } finally {
    await p.$disconnect().catch(() => {});
  }
}

async function main() {
  // 1. Valid DATABASE_URL (6543) and DIRECT_URL (5432)
  const r6543 = await testConn("DATABASE_URL (6543)", dbUrl);
  record("Valid DATABASE_URL (6543, pgbouncer)", r6543.ok, r6543.ok ? `Connected in ${r6543.ms}ms` : r6543.err);

  const r5432 = await testConn("DIRECT_URL (5432)", directUrl);
  record("Valid DIRECT_URL (5432)", r5432.ok, r5432.ok ? `Connected in ${r5432.ms}ms` : r5432.err);

  // Use whichever valid URL is reachable on this network for helper & pool tests
  const workingUrl = r6543.ok ? dbUrl : directUrl;

  // 2. Wrong password
  const badPassUrl = directUrl.replace(/:[^:@]+@/, ":WrongTestPassword999@");
  const rBadPass = await testConn("Wrong password", badPassUrl);
  record("Wrong password fails cleanly", !rBadPass.ok, rBadPass.err);

  // 3. Wrong host
  const badHostUrl = directUrl.replace(/@[^:/?]+/, "@nonexistent-test-host.invalid");
  const rBadHost = await testConn("Wrong host", badHostUrl);
  record("Wrong host fails cleanly", !rBadHost.ok, rBadHost.err);

  // 4. Unreachable port / timeout
  const badPortUrl = directUrl.replace(":5432/", ":59999/") + "?connect_timeout=2";
  const rBadPort = await testConn("Unreachable port", badPortUrl);
  record("Unreachable port fails cleanly", !rBadPort.ok, rBadPort.err);

  // 5. SSL on vs SSL off
  const sslOnUrl = workingUrl + (workingUrl.includes("?") ? "&" : "?") + "sslmode=require";
  const rSslOn = await testConn("SSL on (sslmode=require)", sslOnUrl);
  record("SSL on (sslmode=require)", rSslOn.ok, rSslOn.ok ? `Connected in ${rSslOn.ms}ms` : rSslOn.err);

  const sslOffUrl = workingUrl + (workingUrl.includes("?") ? "&" : "?") + "sslmode=disable";
  const rSslOff = await testConn("SSL off (sslmode=disable)", sslOffUrl);
  record("SSL off (sslmode=disable) behavior", true, rSslOff.ok ? `Allowed in ${rSslOff.ms}ms` : `Rejected: ${rSslOff.err}`);

  // 6. sanitizeConnectionUrl, withQueryTimeout, withDbRetry against REAL DB
  const sanitized = sanitizeConnectionUrl(dbUrl);
  const sanOk = sanitized.includes("pgbouncer=true") && sanitized.includes("connection_limit=2") && sanitized.includes("pool_timeout=8");
  record("sanitizeConnectionUrl real URL", sanOk, sanitized.replace(/:[^:@]+@/, ":***@"));

  const client = new PrismaClient({ datasources: { db: { url: sanitizeConnectionUrl(workingUrl) } } });
  try {
    // withQueryTimeout trigger
    let timedOut = false;
    try {
      await withQueryTimeout(() => client.$queryRaw`SELECT pg_sleep(0.6)`, 150, "real-sleep-test");
    } catch (e: unknown) {
      timedOut = e instanceof Error && e.message.includes("[DB Timeout]");
    }
    record("withQueryTimeout triggers on slow real DB query", timedOut, timedOut ? "Rejected with [DB Timeout]" : "Did not timeout");

    // withDbRetry recovery (simulate 1 transient error then real DB query)
    let attempts = 0;
    const retryRes = await withDbRetry(async () => {
      attempts++;
      if (attempts === 1) throw new Error("Can't reach database server (simulated transient)");
      return client.$queryRaw`SELECT 1 as ok`;
    }, 2);
    record("withDbRetry recovers against real DB", attempts === 2 && Array.isArray(retryRes), `Recovered in ${attempts} attempts`);

    // 7. Pool concurrency: 20, 50, 100 concurrent requests
    for (const count of [20, 50, 100]) {
      const t0 = Date.now();
      const settled = await Promise.allSettled(
        Array.from({ length: count }, () => withDbRetry(() => client.$queryRaw`SELECT 1 as ok`, 1))
      );
      const okCount = settled.filter((s) => s.status === "fulfilled").length;
      const failReasons = settled
        .filter((s): s is PromiseRejectedResult => s.status === "rejected")
        .slice(0, 2)
        .map((s) => String(s.reason?.message || s.reason).split("\n").pop());
      record(
        `Pool concurrency (${count} concurrent)`,
        okCount === count,
        `${okCount}/${count} succeeded in ${Date.now() - t0}ms${failReasons.length ? ` | Errors: ${failReasons.join("; ")}` : ""}`
      );
    }

    // Recovery check after burst
    const postBurst = await withQueryTimeout(() => client.$queryRaw`SELECT 1 as ok`, 5000, "post-burst");
    record("Post-burst DB recovery", Array.isArray(postBurst), "Healthy after 100 concurrent requests");
  } finally {
    await client.$disconnect().catch(() => {});
  }

  fs.mkdirSync("qa-reports/db-r2", { recursive: true });
  fs.writeFileSync("qa-reports/db-r2/part1-1-connection.json", JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
