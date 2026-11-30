import styles from "@/frontend/components/classhub/ClassHub.module.css";

export default function ClassHubLoading() {
  return (
    <div className={styles.page}>
      <div className={styles.statsGrid}>
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className={styles.skeletonCard} style={{ height: 84 }} />
        ))}
      </div>
      <div className={styles.cardsGrid}>
        {[1, 2].map((i) => (
          <div key={i} className={styles.skeletonCard} />
        ))}
      </div>
    </div>
  );
}
