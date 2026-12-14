import styles from './TurfDirectory.module.css';
import { useCallback, useEffect, useState } from 'react';
import { FiMapPin, FiSearch, FiX } from 'react-icons/fi';
import { apiRequest } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useGeolocation } from '../../hooks/useGeolocation';
import TurfCard from '../TurfCard/TurfCard';

const SPORTS = [
  'All',
  'Football',
  'Cricket',
  'Badminton',
  'Basketball',
  'Tennis',
  'Other',
];

export default function TurfDirectory({ title = 'Available Turfs' }) {
  const { user } = useAuth();
  const geo = useGeolocation();

  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [sport, setSport] = useState('All');
  const [page, setPage] = useState(1);

  const [nearCoords, setNearCoords] = useState(null); // { lat, lng, label }
  const [radiusKm, setRadiusKm] = useState(25);
  const [showManualArea, setShowManualArea] = useState(false);
  const [areaQuery, setAreaQuery] = useState('');
  const [geocodingBusy, setGeocodingBusy] = useState(false);
  const [geoError, setGeoError] = useState('');

  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const limit = 12;

  useEffect(() => {
    if (geo.status === 'granted' && geo.coords) {
      setNearCoords({
        lat: geo.coords.lat,
        lng: geo.coords.lng,
        label: 'Your current location',
      });
      setPage(1);
    } else if (geo.status === 'denied' || geo.status === 'error') {
      setShowManualArea(true);
      setGeoError(geo.errorMessage);
    }
  }, [geo.status, geo.coords, geo.errorMessage]);

  const fetchTurfs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });
      if (sport !== 'All') params.set('sport', sport);
      if (appliedQ.trim()) params.set('q', appliedQ.trim());
      if (nearCoords) {
        params.set('lat', String(nearCoords.lat));
        params.set('lng', String(nearCoords.lng));
        params.set('radiusKm', String(radiusKm));
      }

      const data = await apiRequest(`/api/turfs?${params.toString()}`, {
        token: null,
        retryNetwork: true,
      });
      setItems(data.items || []);
      setTotal(data.total || 0);
    } catch (err) {
      setError(err.message || 'Could not load turfs.');
    } finally {
      setLoading(false);
    }
  }, [page, sport, appliedQ, nearCoords, radiusKm]);

  useEffect(() => {
    fetchTurfs();
  }, [fetchTurfs]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setAppliedQ(q);
  };

  const handleManualGeocode = async (e) => {
    e.preventDefault();
    if (!areaQuery.trim()) return;
    setGeocodingBusy(true);
    setGeoError('');
    try {
      const data = await apiRequest(
        `/api/geocode?q=${encodeURIComponent(areaQuery.trim())}`,
        { token: null },
      );
      setNearCoords({
        lat: data.lat,
        lng: data.lng,
        label: data.displayName,
      });
      setPage(1);
    } catch (err) {
      setGeoError(err.message || 'Could not resolve that area.');
    } finally {
      setGeocodingBusy(false);
    }
  };

  const clearLocation = () => {
    setNearCoords(null);
    setGeoError('');
    geo.reset();
    setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <section className={styles.section} id="discover-turfs">
      <div className="container">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            flexWrap: 'wrap',
            gap: '1rem',
            marginBottom: '1.5rem',
          }}
        >
          <h4>{title}</h4>
          <p className="mono sm">
            {total} {total === 1 ? 'venue' : 'venues'} indexed
          </p>
        </div>

        <div className={styles.controlsBox}>
          <form onSubmit={handleSearchSubmit} className={styles.searchRow}>
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search turf name or locality (e.g. Indiranagar)..."
              className={styles.input}
              aria-label="Search turfs"
            />
            <button type="submit" className={styles.ghostBtn}>
              <FiSearch /> Search
            </button>
            <button
              type="button"
              onClick={() => geo.requestLocation()}
              disabled={geo.status === 'loading'}
              className={styles.nearBtn}
            >
              <FiMapPin />
              {geo.status === 'loading' ? 'Locating...' : 'Near me'}
            </button>
            <button
              type="button"
              onClick={() => setShowManualArea((v) => !v)}
              className={styles.ghostBtn}
            >
              Enter area
            </button>
          </form>

          <div className={styles.sportGrid} role="tablist" aria-label="Filter by sport">
            {SPORTS.map((item) => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={sport === item}
                onClick={() => {
                  setSport(item);
                  setPage(1);
                }}
                className={`${styles.sportBtn}${sport === item ? ` ${styles.sportBtnActive}` : ''}`}
              >
                {item}
              </button>
            ))}
          </div>

          {showManualArea || nearCoords ? (
            <div className={styles.areaRow}>
              <form
                onSubmit={handleManualGeocode}
                style={{ display: 'flex', flex: 1, gap: '0.6rem', flexWrap: 'wrap' }}
              >
                <input
                  type="text"
                  value={areaQuery}
                  onChange={(e) => setAreaQuery(e.target.value)}
                  placeholder="Enter your area or city (e.g. Koramangala, Bengaluru)"
                  className={styles.input}
                  aria-label="Enter area for near-me search"
                />
                <button
                  type="submit"
                  disabled={geocodingBusy}
                  className={styles.ghostBtn}
                >
                  {geocodingBusy ? 'Looking up...' : 'Use area'}
                </button>
              </form>

              <label className="mono sm" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                Radius
                <select
                  value={radiusKm}
                  onChange={(e) => {
                    setRadiusKm(Number(e.target.value));
                    setPage(1);
                  }}
                  className={styles.select}
                >
                  {[5, 10, 25, 50, 100].map((km) => (
                    <option key={km} value={km}>
                      {km} km
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}

          {nearCoords ? (
            <div className={styles.geoNotice}>
              <p className="mono sm">
                Sorted nearest first · Within {radiusKm} km of {nearCoords.label}
              </p>
              <button
                type="button"
                onClick={clearLocation}
                className={styles.ghostBtn}
              >
                <FiX /> Clear location
              </button>
            </div>
          ) : null}

          {geoError ? (
            <p className="sm" style={{ color: 'var(--warn)' }}>
              {geoError}
            </p>
          ) : null}
        </div>

        {error ? <div className={styles.errorBox}>{error}</div> : null}

        {loading ? (
          <div className={styles.stateBox}>
            <p className="mono sm">Loading turf venues...</p>
          </div>
        ) : items.length === 0 ? (
          <div className={styles.stateBox}>
            <p className="md" style={{ marginBottom: '0.5rem' }}>
              No turfs matched your current filters.
            </p>
            <p className="sm" style={{ opacity: 0.72 }}>
              Try clearing the search term, expanding the radius, or switching sport.
            </p>
          </div>
        ) : (
          <div className={styles.grid}>
            {items.map((turf) => (
              <TurfCard
                key={turf._id || turf.id}
                turf={turf}
                currentUserId={user?.id}
              />
            ))}
          </div>
        )}

        {totalPages > 1 ? (
          <div className={styles.pagination}>
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className={styles.ghostBtn}
            >
              Previous
            </button>
            <span className="mono sm">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className={styles.ghostBtn}
            >
              Next
            </button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
