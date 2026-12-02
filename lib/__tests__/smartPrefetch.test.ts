import { describe, expect, it, vi } from "vitest";
import {
  getRolePriorityRoutes,
  normalizePrefetchHref,
  shouldAllowPrefetch,
  SmartPrefetchQueue,
} from "../../frontend/lib/navigation/smartPrefetch";

describe("smartPrefetch", () => {
  describe("normalizePrefetchHref", () => {
    const origin = "https://portal.example.com";

    it("normalizes internal relative and same-origin routes", () => {
      expect(normalizePrefetchHref("/dashboard/admin", origin)).toBe("/dashboard/admin");
      expect(normalizePrefetchHref("/dashboard/teacher?tab=classes#top", origin)).toBe(
        "/dashboard/teacher?tab=classes"
      );
      expect(normalizePrefetchHref("https://portal.example.com/parent/bus", origin)).toBe(
        "/parent/bus"
      );
    });

    it("rejects external origins, non-http protocols, APIs, and Next internals", () => {
      expect(normalizePrefetchHref("", origin)).toBeNull();
      expect(normalizePrefetchHref("https://evil.com/dashboard", origin)).toBeNull();
      expect(normalizePrefetchHref("mailto:admin@example.com", origin)).toBeNull();
      expect(normalizePrefetchHref("javascript:void(0)", origin)).toBeNull();
      expect(normalizePrefetchHref("/api/health", origin)).toBeNull();
      expect(normalizePrefetchHref("/_next/static/chunk.js", origin)).toBeNull();
    });
  });

  describe("shouldAllowPrefetch", () => {
    it("allows prefetch when online on normal connection", () => {
      expect(
        shouldAllowPrefetch({
          isOnline: true,
          connection: { saveData: false, effectiveType: "4g" },
        })
      ).toBe(true);
    });

    it("blocks prefetch when offline", () => {
      expect(shouldAllowPrefetch({ isOnline: false })).toBe(false);
    });

    it("blocks prefetch on Data Saver or slow-2g/2g networks", () => {
      expect(
        shouldAllowPrefetch({
          isOnline: true,
          connection: { saveData: true, effectiveType: "4g" },
        })
      ).toBe(false);
      expect(
        shouldAllowPrefetch({
          isOnline: true,
          connection: { saveData: false, effectiveType: "2g" },
        })
      ).toBe(false);
      expect(
        shouldAllowPrefetch({
          isOnline: true,
          connection: { saveData: false, effectiveType: "slow-2g" },
        })
      ).toBe(false);
    });
  });

  describe("getRolePriorityRoutes", () => {
    it("returns priority routes for admin, teacher, parent, staff, and generic dashboard", () => {
      expect(getRolePriorityRoutes("/dashboard/admin/students")).toContain(
        "/dashboard/admin/main-roles"
      );
      expect(getRolePriorityRoutes("/dashboard/teacher")).toContain(
        "/dashboard/teacher/classes"
      );
      expect(getRolePriorityRoutes("/dashboard/parent")).toContain(
        "/dashboard/parent/attendance"
      );
      expect(getRolePriorityRoutes("/staff/my-bus")).toContain("/staff/my-bus");
      expect(getRolePriorityRoutes("/dashboard")).toContain("/notifications");
      expect(getRolePriorityRoutes("/login")).toEqual([]);
    });
  });

  describe("SmartPrefetchQueue", () => {
    it("deduplicates repeated prefetch calls for the same href", () => {
      const fn = vi.fn();
      const queue = new SmartPrefetchQueue(fn, () => true);

      expect(queue.prefetch("/dashboard/admin")).toBe(true);
      expect(queue.prefetch("/dashboard/admin")).toBe(false);
      expect(queue.prefetch("/dashboard/admin/students")).toBe(true);

      expect(fn).toHaveBeenCalledTimes(2);
      expect(queue.hasPrefetched("/dashboard/admin")).toBe(true);
      expect(queue.size()).toBe(2);
    });

    it("does not enqueue or mark seen when canPrefetch returns false", () => {
      const fn = vi.fn();
      let allowed = false;
      const queue = new SmartPrefetchQueue(fn, () => allowed);

      expect(queue.prefetch("/dashboard/admin")).toBe(false);
      expect(queue.hasPrefetched("/dashboard/admin")).toBe(false);
      expect(fn).not.toHaveBeenCalled();

      allowed = true;
      expect(queue.prefetch("/dashboard/admin")).toBe(true);
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });
});
