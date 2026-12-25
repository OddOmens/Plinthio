import api from '../api/client';
import { t, n, d } from '../i18n';

// Recap / stats helpers shared by the Recap story, Settings → Stats and Admin → Stats.

// The viewer's offset in minutes east of UTC; the server buckets days and hours with it.
export const tzOffset = () => -new Date().getTimezoneOffset();

// A period is { period: 'day' | 'month' | 'year' | 'range' | 'all', year, month, day, start, end }
// (start / end: 'YYYY-MM-DD', for a range). Dates are the viewer's local calendar.
export function periodParams({ period = 'year', year, month, day, start, end } = {}) {
  const params = { period, tz: tzOffset() };
  if (period === 'range') return { ...params, start, end };
  if (period !== 'all' && year) params.year = year;
  if ((period === 'month' || period === 'day') && month) params.month = month;
  if (period === 'day' && day) params.day = day;
  return params;
}

const pad2 = (v) => String(v).padStart(2, '0');
// Local date → 'YYYY-MM-DD'.
export const isoDay = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
const fromIso = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (date, days) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

export function dayPeriod(date) {
  return { period: 'day', year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

// Quick picks for the filter bar, newest-first by size.
export const PRESETS = ['today', 'last7', 'last30', 'thisMonth', 'thisYear', 'all'];
export function presetPeriod(key, now = new Date()) {
  const base = { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  switch (key) {
    case 'today': return { ...base, period: 'day' };
    case 'last7': return { ...base, period: 'range', start: isoDay(addDays(now, -6)), end: isoDay(now) };
    case 'last30': return { ...base, period: 'range', start: isoDay(addDays(now, -29)), end: isoDay(now) };
    case 'thisMonth': return { ...base, period: 'month' };
    case 'all': return { ...base, period: 'all' };
    default: return { ...base, period: 'year' };
  }
}

export function samePeriod(a, b) {
  if (!a || !b || a.period !== b.period) return false;
  switch (a.period) {
    case 'all': return true;
    case 'range': return a.start === b.start && a.end === b.end;
    case 'day': return a.year === b.year && a.month === b.month && a.day === b.day;
    case 'month': return a.year === b.year && a.month === b.month;
    default: return a.year === b.year;
  }
}

// The period before (-1) or after (+1): the previous day, month or year, or a range of the
// same length just before or after.
export function shiftPeriod(p, step) {
  if (p.period === 'day') return { ...p, ...dayPeriod(addDays(new Date(p.year, p.month - 1, p.day), step)) };
  if (p.period === 'month') {
    const d = new Date(p.year, p.month - 1 + step, 1);
    return { ...p, year: d.getFullYear(), month: d.getMonth() + 1 };
  }
  if (p.period === 'year') return { ...p, year: p.year + step };
  if (p.period === 'range' && p.start && p.end) {
    const len = Math.round((fromIso(p.end) - fromIso(p.start)) / 86400000) + 1;
    return { ...p, start: isoDay(addDays(fromIso(p.start), len * step)), end: isoDay(addDays(fromIso(p.end), len * step)) };
  }
  return p;
}

// Whether the period reaches past today (so "next" would be all future).
export function periodEndsAfterToday(p, now = new Date()) {
  const today = isoDay(now);
  if (p.period === 'all') return true;
  if (p.period === 'range') return (p.end || '') >= today;
  if (p.period === 'day') return isoDay(new Date(p.year, p.month - 1, p.day)) >= today;
  if (p.period === 'month') return isoDay(new Date(p.year, p.month, 0)) >= today;
  return p.year >= now.getFullYear();
}

// The URL query for a period (Stats page), and back.
export function periodQuery(p) {
  const q = { period: p.period };
  if (p.period === 'range') return { ...q, start: p.start, end: p.end };
  if (p.period !== 'all') q.year = String(p.year);
  if (p.period === 'month' || p.period === 'day') q.month = String(p.month);
  if (p.period === 'day') q.day = String(p.day);
  return q;
}
export function periodFromQuery(query, now = new Date()) {
  const base = presetPeriod('thisYear', now);
  const kind = query?.period;
  const int = (v, lo, hi) => {
    const x = Number(v);
    return Number.isInteger(x) && x >= lo && x <= hi ? x : null;
  };
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
  if (kind === 'all') return { ...base, period: 'all' };
  if (kind === 'range') {
    const start = date(query.start);
    const end = date(query.end);
    return start && end && start <= end ? { ...base, period: 'range', start, end } : base;
  }
  if (!['day', 'month', 'year'].includes(kind)) return base;
  const year = int(query.year, 1970, 9999) ?? base.year;
  const month = int(query.month, 1, 12) ?? base.month;
  const last = new Date(year, month, 0).getDate();
  const day = int(query.day, 1, last) ?? Math.min(base.day, last);
  return { ...base, period: kind, year, month, day };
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

// A server period (report.period, with `kind`) or a picker one (with `period`) as words.
export function periodLabel(period) {
  const kind = period?.kind || period?.period;
  if (!period || kind === 'all') return t('recap.period.all');
  if (kind === 'month') return monthName(`${period.year}-${pad2(period.month)}`, true);
  if (kind === 'day') return d(new Date(Date.UTC(period.year, period.month - 1, period.day, 12)), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  if (kind === 'range') {
    const start = period.fromDate || period.start;
    const end = period.toDate || period.end;
    if (!start || !end) return '';
    const opts = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };
    const a = new Date(`${start}T12:00:00Z`);
    const b = new Date(`${end}T12:00:00Z`);
    return start === end ? d(a, opts) : `${d(a, opts)} – ${d(b, opts)}`;
  }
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

// A report entry ({ itemId, updatedAt }) as coverUrl() takes it: updated_at versions the URL,
// so changed art isn't hidden behind a cached cover.
export const reportCover = (entry) => (entry?.itemId ? { id: entry.itemId, updated_at: entry.updatedAt } : null);

export function hasPlay(report) {
  return !!report && ((report.totals?.seconds || 0) > 0 || (report.totals?.pages || 0) > 0 || (report.totals?.finishes || 0) > 0 || (report.totals?.plays || 0) > 0);
}
