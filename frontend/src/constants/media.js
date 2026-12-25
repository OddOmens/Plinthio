import { Headphones, Podcast, FileImage, Book, Tv, Film, Sparkles, Music2 } from '@lucide/vue';
import { t } from '../i18n';

// Every indexable media type; the default when a user has no `enabledMediaTypes`, so a new
// library type shows up without anyone changing settings.
export const ALL_MEDIA_TYPES = ['audiobook', 'podcast', 'manga', 'book', 'show', 'movie', 'anime', 'music'];

export const MEDIA_TYPE_ICONS = {
  audiobook: Headphones,
  podcast: Podcast,
  manga: FileImage,
  book: Book,
  show: Tv,
  movie: Film,
  anime: Sparkles,
  music: Music2
};

export function mediaTypeIcon(type, fallback = Book) {
  return MEDIA_TYPE_ICONS[type] || fallback;
}

// List categories and their media types. `searchTypes` are what "add from search" queries;
// audiobooks have no provider, so Listen searches books. Mirrors backend config/mediaTypes.js.
const searchType = (id, extra = {}) => ({ id, ...extra, get label() { return t(`common.mediaTypes.${id}`); } });
const category = (id, mediaTypes, searchTypes) => ({
  id,
  mediaTypes,
  searchTypes,
  get label() { return t(`lists.categories.${id}`); }
});

export const LIST_CATEGORIES = [
  category('movies', ['movie'], [searchType('movie')]),
  category('shows', ['show'], [searchType('show')]),
  category('anime', ['anime'], [searchType('anime')]),
  category('read', ['book', 'manga'], [searchType('book'), searchType('manga')]),
  category('listen', ['audiobook', 'podcast'], [searchType('audiobook', { provider: 'book' })])
];

export const MEDIA_TYPE_LABELS = {
  get movie() { return t('common.mediaType.movie'); },
  get show() { return t('common.mediaType.show'); },
  get anime() { return t('common.mediaType.anime'); },
  get book() { return t('common.mediaType.book'); },
  get manga() { return t('common.mediaType.manga'); },
  get audiobook() { return t('common.mediaType.audiobook'); },
  get podcast() { return t('common.mediaType.podcast'); },
  get music() { return t('common.mediaType.music'); }
};

const status = (id, tone) => ({ tone, get label() { return t(`lists.requestStatus.${id}`); } });
export const REQUEST_STATUSES = {
  pending: status('pending', 'bg-amber-500/15 text-amber-500'),
  accepted_pending: status('accepted_pending', 'bg-sky-500/15 text-sky-500'),
  accepted_added: status('accepted_added', 'bg-emerald-500/15 text-emerald-500'),
  rejected: status('rejected', 'bg-destructive/15 text-destructive')
};
