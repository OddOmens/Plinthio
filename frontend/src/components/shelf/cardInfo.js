// Small readouts shared by the shelf's title and series cards.
import { BookCheck, BookOpen, MonitorCheck, MonitorPlay } from '@lucide/vue';
import { isVideo, isListen } from '../../utils/mediaVocab';
import { t, te } from '../../i18n';

// Book, book-open and book-check for things you read or hear; monitor icons for video.
export function statusIcons(mediaType) {
  return isVideo(mediaType)
    ? { finished: MonitorCheck, inProgress: MonitorPlay }
    : { finished: BookCheck, inProgress: BookOpen };
}

// The type's name in the reader's language (an unknown type shows as stored).
export function typeLabel(mediaType) {
  const key = `common.mediaType.${mediaType}`;
  return te(key) ? t(key) : mediaType;
}

export function formatDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return t('shelf.card.durationHours', { hours: h, minutes: m });
  return t('shelf.card.durationMinutes', { minutes: m });
}

// Running time for audio, else page count, else the file format.
export function itemDetail(item) {
  if (isListen(item.media_type) && item.duration) return { text: formatDuration(item.duration), format: false };
  if (item.total_pages) return { text: t('shelf.card.pages', { count: item.total_pages }), format: false };
  return { text: item.format || '', format: true };
}

// release_date is free text from metadata ("2021", "2021-03-04"); only a plain year is shown.
export function releaseYear(item) {
  const match = /^\d{4}/.exec(String(item?.release_date || ''));
  return match ? match[0] : '';
}
