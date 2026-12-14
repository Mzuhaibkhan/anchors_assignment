const STORAGE_KEY = 'turfup_preloader_seen';

export const PRELOADER_EASE = '.87,0,.13,1';

// Snappy choreography (~1.35s total) preserving Tessera's exact hop & reveal feel.
export const PRELOADER_BAND_DELAY = 0.08;
export const PRELOADER_BAND_DURATION = 0.38;

export const PRELOADER_COUNT_DELAY = 0.45;
export const PRELOADER_COUNT_DURATION = 0.55;

export const PRELOADER_OPEN_DELAY = 1.0;
export const PRELOADER_OPEN_DURATION = 0.55;
export const PRELOADER_HERO_SCALE_DURATION = 0.8;
export const PRELOADER_PROGRESS_FADE = 0.2;
export const PRELOADER_OVERLAY_HOLD = 0.55;

export const PRELOADER_COPY_BASE_DELAY = 1.25;
export const HOME_COPY_BASE_DELAY = 0.15;

export function shouldShowPreloader() {
  try {
    return sessionStorage.getItem(STORAGE_KEY) !== '1';
  } catch {
    return false;
  }
}

export function markPreloaderSeen() {
  try {
    sessionStorage.setItem(STORAGE_KEY, '1');
  } catch {
    // Ignore storage failures in restricted contexts.
  }
}
