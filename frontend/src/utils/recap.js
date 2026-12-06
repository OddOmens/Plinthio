import api from '../api/client';
import { t, n, d } from '../i18n';

// Recap / stats helpers shared by the Recap story, Settings → Stats and Admin → Stats.

// The viewer's offset in minutes east of UTC; the server buckets days and hours with it.
export const tzOffset = () => -new Date().getTimezoneOffset();

export function periodParams({ period = 'year', year, month } = {}) {
  const params = { period, tz: tzOffset() };
  if (period !== 'all' && year) params.year = year;
  if (period === 'month' && month) params.month = month;
  return params;
}

export async function fetchRecap(period) {
  const res = await api.get('/stats/recap', { params: periodParams(period) });
  return res.data;
}

export async function fetchAdminRecap(period, userId) {
  const params = periodParams(period);
  if (userId) params.userId = userId;
  const res = await api.get('/stats/recap/admin', { params });
  return res.data;
}

// Watch / listen / read colours: tokens in assets/main.css (validated for both themes).
export const CATEGORIES = ['watch', 'listen', 'read'];
export const categoryColor = (cat) => `var(--viz-${cat})`;

// Whole hours from 10 up, one decimal below, so small totals don't all read "0 hours".
export function hoursNumber(seconds) {
  const h = (seconds || 0) / 3600;
  return h >= 10 ? Math.round(h) : Math.round(h * 10) / 10;
}

// Under an hour reads as minutes ("25m"), so small amounts aren't "0 hours".
export function hoursText(seconds) {
  if ((seconds || 0) > 0 && seconds < 30) return t('settings.format.minutes', { value: `<${n(1)}` });
  if ((seconds || 0) < 3600) return t('settings.format.minutes', { value: n(Math.round((seconds || 0) / 60)) });
  const count = hoursNumber(seconds);
  return t('recap.units.hours', { count, value: n(count) });
}

export function daysText(seconds) {
  const count = Math.round(((seconds || 0) / 86400) * 10) / 10;
  return t('recap.units.days', { count, value: n(count) });
}

export const countText = (key, count) => t(`recap.units.${key}`, { count, value: n(count || 0) });

// '2026-03' → "March" (or "March 2026" with withYear).
export function monthName(key, withYear = false) {
  const [y, m] = key.split('-').map(Number);
  return d(new Date(Date.UTC(y, m - 1, 15)), withYear ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { month: 'long', timeZone: 'UTC' });
}

export const monthShort = (key) => {
  const [y, m] = key.split('-').map(Number);
  return d(new Date(Date.UTC(y, m - 1, 15)), { month: 'short', timeZone: 'UTC' });
};

export function dayName(date) {
  return d(new Date(`${date}T12:00:00Z`), { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

export function periodLabel(period) {
  if (!period || period.kind === 'all') return t('recap.period.all');
  if (period.kind === 'month') return monthName(period.label, true);
  return String(period.year);
}

// The part of the day with the most play.
export function persona(hours = []) {
  const parts = { morning: [5, 12], afternoon: [12, 17], evening: [17, 22], night: [22, 29] };
  let best = null;
  let bestSum = 0;
  for (const [name, [from, to]] of Object.entries(parts)) {
    let sum = 0;
    for (let h = from; h < to; h++) sum += hours[h % 24] || 0;
    if (sum > bestSum) { best = name; bestSum = sum; }
  }
  return best;
}

export function hasPlay(report) {
  return !!report && ((report.totals?.seconds || 0) > 0 || (report.totals?.pages || 0) > 0 || (report.totals?.finishes || 0) > 0);
}
