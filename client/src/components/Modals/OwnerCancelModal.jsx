import styles from './Modal.module.css';
import { useState } from 'react';
import { FiX } from 'react-icons/fi';
import { fmtTurfTime, formatINR } from '../../utils/format';
import Button from '../Button/Button';

export default function OwnerCancelModal({
  booking,
  busy,
  error,
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState('');

  if (!booking) return null;

  return (
    <div
      className={styles.backdrop}
      data-lenis-prevent
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-cancel-modal-title"
    >
      <div className={styles.dialog}>
        <div className={styles.header}>
          <div>
            <p className="mono sm">Owner-Initiated Cancellation</p>
            <h5 id="owner-cancel-modal-title" style={{ marginTop: '0.35rem' }}>
              {booking.turf?.name || 'Turf Booking'}
            </h5>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Close owner cancel dialog"
          >
            <FiX />
          </button>
        </div>

        <div className={styles.body}>
          <div className={styles.gridSummary}>
            <div className={styles.summaryCell}>
              <span className="mono sm">Player</span>
              <strong>{booking.user?.name || 'Player'}</strong>
            </div>
            <div className={styles.summaryCell}>
              <span className="mono sm">Slot</span>
              <strong>
                {booking.date} ·{' '}
                {fmtTurfTime(
                  booking.slotStart,
                  booking.turf?.timezone || 'Asia/Kolkata',
                )}
              </strong>
            </div>
            <div className={styles.summaryCell}>
              <span className="mono sm">Refund to Player</span>
              <strong>{formatINR(booking.pricePaise)} (100%)</strong>
            </div>
            <div className={styles.summaryCell}>
              <span className="mono sm">Reason Code</span>
              <strong>OWNER_CANCELLED</strong>
            </div>
          </div>

          <div className={styles.alertWarn}>
            <p className="mono sm">Full Refund Notice</p>
            <p className="sm">
              The player will get a full 100% refund and the slot will reopen
              for booking.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
            <label className="mono sm" htmlFor="owner-cancel-reason">
              Reason for player (optional, max 200 chars)
            </label>
            <input
              id="owner-cancel-reason"
              type="text"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Pitch maintenance or floodlight repair"
              style={{
                padding: '0.75rem 0.9rem',
                border: '1px dashed rgba(0, 0, 0, 0.3)',
                fontSize: '0.95rem',
              }}
            />
          </div>

          {error ? <div className={styles.alertError}>{error}</div> : null}
        </div>

        <div className={styles.actions}>
          <Button
            variant="primary"
            compact
            disabled={busy}
            onClick={() => onConfirm(reason.trim() || undefined)}
            className={styles.actionBtn}
          >
            {busy ? 'Cancelling...' : 'Cancel & refund 100%'}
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
