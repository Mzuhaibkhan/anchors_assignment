import styles from './RainBadge.module.css';

const PROVIDER_NAMES = {
  'open-meteo': 'Open-Meteo',
  weatherapi: 'WeatherAPI.com',
  mock: 'Mock',
};

export default function RainBadge({
  weatherSlot,
  weatherProvider,
  loading,
  slotStatus,
}) {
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
  const providerLabel = weatherProvider
    ? PROVIDER_NAMES[weatherProvider] || weatherProvider
    : '';
  const viaText = providerLabel ? ` (via ${providerLabel})` : '';
  return (
    <span
      className={`${styles.badge} ${isHigh ? styles.high : styles.ok}`}
      title={
        isHigh
          ? `High rain warning (>= threshold)${viaText}: 100% rain-check refund applies if cancelled before start while rain stays high`
          : `Rain probability${viaText}`
      }
    >
      <span className={styles.dot} aria-hidden="true" />
      {weatherSlot.rainChance}% rain{isHigh ? ' · Rain alert' : ''}
    </span>
  );
}
