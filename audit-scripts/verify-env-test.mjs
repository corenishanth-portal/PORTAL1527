import fs from "node:fs";

if (!fs.existsSync(".env.test")) {
  console.error("ERROR: .env.test does not exist!");
  process.exit(1);
}

const txt = fs.readFileSync(".env.test", "utf8");
const get = (k) => {
  const m = txt.match(new RegExp(`^${k}=["']?([^"'\\r\\n]+)`, "m"));
  return m ? m[1].trim() : "";
};

const dbUrl = get("DATABASE_URL");
const directUrl = get("DIRECT_URL");
const supaUrl = get("NEXT_PUBLIC_SUPABASE_URL");
const bucket = get("S3_UPLOADS_BUCKET");
const endpoint = get("S3_ENDPOINT");

const dbHost = (dbUrl.match(/@([^:/?]+)/) || [])[1] || "none";
const dbRef = (dbUrl.match(/postgres\.([a-z0-9]+)/) || [])[1] || "none";
const supaRef = (supaUrl.match(/https:\/\/([a-z0-9]+)\.supabase\.co/) || [])[1] || "none";

console.log("Loaded .env.test (secrets masked):");
console.log({
  dbHost,
  dbRef,
  directHost: (directUrl.match(/@([^:/?]+)/) || [])[1] || "none",
  supaRef,
  bucket,
  endpointHost: (endpoint.match(/https:\/\/([^/]+)/) || [])[1] || "none",
});

const isProdDb = dbRef === "xmemexbzbdttotbkhxhz" || supaRef === "xmemexbzbdttotbkhxhz" || dbUrl.includes("xmemexbzbdttotbkhxhz");
const isProdBucket = bucket === "srt-portal-r2";

if (isProdDb || isProdBucket) {
  console.error("ABORT: .env.test matches production resources (xmemexbzbdttotbkhxhz or srt-portal-r2)!");
  process.exit(2);
}

console.log("SAFE: .env.test resources are completely distinct from production.");
