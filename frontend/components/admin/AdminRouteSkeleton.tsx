import styles from "@/frontend/components/classhub/ClassHub.module.css";

export default function AdminRouteSkeleton() {
  return (
    <div className={styles.page}>
      <div className={styles.skeletonCard} style={{ height: 56 }} />
      <div className={styles.statsGrid}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={styles.skeletonCard} style={{ height: 84 }} />
        ))}
      </div>
      <div className={styles.skeletonCard} style={{ height: 220 }} />
    </div>
  );
}
