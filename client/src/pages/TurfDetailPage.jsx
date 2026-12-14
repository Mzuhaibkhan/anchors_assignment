import styles from './Pages.module.css';
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useWeather } from '../hooks/useWeather';
import {
  formatINR,
  maxDateInZone,
  todayInZone,
} from '../utils/format';
import PageHeader from '../components/PageHeader/PageHeader';
import SlotGrid from '../components/SlotGrid/SlotGrid';
import BookingHoldModal from '../components/Modals/BookingHoldModal';
import Button from '../components/Button/Button';

export default function TurfDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  const [turf, setTurf] = useState(null);
  const [date, setDate] = useState(() => todayInZone('Asia/Kolkata'));
  const [slots, setSlots] = useState([]);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [pageError, setPageError] = useState('');
  const [actionBanner, setActionBanner] = useState('');

  const [pendingStartTime, setPendingStartTime] = useState('');
  const [activeHold, setActiveHold] = useState(null); // { booking, holdExpiresAt, rainChanceAtBooking, startTime }
  const [holdWeatherSlot, setHoldWeatherSlot] = useState(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');

  const weather = useWeather(id, date);

  const loadSlots = useCallback(async ({ silent = false } = {}) => {
    if (!id || !date) return;
    if (!silent) setLoadingSlots(true);
    setPageError('');
    try {
      const data = await apiRequest(
        `/api/turfs/${id}/slots?date=${encodeURIComponent(date)}`,
        { retryNetwork: !silent },
      );
      setTurf((prev) => {
        if (!prev && data.turf?.timezone) {
          const tzToday = todayInZone(data.turf.timezone);
          if (tzToday !== date && !prev) {
            // Keep selected date valid inside turf timezone if user didn't alter it yet.
          }
        }
        return data.turf;
      });
      setSlots(data.slots || []);
      if (data.serverNow) {
        setServerOffsetMs(new Date(data.serverNow).getTime() - Date.now());
      }
    } catch (err) {
      setPageError(err.message || 'Could not load slots.');
    } finally {
      if (!silent) setLoadingSlots(false);
    }
  }, [id, date]);

  // Also load full turf doc so we know owner id for Edit link.
  const [turfOwnerId, setTurfOwnerId] = useState(null);
  useEffect(() => {
    apiRequest(`/api/turfs/${id}`, { token: null })
      .then((res) => {
        setTurfOwnerId(res.turf?.owner?.toString() || null);
      })
      .catch(() => {});
  }, [id]);

  useEffect(() => {
    loadSlots();
  }, [loadSlots]);

  // Poll slots gently every 30s so stale screens self-heal.
  useEffect(() => {
    const interval = setInterval(() => {
      loadSlots({ silent: true });
    }, 30_000);
    return () => clearInterval(interval);
  }, [loadSlots]);

  const handleSelectSlot = async (slot, weatherSlot) => {
    setActionBanner('');
    setModalError('');

    if (!user) {
      navigate('/login', { state: { from: location } });
      return;
    }

    if (slot.status === 'HELD_BY_YOU' && slot.bookingId) {
      setHoldWeatherSlot(weatherSlot || null);
      setActiveHold({
        booking: {
          _id: slot.bookingId,
          date,
          slotStart: slot.start,
          pricePaise: slot.pricePaise,
        },
        holdExpiresAt: slot.holdExpiresAt,
        rainChanceAtBooking: weatherSlot?.rainChance ?? null,
        startTime: slot.startTime,
        slotStart: slot.start,
      });
      return;
    }

    if (slot.status !== 'FREE') return;

    setPendingStartTime(slot.startTime);
    try {
      const res = await apiRequest('/api/bookings/hold', {
        method: 'POST',
        body: {
          turfId: id,
          date,
          startTime: slot.startTime,
          slotStart: slot.start,
        },
      });
      if (res.serverNow) {
        setServerOffsetMs(new Date(res.serverNow).getTime() - Date.now());
      }
      setHoldWeatherSlot(weatherSlot || null);
      setActiveHold({
        booking: res.booking,
        holdExpiresAt: res.holdExpiresAt,
        rainChanceAtBooking: res.rainChanceAtBooking,
        startTime: slot.startTime,
        slotStart: slot.start,
      });
      loadSlots({ silent: true });
    } catch (err) {
      if (err.code === 'SLOT_TAKEN') {
        setActionBanner('Someone just booked or held this slot. Grid refreshed.');
        loadSlots({ silent: true });
      } else if (err.code === 'TOO_MANY_HOLDS') {
        setActionBanner(err.message);
      } else {
        setActionBanner(err.message || 'Could not hold slot.');
      }
    } finally {
      setPendingStartTime('');
    }
  };

  const handleConfirmHold = async () => {
    if (!activeHold?.booking?._id) return;
    setModalBusy(true);
    setModalError('');
    try {
      await apiRequest(`/api/bookings/${activeHold.booking._id}/confirm`, {
        method: 'POST',
        body: {},
      });
      setActiveHold(null);
      setActionBanner(
        `Confirmed ${activeHold.startTime} on ${date}. View it anytime in My Bookings.`,
      );
      loadSlots({ silent: true });
    } catch (err) {
      if (err.code === 'HOLD_EXPIRED') {
        setActiveHold(null);
        setActionBanner('Your hold expired before confirmation. Grid refreshed.');
        loadSlots({ silent: true });
      } else {
        setModalError(err.message || 'Could not confirm booking.');
      }
    } finally {
      setModalBusy(false);
    }
  };

  const handleReleaseHold = async () => {
    if (!activeHold?.booking?._id) return;
    setModalBusy(true);
    setModalError('');
    try {
      await apiRequest(`/api/bookings/${activeHold.booking._id}/release`, {
        method: 'POST',
        body: {},
      });
      setActiveHold(null);
      setActionBanner('Hold released. Slot is free again.');
      loadSlots({ silent: true });
    } catch (err) {
      if (err.code === 'HOLD_EXPIRED') {
        setActiveHold(null);
        loadSlots({ silent: true });
      } else {
        setModalError(err.message || 'Could not release hold.');
      }
    } finally {
      setModalBusy(false);
    }
  };

  const handleHoldExpired = useCallback(() => {
    setActiveHold(null);
    setActionBanner('Your hold expired. Slot grid refreshed.');
    loadSlots({ silent: true });
  }, [loadSlots]);

  const zone = turf?.timezone || 'Asia/Kolkata';
  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoneDiffers = Boolean(turf && browserZone && browserZone !== zone);
  const minDate = todayInZone(zone);
  const maxDate = maxDateInZone(zone, 30);
  const isOwner = Boolean(user && turfOwnerId && user.id === turfOwnerId);

  return (
    <>
      <PageHeader
        eyebrow={turf ? `${turf.sport} · ${turf.openTime}–${turf.closeTime}` : 'Venue Schedule'}
        title={turf?.name || 'Loading turf...'}
        description={
          turf
            ? `${turf.geocodedAddress || turf.address} · ${formatINR(turf.pricePerHourPaise)}/hr`
            : 'Fetching venue details and live hourly slot availability.'
        }
        rightSlot={
          isOwner ? (
            <Button variant="dark" compact to={`/turfs/${id}/edit`}>
              Edit turf
            </Button>
          ) : null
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
                gap: '1rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                <label className="mono sm" htmlFor="slot-date">
                  Select Date ({zone})
                </label>
                <input
                  id="slot-date"
                  type="date"
                  value={date}
                  min={minDate}
                  max={maxDate}
                  onChange={(e) => {
                    if (e.target.value) setDate(e.target.value);
                  }}
                  className={styles.input}
                  style={{ width: 'auto' }}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="mono sm">
                  Weather: {weather.loading ? 'Syncing...' : weather.weatherStatus}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    loadSlots();
                    weather.reload();
                  }}
                  className={styles.ghostBtn}
                >
                  Refresh
                </button>
                <Link to="/my-bookings" className={styles.ghostBtn}>
                  My Bookings
                </Link>
              </div>
            </div>

            {zoneDiffers ? (
              <div className={styles.alertWarn}>
                <p className="mono sm">
                  Times are in the turf&apos;s time zone ({zone}).
                </p>
              </div>
            ) : null}

            {actionBanner ? (
              <div className={styles.alertSuccess}>
                <p>{actionBanner}</p>
              </div>
            ) : null}

            {pageError ? <div className={styles.alertError}>{pageError}</div> : null}

            {loadingSlots && slots.length === 0 ? (
              <div className={styles.panel}>
                <p className="mono sm">Generating hourly schedule...</p>
              </div>
            ) : (
              <SlotGrid
                slots={slots}
                timezone={zone}
                weatherByStartIso={weather.byStartIso}
                weatherProvider={weather.provider}
                weatherLoading={weather.loading}
                serverOffsetMs={serverOffsetMs}
                pendingStartTime={pendingStartTime}
                onSelectSlot={handleSelectSlot}
                onHoldExpire={() => loadSlots({ silent: true })}
              />
            )}

            <p className="mono sm" style={{ opacity: 0.65 }}>
              Weather data by{' '}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'underline' }}
              >
                Open-Meteo.com
              </a>
              {weather.provider && weather.provider !== 'open-meteo'
                ? ` · Active fallback: ${weather.provider}`
                : ''}
            </p>
          </div>
        </div>
      </section>

      {activeHold && turf ? (
        <BookingHoldModal
          holdData={activeHold}
          turf={turf}
          weatherSlot={holdWeatherSlot}
          serverOffsetMs={serverOffsetMs}
          busy={modalBusy}
          error={modalError}
          onConfirm={handleConfirmHold}
          onRelease={handleReleaseHold}
          onMinimize={() => setActiveHold(null)}
          onExpired={handleHoldExpired}
        />
      ) : null}
    </>
  );
}
