import { PrismaClient } from "@prisma/client";

async function check(label, url) {
  if (!url) return console.log(label, "NOT_CONFIGURED");
  const p = new PrismaClient({ datasources: { db: { url } } });
  try {
    await p.$queryRaw`SELECT 1 as ok`;
    console.log(label, "CONNECTED");
  } catch (e) {
    console.log(label, "FAILED:", e.message.split("\n").pop());
  } finally {
    await p.$disconnect().catch(() => {});
  }
}

await check("DATABASE_URL", process.env.DATABASE_URL);
await check("DIRECT_URL", process.env.DIRECT_URL);
