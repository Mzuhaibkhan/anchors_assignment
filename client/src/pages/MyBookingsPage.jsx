import styles from './Pages.module.css';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { fmtTurfTime, formatCountdown, formatINR } from '../utils/format';
import { useCountdown } from '../hooks/useCountdown';
import PageHeader from '../components/PageHeader/PageHeader';
import CancelModal from '../components/Modals/CancelModal';
import Button from '../components/Button/Button';

const FILTERS = ['ALL', 'CONFIRMED', 'HELD', 'CANCELLED', 'EXPIRED'];

function HoldRowCountdown({ holdExpiresAt, serverOffsetMs, onExpire }) {
  const remainingMs = useCountdown({
    targetIso: holdExpiresAt,
    serverOffsetMs,
    onExpire,
  });
  return <span className="mono sm">Expires in {formatCountdown(remainingMs)}</span>;
}

export default function MyBookingsPage() {
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [items, setItems] = useState([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [busyId, setBusyId] = useState('');

  const [cancelTarget, setCancelTarget] = useState(null);
  const [quote, setQuote] = useState(null);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [quoteChangedNotice, setQuoteChangedNotice] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = statusFilter !== 'ALL' ? `?status=${statusFilter}` : '';
      const data = await apiRequest(`/api/bookings/me${qs}`);
      setItems(data.items || []);
      if (data.serverNow) {
        setServerOffsetMs(new Date(data.serverNow).getTime() - Date.now());
      }
    } catch (err) {
      setError(err.message || 'Could not load bookings.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const handleConfirmHold = async (bookingId) => {
    setBusyId(bookingId);
    setBanner('');
    setError('');
    try {
      await apiRequest(`/api/bookings/${bookingId}/confirm`, {
        method: 'POST',
        body: {},
      });
      setBanner('Hold confirmed into a booked slot.');
      loadBookings();
    } catch (err) {
      setError(err.message || 'Could not confirm hold.');
      loadBookings();
    } finally {
      setBusyId('');
    }
  };

  const handleReleaseHold = async (bookingId) => {
    setBusyId(bookingId);
    setBanner('');
    setError('');
    try {
      await apiRequest(`/api/bookings/${bookingId}/release`, {
        method: 'POST',
        body: {},
      });
      setBanner('Hold released.');
      loadBookings();
    } catch (err) {
      setError(err.message || 'Could not release hold.');
      loadBookings();
    } finally {
      setBusyId('');
    }
  };

  const openCancelModal = async (booking) => {
    setCancelTarget(booking);
    setQuote(null);
    setQuoteChangedNotice('');
    setCancelError('');
    setLoadingQuote(true);
    try {
      const data = await apiRequest(
        `/api/bookings/${booking._id}/cancel-quote`,
      );
      setQuote(data);
    } catch (err) {
      setCancelError(err.message || 'Could not fetch cancellation quote.');
    } finally {
      setLoadingQuote(false);
    }
  };

  const handleConfirmCancel = async (expectedAmountPaise) => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    setCancelError('');
    setQuoteChangedNotice('');
    try {
      const res = await apiRequest(`/api/bookings/${cancelTarget._id}/cancel`, {
        method: 'POST',
        body: { expectedAmountPaise },
      });
      setCancelTarget(null);
      setBanner(res.message || 'Booking cancelled and refund recorded.');
      loadBookings();
    } catch (err) {
      if (err.code === 'QUOTE_CHANGED' && err.details?.quote) {
        setQuote(err.details.quote);
        setQuoteChangedNotice(
          'The live forecast or 24-hour window shifted while you were reviewing. Confirm below to proceed with the updated refund.',
        );
      } else {
        setCancelError(err.message || 'Could not cancel booking.');
      }
    } finally {
      setCancelBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Player Ledger"
        title="My Bookings"
        description="Track active 5-minute holds, confirmed matches, and transparent rain-check refunds."
        rightSlot={
          <Button variant="dark" compact to="/turfs">
            Book a turf
          </Button>
        }
      />

      <section className={styles.pageBody}>
        <div className="container">
          <div className={styles.stack}>
            <div
              className={styles.panel}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                {FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStatusFilter(f)}
                    className={`${styles.ghostBtn}${statusFilter === f ? ` ${styles.ghostBtnActive}` : ''}`}
                  >
                    {f === 'ALL' ? 'Active & Cancelled' : f}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={loadBookings}
                className={styles.ghostBtn}
              >
                Refresh
              </button>
            </div>

            {banner ? (
              <div className={styles.alertSuccess}>
                <p>{banner}</p>
              </div>
            ) : null}

            {error ? <div className={styles.alertError}>{error}</div> : null}

            {loading ? (
              <div className={styles.panel}>
                <p className="mono sm">Loading your bookings...</p>
              </div>
            ) : items.length === 0 ? (
              <div className={styles.panel}>
                <p className="md" style={{ marginBottom: '0.75rem' }}>
                  No bookings found in this view.
                </p>
                <Button variant="primary" compact to="/turfs">
                  Browse turfs
                </Button>
              </div>
            ) : (
              items.map((b) => {
                const badgeClass =
                  b.status === 'CONFIRMED'
                    ? styles.badgeConfirmed
                    : b.status === 'HELD'
                      ? styles.badgeHeld
                      : styles.badgeCancelled;

                return (
                  <article key={b._id} className={styles.bookingCard}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className={`${styles.badge} ${badgeClass}`}>
                          {b.status}
                        </span>
                        {b.turf?.sport ? (
                          <span className="mono sm">{b.turf.sport}</span>
                        ) : null}
                        {b.status === 'HELD' && b.holdExpiresAt ? (
                          <HoldRowCountdown
                            holdExpiresAt={b.holdExpiresAt}
                            serverOffsetMs={serverOffsetMs}
                            onExpire={loadBookings}
                          />
                        ) : null}
                      </div>

                      <h6 style={{ fontSize: '1.35rem' }}>
                        {b.turf?.name || 'Turf Venue'}
                      </h6>
                      <p className="sm" style={{ opacity: 0.78 }}>
                        {b.turf?.address}
                      </p>
                      <p className="mono sm">
                        {b.date} ·{' '}
                        {fmtTurfTime(
                          b.slotStart,
                          b.turf?.timezone || 'Asia/Kolkata',
                        )}{' '}
                        · Price snapshot: {formatINR(b.pricePaise)}
                        {b.rainChanceAtBooking != null
                          ? ` · Rain at booking: ${b.rainChanceAtBooking}%`
                          : ''}
                      </p>

                      {b.status === 'CANCELLED' && b.refund ? (
                        <div
                          className={styles.alertSuccess}
                          style={{ marginTop: '0.4rem' }}
                        >
                          {b.cancelledBy === 'OWNER' ? (
                            <p className="sm" style={{ fontWeight: 500 }}>
                              Cancelled by the owner
                              {b.cancelReason ? `: ${b.cancelReason}` : ''}
                            </p>
                          ) : null}
                          <p className="mono sm">
                            Refund: {formatINR(b.refund.amountPaise)} (
                            {b.refund.percent}% · {b.refund.reason})
                          </p>
                          <p className="sm">
                            {b.refund.rainChanceUsed != null
                              ? `Rain chance used: ${b.refund.rainChanceUsed}% (${b.refund.rainSource}${b.refund.rainProvider ? ` · ${b.refund.rainProvider}` : ''})`
                              : `Rain source: ${b.refund.rainSource}`}
                          </p>
                        </div>
                      ) : null}
                    </div>

                    <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center' }}>
                      {b.turf?._id ? (
                        <Link
                          to={`/turfs/${b.turf._id}`}
                          className={styles.ghostBtn}
                        >
                          View Turf
                        </Link>
                      ) : null}

                      {b.status === 'HELD' ? (
                        <>
                          <Button
                            variant="primary"
                            compact
                            disabled={busyId === b._id}
                            onClick={() => handleConfirmHold(b._id)}
                          >
                            {busyId === b._id ? 'Confirming...' : 'Confirm hold'}
                          </Button>
                          <button
                            type="button"
                            disabled={busyId === b._id}
                            onClick={() => handleReleaseHold(b._id)}
                            className={styles.ghostBtn}
                          >
                            Release
                          </button>
                        </>
                      ) : null}

                      {b.status === 'CONFIRMED' ? (
                        b.canCancel ? (
                          <Button
                            variant="secondary"
                            compact
                            onClick={() => openCancelModal(b)}
                          >
                            Cancel booking
                          </Button>
                        ) : (
                          <span className="mono sm" style={{ opacity: 0.65 }}>
                            Slot started
                          </span>
                        )
                      ) : null}
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </section>

      {cancelTarget ? (
        <CancelModal
          booking={cancelTarget}
          quote={quote}
          loadingQuote={loadingQuote}
          quoteChangedNotice={quoteChangedNotice}
          busy={cancelBusy}
          error={cancelError}
          onConfirmCancel={handleConfirmCancel}
          onClose={() => setCancelTarget(null)}
        />
      ) : null}
    </>
  );
}
