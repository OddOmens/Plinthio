// Tracked titles (POST /tracked): which outside titles can be added as watched or read, and
// what the button says for each kind.
import { t } from '../../i18n';

const WATCH = ['movie', 'show', 'anime'];
const READ = ['book', 'manga'];
const LISTEN = ['audiobook'];
// Shows and anime get their episodes from TMDB, so only a TMDB result can be tracked.
const EPISODIC = ['show', 'anime'];

export function TRACKABLE(mediaType, source) {
  if (EPISODIC.includes(mediaType)) return source === 'tmdb';
  return [...WATCH, ...READ, ...LISTEN].includes(mediaType);
}

export function trackVerb(mediaType) {
  if (READ.includes(mediaType)) return t('lists.tracked.read');
  if (LISTEN.includes(mediaType)) return t('lists.tracked.listened');
  return t('lists.tracked.watched');
}

export function trackDone(mediaType) {
  return READ.includes(mediaType) || LISTEN.includes(mediaType) ? t('lists.tracked.doneRead') : t('lists.tracked.done');
}
