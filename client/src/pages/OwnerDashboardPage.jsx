import styles from './Pages.module.css';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { fmtTurfTime, formatINR } from '../utils/format';
import PageHeader from '../components/PageHeader/PageHeader';
import Button from '../components/Button/Button';
import OwnerCancelModal from '../components/Modals/OwnerCancelModal';

export default function OwnerDashboardPage() {
  const [summary, setSummary] = useState(null);
  const [turfs, setTurfs] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [selectedTurf, setSelectedTurf] = useState('');
  const [selectedStatus, setSelectedStatus] = useState('');
  const [excludeSelf, setExcludeSelf] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelError, setCancelError] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const bookingParams = new URLSearchParams();
      if (selectedTurf) bookingParams.set('turfId', selectedTurf);
      if (selectedStatus) bookingParams.set('status', selectedStatus);
      const qs = bookingParams.toString() ? `?${bookingParams.toString()}` : '';
      const sumQs = excludeSelf ? '?excludeSelf=true' : '';

      const [sumData, turfsData, bookingsData] = await Promise.all([
        apiRequest(`/api/owner/summary${sumQs}`),
        apiRequest('/api/owner/turfs'),
        apiRequest(`/api/owner/bookings${qs}`),
      ]);
      setSummary(sumData);
      setTurfs(turfsData.items || []);
      setBookings(bookingsData.items || []);
    } catch (err) {
      setError(err.message || 'Could not load owner console.');
    } finally {
      setLoading(false);
    }
  }, [selectedTurf, selectedStatus, excludeSelf]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleOwnerCancel = async (reason) => {
    if (!cancelTarget) return;
    setCancelBusy(true);
    setCancelError('');
    setBanner('');
    try {
      const body = reason ? { reason } : {};
      const res = await apiRequest(
        `/api/owner/bookings/${cancelTarget._id}/cancel`,
        {
          method: 'POST',
          body,
        },
      );
      setCancelTarget(null);
      setBanner(res.message || 'Booking cancelled with 100% refund.');
      loadAll();
    } catch (err) {
      setCancelError(err.message || 'Could not cancel booking.');
    } finally {
      setCancelBusy(false);
    }
  };

  const totals = summary?.totals || {
    confirmedCount: 0,
    cancelledCount: 0,
    grossPaise: 0,
    refundedPaise: 0,
    netPaise: 0,
    selfBookings: { count: 0, netPaise: 0 },
  };

  return (
    <>
      <PageHeader
        eyebrow="Owner Analytics"
        title="Owner Console"
        description="Real-time venue earnings aggregated over confirmed and cancelled bookings (holds and expired rows never count)."
        rightSlot={
          <Button variant="dark" compact to="/turfs/new">
            List a turf
          </Button>
        }
      />

      <section className={styles.pageBody}>
        <div className="container">
          <div className={styles.stack}>
            {banner ? (
              <div className={styles.alertSuccess}>
                <p>{banner}</p>
              </div>
            ) : null}

            {error ? <div className={styles.alertError}>{error}</div> : null}

            <div className={styles.kpiGrid}>
              <div className={`${styles.kpiCard} ${styles.kpiAccent}`}>
                <span className="mono sm">Total Net Revenue</span>
                <span className={styles.kpiValue}>
                  {formatINR(totals.netPaise)}
                </span>
                <span
                  className="sm"
                  title="Net = gross minus refunds. Cancelling changes past totals."
                >
                  Net = gross minus refunds. Cancelling changes past totals.
                </span>
              </div>

              <div className={`${styles.kpiCard} ${styles.kpiDark}`}>
                <span className="mono sm">Gross Confirmed</span>
                <span className={styles.kpiValue}>
                  {formatINR(totals.grossPaise)}
                </span>
                <span className="sm">
                  {totals.confirmedCount + totals.cancelledCount} settled
                  bookings
                </span>
              </div>

              <div className={styles.kpiCard}>
                <span className="mono sm">Refunded to Players</span>
                <span className={styles.kpiValue}>
                  {formatINR(totals.refundedPaise)}
                </span>
                <span className="sm">
                  {totals.cancelledCount} cancelled bookings
                </span>
              </div>

              <div className={styles.kpiCard}>
                <span className="mono sm">Active Turfs</span>
                <span className={styles.kpiValue}>{turfs.length}</span>
                <span className="sm">
                  {totals.confirmedCount} active confirmed slots
                </span>
              </div>
            </div>

            <div
              className={styles.panel}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.75rem',
                paddingBlock: '1rem',
              }}
            >
              <p className="sm">
                {excludeSelf
                  ? 'Self-bookings excluded from summary totals.'
                  : `Includes ${totals.selfBookings?.count || 0} self-booking(s) (net ${formatINR(totals.selfBookings?.netPaise || 0)}).`}
              </p>
              <label
                className="mono sm"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={excludeSelf}
                  onChange={(e) => setExcludeSelf(e.target.checked)}
                />
                Exclude my own bookings
              </label>
            </div>

            <div className={styles.panel}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  marginBottom: '1rem',
                }}
              >
                <h6 style={{ fontSize: '1.35rem' }}>My Turfs</h6>
                <Button variant="primary" compact to="/turfs/new">
                  Add turf
                </Button>
              </div>

              {loading && turfs.length === 0 ? (
                <p className="mono sm">Loading your venues...</p>
              ) : turfs.length === 0 ? (
                <p className="sm">
                  You have not listed any turfs yet. Create your first venue to
                  start accepting bookings.
                </p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Sport</th>
                        <th>Hours</th>
                        <th>Rate / hr</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {turfs.map((t) => (
                        <tr key={t._id}>
                          <td>
                            <strong>{t.name}</strong>
                            <div className="sm" style={{ opacity: 0.72 }}>
                              {t.address}
                            </div>
                          </td>
                          <td className="mono sm">{t.sport}</td>
                          <td className="mono sm">
                            {t.openTime}–{t.closeTime}
                          </td>
                          <td>{formatINR(t.pricePerHourPaise)}</td>
                          <td>
                            <div style={{ display: 'flex', gap: '0.5rem' }}>
                              <Link
                                to={`/turfs/${t._id}`}
                                className={styles.ghostBtn}
                              >
                                Slots
                              </Link>
                              <Link
                                to={`/turfs/${t._id}/edit`}
                                className={styles.ghostBtn}
                              >
                                Edit
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {summary?.turfs?.length > 0 ? (
              <div className={styles.panel}>
                <h6 style={{ fontSize: '1.35rem', marginBottom: '1rem' }}>
                  Per-Turf Revenue Breakdown
                </h6>
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Turf</th>
                        <th>Confirmed</th>
                        <th>Cancelled</th>
                        <th>Gross</th>
                        <th>Refunded</th>
                        <th>Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.turfs.map((row) => (
                        <tr key={row.turfId}>
                          <td>
                            <strong>{row.turfName}</strong>
                            {row.selfBookings?.count > 0 ? (
                              <div className="sm" style={{ opacity: 0.7 }}>
                                {row.selfBookings.count} self-booking(s)
                              </div>
                            ) : null}
                          </td>
                          <td>{row.confirmedCount}</td>
                          <td>{row.cancelledCount}</td>
                          <td>{formatINR(row.grossPaise)}</td>
                          <td>{formatINR(row.refundedPaise)}</td>
                          <td>
                            <strong>{formatINR(row.netPaise)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div className={styles.panel}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '1rem',
                  marginBottom: '1rem',
                }}
              >
                <h6 style={{ fontSize: '1.35rem' }}>Recent Venue Bookings</h6>
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <select
                    value={selectedTurf}
                    onChange={(e) => setSelectedTurf(e.target.value)}
                    className={styles.select}
                    style={{ width: 'auto' }}
                    aria-label="Filter by turf"
                  >
                    <option value="">All my turfs</option>
                    {turfs.map((t) => (
                      <option key={t._id} value={t._id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={selectedStatus}
                    onChange={(e) => setSelectedStatus(e.target.value)}
                    className={styles.select}
                    style={{ width: 'auto' }}
                    aria-label="Filter by status"
                  >
                    <option value="">All statuses</option>
                    <option value="CONFIRMED">CONFIRMED</option>
                    <option value="CANCELLED">CANCELLED</option>
                    <option value="HELD">HELD</option>
                    <option value="EXPIRED">EXPIRED</option>
                  </select>
                </div>
              </div>

              {bookings.length === 0 ? (
                <p className="sm">No bookings match this filter yet.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th>Player</th>
                        <th>Turf</th>
                        <th>Date &amp; Slot</th>
                        <th>Status</th>
                        <th>Price</th>
                        <th>Net Earned</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => {
                        const net =
                          b.status === 'CONFIRMED'
                            ? b.pricePaise
                            : b.status === 'CANCELLED'
                              ? b.pricePaise - (b.refund?.amountPaise || 0)
                              : 0;
                        const canOwnerCancel =
                          b.status === 'CONFIRMED' &&
                          new Date(b.slotStart).getTime() > Date.now();
                        return (
                          <tr key={b._id}>
                            <td>
                              <strong>{b.user?.name || 'Player'}</strong>
                              {b.isSelfBooking ? (
                                <span
                                  className="mono sm"
                                  style={{
                                    marginLeft: '0.4rem',
                                    padding: '0.1rem 0.35rem',
                                    background: 'var(--base-300)',
                                    color: 'var(--ink-on-accent)',
                                  }}
                                >
                                  Self
                                </span>
                              ) : null}
                              <div className="sm" style={{ opacity: 0.7 }}>
                                {b.user?.email}
                              </div>
                            </td>
                            <td>{b.turf?.name}</td>
                            <td className="mono sm">
                              {b.date} ·{' '}
                              {fmtTurfTime(
                                b.slotStart,
                                b.turf?.timezone || 'Asia/Kolkata',
                              )}
                            </td>
                            <td className="mono sm">{b.status}</td>
                            <td>{formatINR(b.pricePaise)}</td>
                            <td>
                              <strong>{formatINR(net)}</strong>
                              {b.refund ? (
                                <div className="sm" style={{ opacity: 0.72 }}>
                                  -{formatINR(b.refund.amountPaise)} (
                                  {b.refund.reason})
                                </div>
                              ) : null}
                            </td>
                            <td>
                              {canOwnerCancel ? (
                                <button
                                  type="button"
                                  className={styles.ghostBtn}
                                  onClick={() => {
                                    setCancelError('');
                                    setCancelTarget(b);
                                  }}
                                >
                                  Cancel booking
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {cancelTarget ? (
        <OwnerCancelModal
          booking={cancelTarget}
          busy={cancelBusy}
          error={cancelError}
          onConfirm={handleOwnerCancel}
          onClose={() => setCancelTarget(null)}
        />
      ) : null}
    </>
  );
}
