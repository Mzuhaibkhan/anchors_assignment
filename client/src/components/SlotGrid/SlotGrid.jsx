import styles from './SlotGrid.module.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fmtTurfTime, formatCountdown, formatINR } from '../../utils/format';
import { useCountdown } from '../../hooks/useCountdown';
import RainBadge from '../RainBadge/RainBadge';

function HoldTimerLabel({ holdExpiresAt, serverOffsetMs, onExpire }) {
  const remainingMs = useCountdown({
    targetIso: holdExpiresAt,
    serverOffsetMs,
    onExpire,
  });
  return <span>Hold · {formatCountdown(remainingMs)}</span>;
}

export default function SlotGrid({
  slots,
  timezone = 'Asia/Kolkata',
  weatherByStartIso,
  weatherProvider,
  weatherLoading,
  serverOffsetMs,
  pendingStartTime,
  onSelectSlot,
  onHoldExpire,
}) {
  const gridRef = useRef(null);
  const [highlightStyle, setHighlightStyle] = useState({ opacity: 0 });

  const moveHighlightTo = useCallback((el) => {
    const grid = gridRef.current;
    if (!grid || !el) return;
    const gridRect = grid.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    setHighlightStyle({
      opacity: 1,
      width: `${elRect.width}px`,
      height: `${elRect.height}px`,
      transform: `translate(${elRect.left - gridRect.left}px, ${elRect.top - gridRect.top}px)`,
    });
  }, []);

  useEffect(() => {
    setHighlightStyle({ opacity: 0 });
  }, [slots]);

  if (!slots?.length) {
    return (
      <div
        style={{
          padding: '2rem',
          background: 'var(--base-100)',
          border: '1px dashed var(--border-dash)',
        }}
      >
        <p className="mono sm">No slots available for this schedule.</p>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <div
        ref={gridRef}
        className={styles.grid}
        onMouseLeave={() => setHighlightStyle((prev) => ({ ...prev, opacity: 0 }))}
      >
        <div
          className={styles.highlight}
          style={highlightStyle}
          aria-hidden="true"
        />
        {slots.map((slot) => {
          const isFree = slot.status === 'FREE';
          const isHeldByYou = slot.status === 'HELD_BY_YOU';
          const isClickable = isFree || isHeldByYou;
          const isPending = pendingStartTime === slot.startTime;
          const weatherSlot = weatherByStartIso?.get(slot.start);

          const statusClass =
            slot.status === 'HELD_BY_YOU'
              ? styles.heldByYou
              : slot.status === 'BOOKED'
                ? styles.booked
                : slot.status === 'HELD'
                  ? styles.heldOther
                  : slot.status === 'PAST'
                    ? styles.past
                    : styles.interactive;

          const statusLabel =
            slot.status === 'FREE'
              ? isPending
                ? 'Locking...'
                : 'Free'
              : slot.status === 'HELD_BY_YOU'
                ? 'Your Hold'
                : slot.status === 'HELD'
                  ? 'Held'
                  : slot.status === 'BOOKED'
                    ? 'Booked'
                    : 'Past';

          return (
            <button
              key={slot.start}
              type="button"
              disabled={!isClickable || Boolean(pendingStartTime)}
              className={`${styles.cell} ${statusClass}`}
              onMouseEnter={(e) => {
                if (isClickable) moveHighlightTo(e.currentTarget);
              }}
              onFocus={(e) => {
                if (isClickable) moveHighlightTo(e.currentTarget);
              }}
              onClick={() => onSelectSlot(slot, weatherSlot)}
            >
              <div className={styles.topRow}>
                <span className={styles.timeLabel} style={{ fontSize: '1.18rem' }}>
                  {fmtTurfTime(slot.start, timezone)}
                </span>
                <span className={styles.statusTag}>
                  {isHeldByYou && slot.holdExpiresAt ? (
                    <HoldTimerLabel
                      holdExpiresAt={slot.holdExpiresAt}
                      serverOffsetMs={serverOffsetMs}
                      onExpire={onHoldExpire}
                    />
                  ) : (
                    statusLabel
                  )}
                </span>
              </div>

              <div className={styles.bottomRow}>
                <RainBadge
                  weatherSlot={weatherSlot}
                  weatherProvider={weatherProvider}
                  loading={weatherLoading}
                  slotStatus={slot.status}
                />
                <div className={styles.priceAction}>
                  <span className="mono sm">{formatINR(slot.pricePaise)}</span>
                  <span className="mono sm">
                    {isFree
                      ? isPending
                        ? 'Holding...'
                        : 'Hold 5m →'
                      : isHeldByYou
                        ? 'Resume →'
                        : ''}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
