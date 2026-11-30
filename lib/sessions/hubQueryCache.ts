import "server-only";
import { revalidatePath } from "next/cache";

export function classifyPrismaError(route: string, err: unknown): {
  status: number;
  code: string;
  error: string;
  isMigrationPending: boolean;
} {
  const anyErr = err as { code?: string; message?: string };
  const code = anyErr?.code || "INTERNAL_ERROR";
  const rawMessage = anyErr?.message || (err instanceof Error ? err.message : String(err));

  console.error(
    JSON.stringify({
      level: "error",
      route,
      code,
      message: rawMessage.slice(0, 300),
      timestamp: new Date().toISOString(),
    })
  );

  if (code === "P2022" || code === "P2021" || rawMessage.includes("does not exist")) {
    return {
      status: 503,
      code: "MIGRATION_PENDING",
      error: "Database migration is pending. Please run docs/MIGRATION_HUBS.md against Supabase.",
      isMigrationPending: true,
    };
  }

  if (
    code === "P1001" ||
    code === "P1002" ||
    code === "P1008" ||
    rawMessage.includes("Can't reach database server") ||
    rawMessage.includes("timeout")
  ) {
    return {
      status: 503,
      code: "DB_UNREACHABLE",
      error: "Database is temporarily unreachable. Please retry in a moment.",
      isMigrationPending: false,
    };
  }

  return {
    status: 500,
    code,
    error: "Failed to process ClassHub request.",
    isMigrationPending: false,
  };
}

export function invalidateClassHubCaches() {
  const paths = [
    "/dashboard/admin/classhub",
    "/dashboard/admin/classhub/special-classes",
    "/dashboard/admin/classhub/tours-events",
    "/dashboard/teacher/classhub",
    "/dashboard/parent/classhub",
  ];
  for (const p of paths) {
    try {
      revalidatePath(p);
    } catch {
      // Ignore outside request context
    }
  }
}
