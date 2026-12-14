import styles from './SectionHeader.module.css';

export default function SectionHeader({
  left,
  right,
  variant = 'v1',
  bullet = false,
  overlay = true,
  className = '',
}) {
  return (
    <div
      className={`${styles.wrap}${overlay ? ` ${styles.wrapOverlay}` : ''} ${className}`}
    >
      <div
        className={`container ${styles.bar}${variant === 'v2' ? ` ${styles.v2}` : ''}`}
      >
        {left ? (
          <p className={`mono sm ${styles.label}`}>
            {bullet ? (
              <span
                className={styles.bullet}
                data-copy-bullet
                aria-hidden="true"
              />
            ) : null}
            <span data-copy-text>{left}</span>
          </p>
        ) : null}
        {right ? (
          <p className={`mono sm ${styles.label}`}>
            {bullet ? (
              <span
                className={styles.bullet}
                data-copy-bullet
                aria-hidden="true"
              />
            ) : null}
            <span data-copy-text>{right}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
