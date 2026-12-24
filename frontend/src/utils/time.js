// A playback position as a clock: 75 → "1:15", 3725 → "1:02:05". Fractions are dropped;
// missing, NaN and negative values read "0:00". `padMinutes` gives under-an-hour times two
// minute digits ("01:15", "00:00"), as the Now Playing screen shows them.
export function formatClock(seconds, { padMinutes = false } = {}) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${padMinutes ? String(m).padStart(2, '0') : m}:${String(sec).padStart(2, '0')}`;
}
