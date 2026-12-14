import styles from './Modal.module.css';
import { FiX } from 'react-icons/fi';
import { useCountdown } from '../../hooks/useCountdown';
import { fmtTurfTime, formatCountdown, formatINR } from '../../utils/format';
import Button from '../Button/Button';

export default function BookingHoldModal({
  holdData,
  turf,
  weatherSlot,
  serverOffsetMs,
  busy,
  error,
  onConfirm,
  onRelease,
  onMinimize,
  onExpired,
}) {
  const remainingMs = useCountdown({
    targetIso: holdData?.holdExpiresAt,
    serverOffsetMs,
    onExpire: onExpired,
  });

  if (!holdData) return null;

  const rainChance =
    holdData.rainChanceAtBooking ?? weatherSlot?.rainChance ?? null;
  const highRain = rainChance !== null && rainChance >= 60;

  return (
    <div
      className={styles.backdrop}
      data-lenis-prevent
      role="dialog"
      aria-modal="true"
      aria-labelledby="hold-modal-title"
    >
      <div className={styles.dialog}>
        <div className={styles.header}>
          <div>
            <p className="mono sm">5-Minute Slot Hold</p>
            <h5 id="hold-modal-title" style={{ marginTop: '0.35rem' }}>
              {turf.name}
            </h5>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onMinimize}
            aria-label="Minimize hold modal"
            title="Minimize while hold stays active"
          >
            <FiX />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.countdownBox}>
            <span className="mono sm">Hold expires in</span>
            <span className={styles.countdownValue}>
              {formatCountdown(remainingMs)}
            </span>
          </div>

          <div className={styles.gridSummary}>
            <div className={styles.summaryCell}>
              <span className="mono sm">Date</span>
              <strong>{holdData.booking.date}</strong>
            </div>
            <div className={styles.summaryCell}>
              <span className="mono sm">Slot Hour</span>
              <strong>
                {holdData.booking.slotStart || holdData.slotStart
                  ? fmtTurfTime(
                      holdData.booking.slotStart || holdData.slotStart,
                      turf.timezone || 'Asia/Kolkata',
                    )
                  : holdData.startTime}{' '}
                (1 hr)
              </strong>
            </div>
            <div className={styles.summaryCell}>
              <span className="mono sm">Sport</span>
              <strong>{turf.sport}</strong>
            </div>
            <div className={styles.summaryCell}>
              <span className="mono sm">Total Price</span>
              <strong>{formatINR(holdData.booking.pricePaise)}</strong>
            </div>
          </div>

          {highRain ? (
            <div className={styles.alertWarn}>
              <p className="mono sm">Rain Warning · {rainChance}% Chance</p>
              <p className="sm">
                Heavy rain is forecast during this slot. You still qualify for a
                100% rain-check refund if you cancel before start while rain
                remains &ge; 60%.
              </p>
            </div>
          ) : rainChance === null ? (
            <div className={styles.alertInfo}>
              <p className="mono sm">Weather Advisory</p>
              <p className="sm">
                Forecast unavailable right now — you can still confirm and book
                this slot normally.
              </p>
            </div>
          ) : (
            <div className={styles.alertAccent}>
              <p className="mono sm">Sky Check · {rainChance}% Rain</p>
              <p className="sm">
                Low rain probability. Standard cancellation rules apply (&ge;24h:
                100%, &lt;24h dry: 50%). If the forecast rises to 60% or more
                within 24 hours of your slot, cancelling gives a full refund.
              </p>
            </div>
          )}

          {error ? <div className={styles.alertError}>{error}</div> : null}
        </div>

        <div className={styles.actions}>
          <Button
            variant="primary"
            compact
            disabled={busy || remainingMs <= 0}
            onClick={onConfirm}
            className={styles.actionBtn}
          >
            {busy
              ? 'Confirming...'
              : highRain
                ? 'Book anyway'
                : 'Confirm booking'}
          </Button>
          <Button
            variant="secondary"
            compact
            disabled={busy}
            onClick={onRelease}
            className={styles.actionBtn}
          >
            Release slot
          </Button>
        </div>
      </div>
    </div>
  );
}
