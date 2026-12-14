import styles from './RainBadge.module.css';

export default function RainBadge({ weatherSlot, loading, slotStatus }) {
  if (slotStatus === 'PAST' || weatherSlot?.status === 'past') {
    return null;
  }

  if (loading && !weatherSlot) {
    return <span className={`${styles.badge} ${styles.muted}`}>Checking sky…</span>;
  }

  if (!weatherSlot || weatherSlot.status === 'unavailable') {
    return (
      <span className={`${styles.badge} ${styles.muted}`}>
        Weather unavailable
      </span>
    );
  }

  if (weatherSlot.status === 'out_of_range') {
    return (
      <span className={`${styles.badge} ${styles.muted}`}>
        Forecast not available yet
      </span>
    );
  }

  const isHigh = Boolean(weatherSlot.high);
  return (
    <span
      className={`${styles.badge} ${isHigh ? styles.high : styles.ok}`}
      title={
        isHigh
          ? 'High rain warning (>= threshold): 100% rain-check refund applies if cancelled before start while rain stays high'
          : 'Rain probability'
      }
    >
      <span className={styles.dot} aria-hidden="true" />
      {weatherSlot.rainChance}% rain{isHigh ? ' · Rain alert' : ''}
    </span>
  );
}
