import { getCachedServerSession } from "@/backend/auth/sessionCache";
import { prisma } from "@/backend/db/prisma";
import styles from "../../dashboard.module.css";
import NotificationsClient from "./NotificationsClient";

export default async function AdminNotificationsPage() {
  const session = await getCachedServerSession();
  if (!session || session.user.role !== 'ADMIN') return null;

  const isEnabled = session.user.notificationsEnabled ?? true;

  const [adminUser, notifications, classes, activeUsers] = await Promise.all([
    prisma.user.findUnique({ where: { email: session.user.email! }, select: { id: true, notificationsEnabled: true } }),
    isEnabled ? prisma.notification.findMany({
      where: {
        userId: session.user.id,
        NOT: {
          AND: [
            { targetType: null },
            { type: "ANNOUNCEMENT" },
            { recipients: { none: {} } }
          ]
        }
      },
      take: 30,
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
        _count: {
          select: {
            recipients: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' }
    }) : Promise.resolve([]),
    prisma.class.findMany({ where: { isActive: true }, select: { id: true, name: true, section: true }, orderBy: { name: 'asc' } }),
    prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' }, take: 100 }),
  ]);

  const effectiveEnabled = adminUser?.notificationsEnabled ?? isEnabled;

  return (
    <div className={styles.dashboard}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <h1 className={styles.title} style={{ margin: 0 }}>Notifications</h1>
      </div>

      <NotificationsClient 
        notifications={effectiveEnabled ? (notifications as any) : []} 
        adminUserId={adminUser?.id ?? session.user.id} 
        initialEnabled={effectiveEnabled}
        classes={classes}
        users={activeUsers}
      />
    </div>
  );
}
