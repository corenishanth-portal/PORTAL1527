import { getServerSession } from "next-auth/next";
import { getAuthOptions } from "@/backend/auth/authOptions";
import { prisma } from "@/backend/db/prisma";
import styles from "../../dashboard.module.css";
import NotificationsClient from "./NotificationsClient";

export default async function AdminNotificationsPage() {
  const session = await getServerSession(getAuthOptions());
  if (!session || session.user.role !== 'ADMIN') return null;

  const adminUser = await prisma.user.findUnique({ where: { email: session.user.email! } });

  const isEnabled = adminUser?.notificationsEnabled ?? true;

  const notifications = isEnabled ? await prisma.notification.findMany({
    where: {
      userId: adminUser?.id,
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
  }) : [];

  const [classes, activeUsers] = await Promise.all([
    prisma.class.findMany({ where: { isActive: true }, select: { id: true, name: true, section: true }, orderBy: { name: 'asc' } }),
    prisma.user.findMany({ where: { status: 'ACTIVE' }, select: { id: true, name: true, role: true }, orderBy: { name: 'asc' }, take: 100 })
  ]);

  return (
    <div className={styles.dashboard}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
        <h1 className={styles.title} style={{ margin: 0 }}>Notifications</h1>
      </div>

      <NotificationsClient 
        notifications={notifications as any} 
        adminUserId={adminUser?.id ?? ''} 
        initialEnabled={isEnabled}
        classes={classes}
        users={activeUsers}
      />
    </div>
  );
}
