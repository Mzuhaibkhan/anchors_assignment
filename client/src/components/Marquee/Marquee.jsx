import styles from './Marquee.module.css';

const PHRASE =
  'Live hourly slots · 5-minute atomic hold · Rain-check guarantee · Geo-indexed turfs';

export default function Marquee() {
  return (
    <section className={styles.marquee} aria-label={PHRASE}>
      <div className={styles.track}>
        {[0, 1].map((idx) => (
          <p
            key={idx}
            className={styles.line}
            aria-hidden={idx === 1 ? true : undefined}
          >
            {PHRASE}
            <span className={styles.dot} />
            {PHRASE}
            <span className={styles.dot} />
          </p>
        ))}
      </div>
    </section>
  );
}
