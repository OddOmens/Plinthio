import { t, d, n, relative } from '../i18n';
import { MEDIA_TYPE_ICONS } from '../constants/media';

export { mediaTypeIcon } from '../constants/media';

// Media type labels/icons and date, size and duration formatting for Settings and Admin.

const mediaType = (id) => ({
  icon: MEDIA_TYPE_ICONS[id],
  get label() { return t(`settings.mediaTypes.${id}.label`); },
  get desc() { return t(`settings.mediaTypes.${id}.desc`); }
});
export const MEDIA_TYPE_ORDER = ['movie', 'show', 'anime', 'book', 'manga', 'audiobook', 'podcast', 'music'];
export const MEDIA_TYPE_INFO = Object.fromEntries(MEDIA_TYPE_ORDER.map((id) => [id, mediaType(id)]));

export const mediaTypeLabel = (type) => MEDIA_TYPE_INFO[type]?.label || type;

// Why a sign-in failed, from the sign-in history's reason. Away from home the person signing in
// is only told "wrong username or password", whatever it was; this is the real reason, for
// admins and for the account's owner. Empty for attempts from before reasons were kept.
const SIGN_IN_REASONS = {
  P107: 'wrongPassword',
  unknown_user: 'unknownUser',
  P103: 'expired',
  P110: 'homeOnly',
  P112: 'needsTwoFactorAway',
  P111: 'wrongCode'
};
export function signInReasonLabel(reason) {
  const key = SIGN_IN_REASONS[reason];
  return key ? t(`settings.activityList.reasons.${key}`) : '';
}

// SQLite's CURRENT_TIMESTAMP is UTC but stored without a timezone marker
// ("YYYY-MM-DD HH:MM:SS"), which the JS Date constructor otherwise misreads as local time.
export function parseServerDate(value) {
  if (!value) return null;
  const iso = value.includes('T') || value.endsWith('Z') ? value : `${value.replace(' ', 'T')}Z`;
  return new Date(iso);
}

export function formatDate(value) {
  const date = parseServerDate(value);
  return date ? d(date, { month: 'short', day: 'numeric', year: 'numeric' }) : '';
}

export function formatDateTime(value) {
  const date = parseServerDate(value);
  return date ? d(date, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

export function formatFullDateTime(value) {
  const date = parseServerDate(value);
  return date ? d(date, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

// "5 minutes ago", "yesterday", "in 2 days": the largest whole unit, in the reader's
// language. Under a minute reads "now".
const RELATIVE_UNITS = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
export function formatRelative(value, now = Date.now()) {
  const date = parseServerDate(value);
  if (!date || Number.isNaN(date.getTime())) return '';
  const seconds = (date.getTime() - now) / 1000;
  const unit = RELATIVE_UNITS.find(([, size]) => Math.abs(seconds) >= size);
  return unit ? relative(Math.trunc(seconds / unit[1]), unit[0]) : relative(0, 'second');
}

const ONE_DECIMAL = { minimumFractionDigits: 1, maximumFractionDigits: 1 };

export function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  if (!bytes) return t('settings.format.size', { value: n(0), unit: t('settings.format.units.B') });
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return t('settings.format.size', { value: n(bytes / Math.pow(1024, i), ONE_DECIMAL), unit: t(`settings.format.units.${units[i]}`) });
}

export function formatDurationShort(seconds) {
  if (!seconds) return t('settings.format.seconds', { value: n(0) });
  if (seconds < 60) return t('settings.format.seconds', { value: n(seconds) });
  const mins = Math.round(seconds / 60);
  if (mins < 60) return t('settings.format.minutes', { value: n(mins) });
  return t('settings.format.hours', { value: n(seconds / 3600, ONE_DECIMAL) });
}

export function formatHours(seconds) {
  if (!seconds) return t('settings.format.hours', { value: n(0) });
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const minutes = t('settings.format.minutes', { value: n(m) });
  return h ? t('settings.format.hoursMinutes', { hours: t('settings.format.hours', { value: n(h) }), minutes }) : minutes;
}
