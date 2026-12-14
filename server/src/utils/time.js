import { DateTime } from 'luxon';

export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const OPEN_TIME_REGEX = /^([01]\d|2[0-3]):00$/;
export const CLOSE_TIME_REGEX = /^(([01]\d|2[0-3]):00|24:00)$/;
export const SLOT_TIME_REGEX = /^([01]\d|2[0-3]):00$/;

export function parseHour(timeStr) {
  if (timeStr === '24:00') return 24;
  if (!OPEN_TIME_REGEX.test(timeStr)) return NaN;
  return Number.parseInt(timeStr.slice(0, 2), 10);
}

export function formatHour(hour) {
  return `${String(hour).padStart(2, '0')}:00`;
}

export function isValidDateString(dateStr) {
  if (!DATE_REGEX.test(dateStr)) return false;
  const dt = DateTime.fromFormat(dateStr, 'yyyy-MM-dd', { zone: 'UTC' });
  return dt.isValid && dt.toISODate() === dateStr;
}

export function todayInZone(zone, now = new Date()) {
  return DateTime.fromJSDate(now, { zone }).toISODate();
}

export function daysAheadInZone({ date, zone, now = new Date() }) {
  const todayStr = todayInZone(zone, now);
  const todayStart = DateTime.fromISO(todayStr, { zone });
  const targetStart = DateTime.fromISO(date, { zone });
  return Math.round(targetStart.diff(todayStart, 'days').days);
}

export function slotInstant({ date, hour, zone }) {
  const startDt = DateTime.fromISO(`${date}T${formatHour(hour)}`, { zone });
  if (!startDt.isValid) {
    throw new Error(`Invalid slot instant: ${date} ${hour} (${zone})`);
  }
  return startDt;
}

export function formatLocalDateTimeKey(dateUtc, zone) {
  return DateTime.fromJSDate(dateUtc, { zone }).toFormat("yyyy-MM-dd'T'HH:00");
}
