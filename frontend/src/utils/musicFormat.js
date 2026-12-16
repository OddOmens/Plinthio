import { t, n } from '../i18n';

// "3:07", or "1:02:45" past an hour.
export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${rest}` : `${m}:${rest}`;
}

// "12 songs · 48 min" for an album or a list.
export function songsAndLength(count, seconds) {
  const minutes = Math.round((seconds || 0) / 60);
  const length = minutes >= 60
    ? t('music.length.hours', { hours: n(Math.floor(minutes / 60)), minutes: n(minutes % 60) })
    : t('music.length.minutes', { count: minutes, value: n(minutes) });
  return `${t('music.count.songs', { count, value: n(count) })} · ${length}`;
}
