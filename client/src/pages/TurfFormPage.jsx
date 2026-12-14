import styles from './Pages.module.css';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import PageHeader from '../components/PageHeader/PageHeader';
import Button from '../components/Button/Button';

const SPORTS = [
  'Football',
  'Cricket',
  'Badminton',
  'Basketball',
  'Tennis',
  'Other',
];

const OPEN_HOURS = Array.from(
  { length: 24 },
  (_, h) => `${String(h).padStart(2, '0')}:00`,
);
const CLOSE_HOURS = [
  ...Array.from({ length: 23 }, (_, h) => `${String(h + 1).padStart(2, '0')}:00`),
  '24:00',
];

export default function TurfFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const { user } = useAuth();

  const [name, setName] = useState('');
  const [sport, setSport] = useState('Football');
  const [address, setAddress] = useState('');
  const [priceRupees, setPriceRupees] = useState('1500');
  const [openTime, setOpenTime] = useState('06:00');
  const [closeTime, setCloseTime] = useState('23:00');

  const [loading, setLoading] = useState(isEdit);
  const [busy, setBusy] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [addressError, setAddressError] = useState('');
  const [ambiguousCandidates, setAmbiguousCandidates] = useState([]);
  const [conflictingDates, setConflictingDates] = useState([]);
  const [savedTurf, setSavedTurf] = useState(null);

  useEffect(() => {
    if (!isEdit) return;
    let active = true;
    setLoading(true);
    apiRequest(`/api/turfs/${id}`)
      .then((res) => {
        if (!active) return;
        const t = res.turf;
        if (user && t.owner.toString() !== user.id) {
          setError('You are not the owner of this turf (403 Forbidden).');
          return;
        }
        setName(t.name);
        setSport(t.sport);
        setAddress(t.address);
        setPriceRupees(String(t.pricePerHourPaise / 100));
        setOpenTime(t.openTime);
        setCloseTime(t.closeTime);
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load turf.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, isEdit, user]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setAddressError('');
    setAmbiguousCandidates([]);
    setConflictingDates([]);
    setSavedTurf(null);

    const parsedRupees = Number(priceRupees);
    if (!Number.isFinite(parsedRupees) || parsedRupees <= 0) {
      setError('Price per hour must be a positive INR amount.');
      return;
    }

    const payload = {
      name: name.trim(),
      sport,
      address: address.trim(),
      pricePerHourPaise: Math.round(parsedRupees * 100),
      openTime,
      closeTime,
    };

    setBusy(true);
    try {
      const res = isEdit
        ? await apiRequest(`/api/turfs/${id}`, {
            method: 'PATCH',
            body: payload,
          })
        : await apiRequest('/api/turfs', {
            method: 'POST',
            body: payload,
          });
      setSavedTurf(res.turf);
    } catch (err) {
      if (err.code === 'ADDRESS_NOT_FOUND') {
        setAddressError(err.message);
      } else if (err.code === 'ADDRESS_AMBIGUOUS') {
        setAddressError(err.message);
        setAmbiguousCandidates(err.details?.candidates || []);
      } else if (err.code === 'TURF_HAS_BOOKINGS') {
        setError(err.message);
        const dates = new Set(err.details?.conflictingDates || []);
        for (const dt of err.details?.confirmed || []) {
          dates.add(String(dt).slice(0, 10));
        }
        for (const h of err.details?.held || []) {
          dates.add(String(h.slotStart).slice(0, 10));
        }
        setConflictingDates(Array.from(dates).sort());
      } else {
        setError(err.message || 'Failed to save turf.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setDeleteBusy(true);
    setError('');
    try {
      await apiRequest(`/api/turfs/${id}`, { method: 'DELETE' });
      navigate('/owner');
    } catch (err) {
      setError(err.message || 'Could not delete turf.');
      setConfirmDelete(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Owner Listing"
        title={isEdit ? 'Edit Turf' : 'List a Turf'}
        description="Addresses are geocoded server-side via Nominatim so coordinates cannot be forged from the browser."
        rightSlot={
          <Button variant="dark" compact to="/owner">
            Owner console
          </Button>
        }
      />

      <section className={styles.pageBody}>
        <div className="container" style={{ maxWidth: '860px' }}>
          <div className={styles.stack}>
            <div className={styles.panel}>
              <p className="mono sm">Rain-Check Policy for Turf Owners</p>
              <p className="sm" style={{ marginTop: '0.35rem' }}>
                Players get a full refund on late cancellations when rain chance
                is 60% or more.
              </p>
            </div>

            {savedTurf ? (
              <div className={styles.alertSuccess}>
                <p className="mono sm">
                  Turf {isEdit ? 'updated' : 'created'} &amp; geocoded
                  successfully
                </p>
                <p>
                  <strong>Resolved Address:</strong> {savedTurf.geocodedAddress}
                </p>
                <p className="mono sm">
                  Coordinates [lng, lat]:{' '}
                  {savedTurf.location.coordinates.join(', ')}
                </p>
                {savedTurf.geocodeCheck ? (
                  <p className="mono sm">
                    Geocode verification:{' '}
                    {savedTurf.geocodeCheck === 'AGREED'
                      ? 'Verified by 2 sources'
                      : savedTurf.geocodeCheck === 'DISAGREED'
                        ? 'Sources differ, please check the pin'
                        : 'Single source'}
                    {savedTurf.geocodeProvider
                      ? ` (${savedTurf.geocodeProvider})`
                      : ''}
                  </p>
                ) : null}
                <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                  <Button
                    variant="secondary"
                    compact
                    to={`/turfs/${savedTurf._id}`}
                  >
                    Open slot grid
                  </Button>
                  <Link to="/owner" className={styles.ghostBtn}>
                    Back to Owner Console
                  </Link>
                </div>
              </div>
            ) : null}

            {error ? (
              <div className={styles.alertError}>
                <p>{error}</p>
                {conflictingDates.length > 0 ? (
                  <p className="mono sm" style={{ marginTop: '0.4rem' }}>
                    Conflicting dates: {conflictingDates.join(', ')}
                  </p>
                ) : null}
              </div>
            ) : null}

            {loading ? (
              <div className={styles.panel}>
                <p className="mono sm">Loading turf details...</p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className={styles.panel}>
                <div className={styles.formGrid}>
                  <div className={styles.field}>
                    <label className="mono sm" htmlFor="turf-name">
                      Turf Name
                    </label>
                    <input
                      id="turf-name"
                      required
                      minLength={2}
                      maxLength={80}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Indiranagar Pitch 01"
                      className={styles.input}
                    />
                  </div>

                  <div className={styles.field}>
                    <label className="mono sm" htmlFor="turf-sport">
                      Sport
                    </label>
                    <select
                      id="turf-sport"
                      value={sport}
                      onChange={(e) => setSport(e.target.value)}
                      className={styles.select}
                    >
                      {SPORTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={`${styles.field} ${styles.fieldFull}`}>
                    <label className="mono sm" htmlFor="turf-address">
                      Full Street / Locality Address (India)
                    </label>
                    <input
                      id="turf-address"
                      required
                      minLength={5}
                      maxLength={200}
                      value={address}
                      onChange={(e) => {
                        setAddress(e.target.value);
                        setAddressError('');
                      }}
                      placeholder="e.g. 100 Feet Road, Indiranagar, Bengaluru"
                      className={styles.input}
                    />
                    {addressError ? (
                      <span className={styles.fieldError}>{addressError}</span>
                    ) : null}
                    {ambiguousCandidates.length > 0 ? (
                      <div className={styles.alertWarn} style={{ marginTop: '0.4rem' }}>
                        <p className="mono sm">Candidate matches from providers:</p>
                        <ul style={{ paddingLeft: '1.1rem', marginTop: '0.25rem' }}>
                          {ambiguousCandidates.map((c) => (
                            <li key={`${c.provider}-${c.displayName}`} className="sm">
                              <strong>{c.provider}:</strong> {c.displayName}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>

                  <div className={styles.field}>
                    <label className="mono sm" htmlFor="turf-price">
                      Price per Hour (INR ₹)
                    </label>
                    <input
                      id="turf-price"
                      type="number"
                      min="1"
                      step="1"
                      required
                      value={priceRupees}
                      onChange={(e) => setPriceRupees(e.target.value)}
                      className={styles.input}
                    />
                  </div>

                  <div
                    className={styles.field}
                    style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}
                  >
                    <div className={styles.field}>
                      <label className="mono sm" htmlFor="turf-open">
                        Open Time
                      </label>
                      <select
                        id="turf-open"
                        value={openTime}
                        onChange={(e) => setOpenTime(e.target.value)}
                        className={styles.select}
                      >
                        {OPEN_HOURS.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className={styles.field}>
                      <label className="mono sm" htmlFor="turf-close">
                        Close Time
                      </label>
                      <select
                        id="turf-close"
                        value={closeTime}
                        onChange={(e) => setCloseTime(e.target.value)}
                        className={styles.select}
                      >
                        {CLOSE_HOURS.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '1rem',
                    marginTop: '1.75rem',
                    paddingTop: '1.25rem',
                    borderTop: '1px dashed var(--border-dash)',
                  }}
                >
                  <Button variant="primary" type="submit" compact disabled={busy}>
                    {busy
                      ? 'Geocoding & saving...'
                      : isEdit
                        ? 'Save changes'
                        : 'Create turf'}
                  </Button>

                  {isEdit ? (
                    confirmDelete ? (
                      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                        <button
                          type="button"
                          disabled={deleteBusy}
                          onClick={handleDelete}
                          className={styles.dangerBtn}
                        >
                          {deleteBusy ? 'Deleting...' : 'Confirm Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(false)}
                          className={styles.ghostBtn}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className={styles.dangerBtn}
                      >
                        Delete Turf
                      </button>
                    )
                  ) : null}
                </div>
              </form>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
