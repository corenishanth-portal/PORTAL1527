import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("production"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required for PostgreSQL connection"),
  DIRECT_URL: z.string().optional(),
  SUPABASE_USE_PORT_6543: z.string().optional(),
  SECONDARY_DATABASE_URL: z.string().optional(),
  SECONDARY_DIRECT_URL: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().optional(),
  SUPABASE_SECRET_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  NEXTAUTH_SECRET: z.string().min(16, "NEXTAUTH_SECRET must be at least 16 characters"),
  NEXTAUTH_URL: z.string().url().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  APP_BASE_URL: z.string().url().optional(),
  ALLOWED_ORIGINS: z.string().optional(),
  SETTINGS_INITIAL_PASSWORD: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  SMTP_EMAIL: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  NEXT_PUBLIC_VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().optional(),
  FIREBASE_SERVICE_ACCOUNT: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  S3_UPLOADS_BUCKET: z.string().optional(),
  S3_UPLOADS_REGION: z.string().optional(),
  S3_UPLOADS_KEY_ID: z.string().optional(),
  S3_UPLOADS_SECRET_KEY: z.string().optional(),
  S3_ENDPOINT: z.string().optional(),
  AWS_REGION: z.string().default("ap-southeast-1"),
  AWS_S3_BUCKET: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

/**
 * Validates environment variables. Set `strict: true` to fail fast at runtime
 * when required variables (DATABASE_URL, NEXTAUTH_SECRET) are missing.
 * Never logs or exposes variable values.
 */
export function validateEnv(options?: { strict?: boolean }): Env {
  if (process.env.NEXT_PHASE === "phase-production-build") {
    return process.env as unknown as Env;
  }

  if (cachedEnv) return cachedEnv;

  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const missingNames = result.error.issues.map((issue) => issue.path.join("."));
    const errorDetails = result.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");

    const message = `[env] Environment variable validation failed:\n${errorDetails}`;
    console.error(message);

    if (options?.strict) {
      throw new Error(`Missing or invalid required environment variables: ${missingNames.join(", ")}`);
    }

    return (result.data || process.env) as unknown as Env;
  }

  cachedEnv = result.data;
  return cachedEnv;
}

/**
 * Fails fast with a clear error listing only the names of missing required variables.
 */
export function assertRequiredEnv(names: string[] = ["DATABASE_URL", "NEXTAUTH_SECRET"]): void {
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const missing = names.filter((name) => !process.env[name] || !process.env[name]!.trim());
  if (missing.length > 0) {
    throw new Error(`[env] Missing required environment variable(s): ${missing.join(", ")}`);
  }
}
