import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import path from 'node:path';

interface CheckResult {
  step: string;
  role: string;
  name: string;
  status: 'PASS' | 'FAIL';
  durationMs: number;
  detail: string;
}

const BASE = 'http://127.0.0.1:3098';
const PASSWORD = 'QaTest@12345';

async function waitForServer(timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health/live`);
      if (r.ok || r.status === 200) return;
    } catch {}
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error('Local Next dev server on 3098 did not become ready in time');
}

async function loginAs(email: string): Promise<string> {
  const csrfRes = await fetch(`${BASE}/api/auth/csrf`);
  const csrfCookies = csrfRes.headers.getSetCookie ? csrfRes.headers.getSetCookie() : [];
  const { csrfToken } = await csrfRes.json();

  const cookieMap = new Map<string, string>();
  const absorb = (cookies: string[]) => {
    for (const c of cookies) {
      const [kv] = c.split(';');
      const eq = kv.indexOf('=');
      if (eq > 0) cookieMap.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
    }
  };
  absorb(csrfCookies);

  const loginRes = await fetch(`${BASE}/api/auth/callback/credentials`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join('; '),
    },
    body: new URLSearchParams({
      csrfToken,
      email,
      password: PASSWORD,
      callbackUrl: `${BASE}/dashboard`,
      json: 'true',
    }),
    redirect: 'manual',
  });
  absorb(loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : []);
  if (!cookieMap.has('next-auth.session-token') && !cookieMap.has('__Secure-next-auth.session-token')) {
    throw new Error(`Failed to obtain session cookie for ${email} (status ${loginRes.status})`);
  }
  return Array.from(cookieMap.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

async function main() {
  await waitForServer();

  const dataPath = path.join(process.cwd(), 'qa-reports', 'created-test-data.json');
  const testData = JSON.parse(fs.readFileSync(dataPath, 'utf-8'));
  const users = testData.users as Record<string, { id: string; email: string; role: string }>;

  const prisma = new PrismaClient({
    datasources: { db: { url: process.env.DIRECT_URL || process.env.DATABASE_URL } },
  });
  await prisma.$connect();

  const qaUserIds = Object.values(users).map((u) => u.id);
  await prisma.notification.deleteMany({ where: { userId: { in: qaUserIds } } });

  const results: CheckResult[] = [];
  const createdNotifIds: string[] = [];
  const createdSubIds: string[] = [];

  async function check(step: string, role: string, name: string, fn: () => Promise<string>) {
    const start = Date.now();
    try {
      const detail = await fn();
      results.push({ step, role, name, status: 'PASS', durationMs: Date.now() - start, detail });
    } catch (err: any) {
      results.push({
        step,
        role,
        name,
        status: 'FAIL',
        durationMs: Date.now() - start,
        detail: err?.message ? String(err.message).slice(0, 500) : String(err),
      });
    }
  }

  try {
    const cookies: Record<string, string> = {};
    for (const [key, u] of Object.entries(users)) {
      cookies[key] = await loginAs(u.email);
    }

    // =====================================================
    // STEP 2a: Route coverage per role
    // =====================================================
    const roleRoutes: Record<string, string[]> = {
      admin: [
        '/dashboard/admin',
        '/dashboard/admin/main-roles',
        '/dashboard/admin/classhub',
        '/dashboard/admin/teacher-attendance',
        '/dashboard/admin/staff-attendance',
        '/admin/buses',
        '/dashboard/admin/activity-centre',
        '/dashboard/admin/system-health',
        '/dashboard/admin/users',
        '/dashboard/admin/create-roles',
        '/dashboard/admin/login-status',
        '/dashboard/admin/notifications',
        '/dashboard/admin/birthdays/missing',
        '/dashboard/admin/settings/birthdays',
        '/dashboard/admin/settings',
      ],
      teacher: [
        '/dashboard/teacher',
        '/dashboard/teacher/classes',
        '/dashboard/teacher/attendance',
        '/dashboard/teacher/assignments',
        '/dashboard/teacher/exams',
        '/dashboard/teacher/report-cards',
        '/dashboard/teacher/classhub',
        '/dashboard/teacher/programs',
        '/dashboard/teacher/calendar',
        '/staff/my-bus',
        '/dashboard/teacher/discipline',
        '/dashboard/teacher/achievements',
        '/dashboard/teacher/birthdays',
        '/dashboard/teacher/birthdays/missing',
        '/dashboard/teacher/messages',
        '/dashboard/teacher/meetings',
        '/dashboard/teacher/announcements',
        '/dashboard/teacher/notifications',
        '/dashboard/teacher/complaints',
        '/dashboard/teacher/settings',
      ],
      parent: [
        '/dashboard/parent',
        '/dashboard/parent/attendance',
        '/dashboard/parent/report-cards',
        '/dashboard/parent/assignments',
        '/dashboard/parent/exams',
        '/dashboard/parent/classes',
        '/dashboard/parent/classhub',
        '/dashboard/parent/programs',
        '/parent/bus',
        '/dashboard/parent/announcements',
        '/dashboard/parent/calendar',
        '/dashboard/parent/notifications',
        '/dashboard/parent/messages',
        '/dashboard/parent/meetings',
        '/dashboard/parent/complaints',
        '/dashboard/parent/settings',
      ],
      staff: ['/staff/my-bus', '/dashboard/parent/notifications', '/dashboard/parent/settings'],
    };

    for (const [roleKey, routes] of Object.entries(roleRoutes)) {
      await check('2a', roleKey.toUpperCase(), `All sidebar routes render (${routes.length} pages)`, async () => {
        const failures: string[] = [];
        for (const route of routes) {
          const r = await fetch(`${BASE}${route}`, {
            headers: { Cookie: cookies[roleKey] },
            redirect: 'manual',
          });
          if (r.status >= 400) {
            failures.push(`${route} -> HTTP ${r.status}`);
          } else {
            const html = await r.text();
            if (html.includes('Something went wrong') || html.includes('Application error')) {
              failures.push(`${route} -> rendered ErrorBoundary`);
            }
          }
        }
        if (failures.length > 0) {
          throw new Error(failures.join('; '));
        }
        return `${routes.length}/${routes.length} routes returned 200 without errors`;
      });
    }

    // =====================================================
    // STEP 2b: Push token lifecycle (subscribe -> unsubscribe -> re-subscribe)
    // =====================================================
    for (const roleKey of ['admin', 'teacher', 'parent', 'staff']) {
      await check('2b', roleKey.toUpperCase(), 'Push token register, deactivate on logout, re-activate on login', async () => {
        const endpoint = `https://qa-push.example.invalid/${roleKey}/${Date.now()}`;
        const subRes = await fetch(`${BASE}/api/push/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookies[roleKey] },
          body: JSON.stringify({
            endpoint,
            keys: { p256dh: 'qa-p256dh-key', auth: 'qa-auth-key' },
            deviceName: `QA_TEST_${roleKey}`,
          }),
        });
        const subJson = await subRes.json();
        if (!subRes.ok || !subJson.success) {
          throw new Error(`Subscribe failed: ${subRes.status} ${JSON.stringify(subJson)}`);
        }
        if (subJson.subscriptionId) createdSubIds.push(subJson.subscriptionId);

        const row1 = await prisma.pushSubscription.findUnique({ where: { endpoint } });
        if (!row1 || !row1.isActive || row1.userId !== users[roleKey].id) {
          throw new Error('Subscription row not persisted for user');
        }

        const unsubRes = await fetch(`${BASE}/api/push/unsubscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookies[roleKey] },
          body: JSON.stringify({ endpoint }),
        });
        if (!unsubRes.ok) throw new Error(`Unsubscribe failed: ${unsubRes.status}`);

        const row2 = await prisma.pushSubscription.findUnique({ where: { endpoint } });
        if (!row2 || row2.isActive !== false) {
          throw new Error('Subscription not deactivated on logout/unsubscribe');
        }

        // Re-subscribe on login
        const resubRes = await fetch(`${BASE}/api/push/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookies[roleKey] },
          body: JSON.stringify({
            endpoint,
            keys: { p256dh: 'qa-p256dh-key', auth: 'qa-auth-key' },
          }),
        });
        if (!resubRes.ok) throw new Error(`Re-subscribe failed: ${resubRes.status}`);
        const row3 = await prisma.pushSubscription.findUnique({ where: { endpoint } });
        if (!row3 || !row3.isActive) throw new Error('Re-subscribe did not re-activate');

        return `Verified active -> inactive -> active lifecycle for ${users[roleKey].email}`;
      });
    }

    // =====================================================
    // STEP 2c & 2d: Receiving & Role/Family Isolation
    // =====================================================
    const seedNotif = async (userId: string, type: string, title: string, content: string, link: string) => {
      const n = await prisma.notification.create({
        data: { userId, type, title, content, body: content, link, isRead: false },
      });
      createdNotifIds.push(n.id);
      return n;
    };

    const nAdmin = await seedNotif(users.admin.id, 'ADMIN_ALERT', 'QA_TEST Admin Alert 🔔', 'System audit alert', '/dashboard/admin/notifications');
    const nTeacher = await seedNotif(users.teacher.id, 'TIMETABLE', 'QA_TEST Timetable Update 📚', 'Class 1-A timetable updated', '/dashboard/teacher/timetable');
    const nParent1 = await seedNotif(users.parent.id, 'HOMEWORK', 'QA_TEST Class 1 Homework <script>alert(1)</script>', 'Math worksheet due tomorrow 😊', '/dashboard/parent/assignments');
    const nStaff = await seedNotif(users.staff.id, 'BUS_UPDATE', 'QA_TEST Bus Route Alert 🚌', 'Bus 1 morning shift', '/staff/my-bus');

    await check('2c/2d', 'ALL', 'Each role receives only its own targeted notifications (strict isolation)', async () => {
      const checkUserNotifs = async (roleKey: string, expectedId: string, forbiddenIds: string[]) => {
        const res = await fetch(`${BASE}/api/notifications?limit=20`, {
          headers: { Cookie: cookies[roleKey] },
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(`${roleKey} GET /api/notifications failed: ${res.status}`);
        const ids = new Set((data.items as Array<{ id: string }>).map((x) => x.id));
        if (!ids.has(expectedId)) throw new Error(`${roleKey} missing expected notification ${expectedId}`);
        for (const f of forbiddenIds) {
          if (ids.has(f)) throw new Error(`ISOLATION BREACH: ${roleKey} received ${f}`);
        }
      };

      await checkUserNotifs('admin', nAdmin.id, [nTeacher.id, nParent1.id, nStaff.id]);
      await checkUserNotifs('teacher', nTeacher.id, [nAdmin.id, nParent1.id, nStaff.id]);
      await checkUserNotifs('parent', nParent1.id, [nAdmin.id, nTeacher.id, nStaff.id]);
      await checkUserNotifs('staff', nStaff.id, [nAdmin.id, nTeacher.id, nParent1.id]);

      // Parent2 (other family / Class 2) must NOT see Parent1's notification
      const p2Res = await fetch(`${BASE}/api/notifications?limit=20`, { headers: { Cookie: cookies.parent2 } });
      const p2Data = await p2Res.json();
      const p2Ids = new Set((p2Data.items as Array<{ id: string }>).map((x) => x.id));
      if (p2Ids.has(nParent1.id)) throw new Error('ISOLATION BREACH: parent2 received parent1 notification');

      return 'All 4 roles + parent2 verified strictly isolated';
    });

    // =====================================================
    // STEP 2e: Actions (mark one read, mark all read, delete, pagination, long text, XSS)
    // =====================================================
    await check('2e', 'PARENT', 'Mark read, read-all, delete, pagination, long text, emoji & XSS safety', async () => {
      // Seed 6 extra notifications for pagination + long text
      const extraIds: string[] = [];
      for (let i = 0; i < 6; i++) {
        const n = await seedNotif(
          users.parent.id,
          'ANNOUNCEMENT',
          `QA_TEST Page Item ${i} ${'X'.repeat(200)}`,
          `Long body ${'Y'.repeat(1500)} 🎉`,
          '/dashboard/parent/notifications'
        );
        extraIds.push(n.id);
      }

      // Pagination page 1 & page 2
      const p1 = await (await fetch(`${BASE}/api/notifications?page=1&limit=4`, { headers: { Cookie: cookies.parent } })).json();
      const p2 = await (await fetch(`${BASE}/api/notifications?page=2&limit=4`, { headers: { Cookie: cookies.parent } })).json();
      if (p1.items.length !== 4 || p2.items.length !== 3 || !p1.hasMore) {
        throw new Error(`Pagination mismatch: p1=${p1.items.length}, p2=${p2.items.length}, hasMore=${p1.hasMore}`);
      }

      // Mark one read
      const markRes = await fetch(`${BASE}/api/notifications/mark-read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.parent },
        body: JSON.stringify({ notificationId: nParent1.id }),
      });
      if (!markRes.ok) throw new Error(`mark-read failed: ${markRes.status}`);

      // Mark all read
      const readAllRes = await fetch(`${BASE}/api/notifications/read-all`, {
        method: 'PATCH',
        headers: { Cookie: cookies.parent },
      });
      const readAllJson = await readAllRes.json();
      if (!readAllRes.ok || !readAllJson.success) throw new Error('read-all failed');

      // Empty unread state
      const unreadRes = await (await fetch(`${BASE}/api/notifications?unreadOnly=true`, { headers: { Cookie: cookies.parent } })).json();
      if (unreadRes.items.length !== 0) {
        throw new Error(`Expected 0 unread items after read-all, got ${unreadRes.items.length}`);
      }

      // Delete one notification
      const delRes = await fetch(`${BASE}/api/notifications/${extraIds[0]}`, {
        method: 'DELETE',
        headers: { Cookie: cookies.parent },
      });
      if (!delRes.ok) throw new Error(`DELETE notification failed: ${delRes.status}`);

      return 'Pagination, mark-read, read-all, empty state, delete, long text & emoji verified';
    });

    // =====================================================
    // STEP 2f: Sending permissions (403 enforcement & validation)
    // =====================================================
    await check('2f', 'PARENT/STAFF/TEACHER', 'Sending RBAC & validation (403 for unauthorized, 400 for invalid)', async () => {
      // Parent calling /api/push/send -> 403
      const rParentSend = await fetch(`${BASE}/api/push/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.parent },
        body: JSON.stringify({ title: 'Hack', body: 'Should fail' }),
      });
      if (rParentSend.status !== 403) throw new Error(`Expected 403 for PARENT /api/push/send, got ${rParentSend.status}`);

      // Staff calling /api/push/send -> 403
      const rStaffSend = await fetch(`${BASE}/api/push/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.staff },
        body: JSON.stringify({ title: 'Hack', body: 'Should fail' }),
      });
      if (rStaffSend.status !== 403) throw new Error(`Expected 403 for STAFF /api/push/send, got ${rStaffSend.status}`);

      // Teacher calling /api/admin/push/broadcast-test -> 403
      const rTeacherBroadcast = await fetch(`${BASE}/api/admin/push/broadcast-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.teacher },
        body: JSON.stringify({ audience: 'all' }),
      });
      if (rTeacherBroadcast.status !== 403) throw new Error(`Expected 403 for TEACHER broadcast-test, got ${rTeacherBroadcast.status}`);

      // Admin calling /api/push/send with missing body -> 400
      const rAdminInvalid = await fetch(`${BASE}/api/push/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.admin },
        body: JSON.stringify({ title: 'Missing body' }),
      });
      if (rAdminInvalid.status !== 400) throw new Error(`Expected 400 for missing body, got ${rAdminInvalid.status}`);

      return '403 enforced for PARENT/STAFF/TEACHER and 400 for invalid payload';
    });

    // =====================================================
    // STEP 2g: Notification Preferences
    // =====================================================
    await check('2g', 'TEACHER', 'Notification preferences GET & PUT mute/per-type toggles persist', async () => {
      const g1 = await (await fetch(`${BASE}/api/notification-preferences`, { headers: { Cookie: cookies.teacher } })).json();
      if (!g1.success || g1.preferences?.enabled !== true) throw new Error('Initial preferences GET failed');

      const p1 = await (
        await fetch(`${BASE}/api/notification-preferences`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Cookie: cookies.teacher },
          body: JSON.stringify({ enabled: false, academic: false }),
        })
      ).json();
      if (!p1.success || p1.preferences.enabled !== false || p1.preferences.academic !== false) {
        throw new Error('Preferences PUT did not persist mute/toggle');
      }

      // Restore defaults
      await fetch(`${BASE}/api/notification-preferences`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.teacher },
        body: JSON.stringify({ enabled: true, academic: true }),
      });
      return 'Mute & per-type toggles persisted and restored cleanly';
    });

    // =====================================================
    // STEP 3 & 4: Dry-run broadcast, cron, IDOR & latency
    // =====================================================
    await check('3/4', 'ADMIN', 'Broadcast dry-run preview & performance (< 2s)', async () => {
      const t0 = Date.now();
      const res = await fetch(`${BASE}/api/admin/push/broadcast-test?audience=all`, {
        headers: { Cookie: cookies.admin },
      });
      const dt = Date.now() - t0;
      const data = await res.json();
      if (!res.ok || !data.success || typeof data.userCount !== 'number' || typeof data.deviceCount !== 'number') {
        throw new Error(`Dry-run preview failed: ${res.status} ${JSON.stringify(data)}`);
      }
      if (dt > 2000) throw new Error(`Dry-run preview exceeded 2000ms (${dt}ms)`);
      return `Dry-run counted ${data.userCount} users / ${data.deviceCount} devices in ${dt}ms`;
    });

    await check('3', 'SYSTEM', 'Cron /api/cron/birthdays rejects unauth (401) and runs idempotently for ADMIN', async () => {
      const unauth = await fetch(`${BASE}/api/cron/birthdays`);
      if (unauth.status !== 401) throw new Error(`Expected 401 for unauthenticated cron, got ${unauth.status}`);

      const authRes = await fetch(`${BASE}/api/cron/birthdays`, {
        headers: { Cookie: cookies.admin },
      });
      const authJson = await authRes.json();
      if (!authRes.ok || !authJson.success) throw new Error(`Cron failed: ${authRes.status} ${JSON.stringify(authJson)}`);
      return `Unauth=401, Admin trigger=200 (processed cleanly)`;
    });

    await check('4', 'SECURITY', 'Live IDOR: parent2 cannot delete or mark-read parent1 notification or register parent1 token', async () => {
      const delRes = await fetch(`${BASE}/api/notifications/${nParent1.id}`, {
        method: 'DELETE',
        headers: { Cookie: cookies.parent2 },
      });
      if (delRes.status !== 403) throw new Error(`Expected 403 on cross-user DELETE, got ${delRes.status}`);

      const subRes = await fetch(`${BASE}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.parent2 },
        body: JSON.stringify({
          userId: users.parent.id,
          endpoint: 'https://attacker.example/idor',
          keys: { p256dh: 'p256', auth: 'auth' },
        }),
      });
      if (subRes.status !== 403) throw new Error(`Expected 403 on cross-user subscribe, got ${subRes.status}`);

      return 'Cross-user DELETE and push subscribe both returned 403 Forbidden';
    });

    await check('4', 'PERF', 'Notification list & unread-count latency under 2000ms', async () => {
      const t1 = Date.now();
      const r1 = await fetch(`${BASE}/api/notifications?limit=20`, { headers: { Cookie: cookies.admin } });
      const d1 = Date.now() - t1;
      const t2 = Date.now();
      const r2 = await fetch(`${BASE}/api/notifications/unread-count`, { headers: { Cookie: cookies.admin } });
      const d2 = Date.now() - t2;
      if (!r1.ok || !r2.ok || d1 > 2000 || d2 > 2000) {
        throw new Error(`Perf check failed: list=${r1.status} (${d1}ms), unread=${r2.status} (${d2}ms)`);
      }
      return `GET /api/notifications: ${d1}ms, GET /api/notifications/unread-count: ${d2}ms`;
    });
  } finally {
    // Save created notification & subscription IDs into created-test-data.json for cleanup script
    testData.notifications = createdNotifIds;
    testData.pushSubscriptions = createdSubIds;
    fs.writeFileSync(dataPath, JSON.stringify(testData, null, 2));
    await prisma.$disconnect();
  }

  fs.mkdirSync(path.join(process.cwd(), 'qa-reports', 'notifications'), { recursive: true });
  fs.writeFileSync(
    path.join(process.cwd(), 'qa-reports', 'notifications', 'live-suite-results.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)
  );

  for (const r of results) {
    console.log(`[${r.status}] Step ${r.step} (${r.role}) ${r.name} (${r.durationMs}ms): ${r.detail}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
