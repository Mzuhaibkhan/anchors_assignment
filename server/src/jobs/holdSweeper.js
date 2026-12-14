import { expireStaleHolds } from '../services/bookingService.js';

export function startHoldSweeper({ intervalMs = 60_000 } = {}) {
  const timer = setInterval(() => {
    expireStaleHolds({}, new Date()).catch((err) => {
      console.error('[HoldSweeper] Failed to expire stale holds:', err);
    });
  }, intervalMs);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }

  return {
    stop() {
      clearInterval(timer);
    },
  };
}
