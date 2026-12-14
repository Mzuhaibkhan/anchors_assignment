import { DateTime } from 'luxon';

export function formatINR(paise) {
  if (typeof paise !== 'number' || Number.isNaN(paise)) return '₹0';
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function todayInZone(zone = 'Asia/Kolkata') {
  return DateTime.now().setZone(zone).toISODate();
}

export function maxDateInZone(zone = 'Asia/Kolkata', maxDays = 30) {
  return DateTime.now().setZone(zone).plus({ days: maxDays }).toISODate();
}

export function formatSlotTime(isoUtc, zone = 'Asia/Kolkata') {
  return DateTime.fromISO(isoUtc).setZone(zone).toFormat('HH:mm');
}

export function formatDateTimeLabel(isoUtc, zone = 'Asia/Kolkata') {
  return DateTime.fromISO(isoUtc).setZone(zone).toFormat('dd LLL yyyy, HH:mm');
}

export function formatCountdown(msRemaining) {
  if (msRemaining <= 0) return '00:00';
  const totalSeconds = Math.ceil(msRemaining / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
