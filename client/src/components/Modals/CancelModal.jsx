import styles from './Modal.module.css';
import { FiX } from 'react-icons/fi';
import { formatINR } from '../../utils/format';
import Button from '../Button/Button';

export default function CancelModal({
  booking,
  quote,
  loadingQuote,
  quoteChangedNotice,
  busy,
  error,
  onConfirmCancel,
  onClose,
}) {
  if (!booking) return null;

  return (
    <div
      className={styles.backdrop}
      data-lenis-prevent
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-modal-title"
    >
      <div className={styles.dialog}>
        <div className={styles.header}>
          <div>
            <p className="mono sm">Cancellation &amp; Refund Quote</p>
            <h5 id="cancel-modal-title" style={{ marginTop: '0.35rem' }}>
              {booking.turf?.name || 'Turf Booking'}
            </h5>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close cancel dialog"
          >
            <FiX />
          </button>
        </div>

        <div className={styles.body}>
          {loadingQuote ? (
            <p className="mono sm">Computing live server refund quote...</p>
          ) : quote ? (
            <>
              <div className={styles.gridSummary}>
                <div className={styles.summaryCell}>
                  <span className="mono sm">Booked Price</span>
                  <strong>{formatINR(quote.pricePaise)}</strong>
                </div>
                <div className={styles.summaryCell}>
                  <span className="mono sm">Refund Amount</span>
                  <strong>
                    {formatINR(quote.amountPaise)} ({quote.percent}%)
                  </strong>
                </div>
                <div className={styles.summaryCell}>
                  <span className="mono sm">Rule Applied</span>
                  <strong>{quote.reason}</strong>
                </div>
                <div className={styles.summaryCell}>
                  <span className="mono sm">Rain Used</span>
                  <strong>
                    {quote.rainChanceUsed != null
                      ? `${quote.rainChanceUsed}% (${quote.rainSource}${quote.rainProvider ? ` · ${quote.rainProvider}` : ''})`
                      : quote.rainSource}
                  </strong>
                </div>
              </div>

              <div
                className={
                  quote.percent === 100 ? styles.alertAccent : styles.alertInfo
                }
              >
                <p className="mono sm">Refund Explanation</p>
                <p className="sm">{quote.message}</p>
              </div>
            </>
          ) : null}

          {quoteChangedNotice ? (
            <div className={styles.alertWarn}>
              <p className="mono sm">Quote Updated</p>
              <p className="sm">{quoteChangedNotice}</p>
            </div>
          ) : null}

          {error ? <div className={styles.alertError}>{error}</div> : null}
        </div>

        <div className={styles.actions}>
          <Button
            variant="primary"
            compact
            disabled={busy || loadingQuote || !quote}
            onClick={() => onConfirmCancel(quote.amountPaise)}
            className={styles.actionBtn}
          >
            {busy ? 'Cancelling...' : 'Confirm cancel'}
          </Button>
          <Button
            variant="light"
            compact
            disabled={busy}
            onClick={onClose}
            className={styles.actionBtn}
          >
            Keep booking
          </Button>
        </div>
      </div>
    </div>
  );
}
