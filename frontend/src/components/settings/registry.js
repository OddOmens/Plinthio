// Every section of Settings and Admin, in rail order, with the cards inside each that "Find a
// setting" can land on. Plain data, no components: each page imports both lists for its
// search (admins find Admin entries from Settings and the other way round), and holding the
// components here would ship the Admin page's code to everyone who opens Settings.
//
// A card's `id` is the element id on the page (SettingsCard :id), `title` an i18n key and
// `keywords` English words that always match, whatever the language. `words` is an i18n key
// of comma-separated words in the reader's language, for the ones a title doesn't contain.
// `aliases` are older anchors (#two-factor) that still lead to the card.
import {
  UserRound, Lock, MonitorSmartphone, Palette, LayoutGrid, EyeOff, BarChart3, Plug, Sparkles, RefreshCcw,
  LayoutDashboard, Folder, HeartPulse, Baby, Users, History, ToggleRight, MonitorPlay, RadioTower,
  Globe, DatabaseBackup, ScrollText
} from '@lucide/vue';
import { t } from '../../i18n';

const card = (id, title, keywords = [], extra = {}) => ({ id, title, keywords, ...extra });

const userSections = [
  {
    id: 'profile',
    group: 'account',
    icon: UserRound,
    keywords: ['avatar', 'picture', 'photo', 'role'],
    cards: [card('profile-avatar', 'settings.profile.avatar', ['avatar', 'picture', 'photo', 'upload'])]
  },
  {
    id: 'security',
    group: 'account',
    icon: Lock,
    keywords: ['password', 'login', 'sign in', 'security'],
    cards: [
      card('security-password', 'common.password', ['password', 'change password', 'login']),
      card('security-two-factor', 'settings.security.twoFactor.title', ['2fa', 'two-factor', 'mfa', 'otp', 'totp', 'authenticator', 'backup codes'], { aliases: ['two-factor'] }),
      card('security-devices', 'settings.security.devices.confirmTitle', ['sign out', 'log out', 'logout', 'devices', 'sessions'])
    ]
  },
  {
    id: 'devices',
    group: 'account',
    icon: MonitorSmartphone,
    keywords: ['devices', 'sessions', 'signed in', 'sign out', 'phone', 'tv', 'iphone', 'browser', 'link'],
    cards: [
      card('devices-signed-in', 'devices.signedIn.title', ['devices', 'sessions', 'signed in', 'sign out', 'log out', 'phone', 'iphone', 'ipad', 'android', 'tv', 'browser', 'rename']),
      card('devices-link', 'devices.link.title', ['link', 'tv', 'code', 'device code', 'pair', 'register', 'apple tv', 'google tv'])
    ]
  },
  {
    id: 'appearance',
    group: 'yours',
    icon: Palette,
    keywords: ['look', 'theme', 'colour', 'color', 'style'],
    cards: [
      card('appearance-mode', 'appearance.cards.themeMode.title', ['dark', 'light', 'dark mode', 'light mode', 'theme', 'night']),
      card('appearance-surface', 'find.cards.surface', ['theme', 'dark', 'background', 'midnight', 'graphite', 'black', 'ocean', 'dusk', 'mocha', 'snow', 'fog', 'paper', 'sky', 'lavender', 'sand', 'oled']),
      card('appearance-accent', 'appearance.cards.accent.title', ['accent', 'colour', 'color', 'highlight', 'theme']),
      card('appearance-layout', 'appearance.cards.layout.title', ['sidebar', 'top bar', 'topnav', 'menu', 'navigation', 'layout']),
      card('appearance-page-width', 'appearance.cards.pageWidth.title', ['width', 'full width', 'contained', 'wide']),
      card('appearance-poster-size', 'appearance.cards.posterSize.title', ['poster', 'cover', 'size', 'compact', 'grid']),
      card('appearance-text-size', 'appearance.cards.textSize.title', ['text', 'font size', 'zoom', 'bigger', 'smaller']),
      card('appearance-font', 'appearance.cards.font.title', ['font', 'typeface', 'lettering']),
      card('appearance-pause-screen', 'appearance.cards.pauseScreen.title', ['pause', 'player', 'bedtime', 'cinematic']),
      card('appearance-subtitles', 'appearance.subtitles.title', ['subtitles', 'captions', 'cc']),
      card('appearance-language', 'common.language', ['language', 'translation', 'locale']),
      card('appearance-motion', 'appearance.cards.motion.title', ['motion', 'animation', 'reduce motion', 'accessibility']),
      card('appearance-card-style', 'find.cards.cardStyle', ['card', 'card style', 'cards', 'library', 'shelf', 'poster', 'list', 'detailed', 'tiles', 'view']),
      card('appearance-navigation', 'find.cards.navigation', ['sidebar', 'side bar', 'top bar', 'menu', 'tabs', 'navigation', 'sections', 'library', 'libraries', 'my libraries', 'collections', 'order', 'more'], { words: 'find.words.library' })
    ]
  },
  {
    id: 'shelves',
    group: 'yours',
    icon: LayoutGrid,
    keywords: ['home', 'browse', 'browsing', 'shelf', 'shelves', 'start page'],
    cards: [
      card('shelves-media-types', 'settings.shelves.mediaTypes.title', ['movies', 'shows', 'anime', 'books', 'manga', 'audiobooks', 'media types']),
      card('shelves-start-page', 'settings.shelves.startOn.title', ['start page', 'default view', 'home', 'startup']),
      card('shelves-home-rows', 'settings.shelves.homeRows.title', ['home rows', 'continue watching', 'continue reading', 'live tv', 'order']),
      card('shelves-shelf-views', 'settings.shelves.views.title', ['ways to browse', 'browse by', 'group by', 'shelf views', 'folders', 'creator', 'author', 'alphabetical', 'grouping', 'my libraries', 'libraries', 'custom folders'], { words: 'find.words.library' })
    ]
  },
  {
    id: 'hidden',
    group: 'yours',
    icon: EyeOff,
    keywords: ['hide', 'hidden', 'unhide'],
    cards: [
      card('hidden-libraries', 'settings.hidden.libraries.title', ['hide library', 'hide media folder', 'library', 'libraries', 'media folder', 'folder', 'kids', 'children'], { words: 'find.words.library' }),
      card('hidden-series', 'settings.hidden.series.title', ['hide series', 'unhide']),
      card('hidden-authors', 'settings.hidden.authors.title', ['hide author', 'creator', 'unhide']),
      card('hidden-titles', 'settings.hidden.titles.title', ['hide title', 'unhide'])
    ]
  },
  {
    id: 'recap',
    group: 'yours',
    icon: Sparkles,
    keywords: ['stats', 'statistics', 'recap', 'charts', 'year in review', 'wrapped'],
    cards: []
  },
  {
    id: 'activity',
    group: 'yours',
    icon: BarChart3,
    keywords: ['activity', 'history', 'sign-ins', 'logins'],
    cards: [
      card('activity-totals', 'find.cards.totals', ['listened', 'pages read', 'finished', 'in progress']),
      card('activity-recent', 'settings.activity.recent', ['sign-ins', 'logins', 'history', 'watched', 'read'])
    ]
  },
  {
    id: 'apps',
    group: 'connect',
    icon: Plug,
    keywords: ['apps', 'api', 'integration'],
    cards: [
      card('apps-device-code', 'link.title', ['tv', 'device code', 'pair', 'sign in', 'link']),
      card('apps-reading-urls', 'settings.apps.reading.title', ['mihon', 'koreader', 'opds', 'kobo', 'kindle', 'komga', 'reader']),
      card('apps-api-keys', 'settings.apps.keys.title', ['api key', 'token', 'scripts', 'x-api-key'])
    ]
  },
  {
    id: 'sync',
    group: 'connect',
    icon: RefreshCcw,
    keywords: ['sync', 'import', 'export'],
    cards: [
      card('sync-goal', 'features.goal.title', ['goal', 'reading goal', 'challenge'], { params: () => ({ year: new Date().getFullYear() }) }),
      card('sync-kobo', 'features.kobo.title', ['kobo', 'e-reader', 'ereader']),
      card('sync-hardcover', 'features.hardcover.title', ['hardcover', 'reading tracker']),
      card('sync-import', 'features.importApps.title', [
        'import', 'highlights', 'annotations', 'bookmarks', 'collections', 'migrate', 'move from', 'switch from', 'watch history', 'watched', 'watchlist', 'tracker',
        // The apps people import from, so searching for the one they're leaving finds this.
        'bookorbit', 'koreader', 'readwise', 'kindle', 'my clippings', 'kobo', 'audiobookshelf', 'calibre', 'calibre-web', 'kavita', 'komga',
        'anilist', 'myanimelist', 'kitsu', 'letterboxd', 'imdb', 'trakt', 'jellyfin', 'emby', 'plex'
      ], { words: 'find.words.importApps' }),
      card('sync-history', 'features.history.title', ['csv', 'goodreads', 'storygraph', 'import', 'export'])
    ]
  }
];

const adminSections = [
  {
    id: 'overview',
    group: 'server',
    icon: LayoutDashboard,
    keywords: ['version', 'update', 'storage', 'disk'],
    cards: [
      card('overview-version', 'find.cards.version', ['version', 'update', 'upgrade', 'release notes']),
      card('overview-storage', 'admin.overview.byMediaType', ['storage', 'disk', 'size', 'space'])
    ]
  },
  {
    id: 'libraries',
    group: 'library',
    icon: Folder,
    keywords: ['library', 'libraries', 'media folder', 'media folders', 'folder', 'scan'],
    words: 'find.words.library',
    cards: [
      card('libraries-list', 'find.cards.libraryFolders', ['add library', 'add media folder', 'media folder', 'folder', 'path', 'scan', 'delete library', 'delete media folder'], { words: 'find.words.library' }),
      card('libraries-auto-scan', 'admin.libraries.autoScan.title', ['scan', 'schedule', 'watch', 'automatic'])
    ]
  },
  {
    id: 'health',
    group: 'library',
    icon: HeartPulse,
    keywords: ['health', 'problems', 'broken', 'missing'],
    cards: [
      card('health-libraries', 'admin.health.libraries', ['unreachable', 'mounted', 'drive', 'media folder']),
      card('health-missing', 'admin.health.missing.title', ['missing', 'deleted']),
      card('health-duplicates', 'admin.health.duplicates.title', ['duplicates']),
      card('health-clashes', 'admin.health.clashes.title', ['clash', 'volume', 'episode']),
      card('health-metadata', 'admin.health.metadata.title', ['cover', 'artwork', 'poster']),
      card('health-unrated', 'admin.health.unrated.title', ['age rating', 'unrated']),
      card('health-transcode', 'admin.health.transcode.title', ['transcode', 'encode', 'playback error'])
    ]
  },
  {
    id: 'metadata',
    group: 'library',
    icon: Sparkles,
    keywords: ['metadata', 'match', 'posters', 'covers', 'providers'],
    cards: [
      card('metadata-providers', 'admin.metadata.providers.title', ['sources', 'providers', 'tmdb', 'tvmaze', 'anilist', 'mangadex', 'comic vine', 'open library', 'google books', 'audible', 'mdblist']),
      card('metadata-tmdb-key', 'admin.metadata.tmdb.title', ['tmdb', 'api key', 'movies', 'shows']),
      card('metadata-google-books-key', 'admin.metadata.googleBooks.title', ['google books', 'api key', 'books']),
      card('metadata-comic-vine-key', 'admin.metadata.comicVine.title', ['comic vine', 'comicvine', 'api key', 'comics']),
      card('metadata-mdblist-key', 'admin.metadata.mdblist.title', ['mdblist', 'rotten tomatoes', 'api key', 'scores', 'critics']),
      card('metadata-home-videos', 'admin.metadata.homeVideos.title', ['home videos', 'personal', 'ignore missing', 'media folder']),
      card('metadata-editor', 'find.cards.metadataEditor', ['edit metadata', 'match', 'identify', 'fix titles', 'clean titles', 'ignore'])
    ]
  },
  {
    id: 'kids',
    group: 'library',
    icon: Baby,
    keywords: ['kids', 'children', 'parental', 'family'],
    cards: [
      card('kids-libraries', 'admin.kids.libraries.title', ['kids library', 'kids media folder', 'media folder', 'children']),
      card('kids-titles', 'admin.kids.titles.title', ['kids titles', 'children'])
    ]
  },
  {
    id: 'users',
    group: 'people',
    icon: Users,
    keywords: ['users', 'accounts', 'people', 'roles'],
    cards: [
      card('users-list', 'find.cards.accounts', ['add user', 'role', 'reset password', 'reset 2fa', 'two-factor', 'age rating', 'kids account', 'access', 'what they can see', 'media folders per user', 'restrict titles', 'allowed titles'])
    ]
  },
  {
    id: 'activity',
    group: 'people',
    icon: History,
    keywords: ['activity', 'sign-ins', 'logins', 'audit', 'history'],
    cards: []
  },
  {
    id: 'recap',
    group: 'people',
    icon: BarChart3,
    keywords: ['stats', 'statistics', 'charts', 'recap'],
    cards: []
  },
  {
    id: 'appearance',
    group: 'settings',
    icon: Palette,
    keywords: ['look', 'theme', 'branding', 'defaults'],
    cards: [
      card('admin-appearance-personalise', 'admin.appearance.personalize.label', ['personalise', 'personalize', 'let users', 'lock']),
      card('admin-appearance-language', 'appearance.defaultLanguage.title', ['language', 'default language', 'translation']),
      card('admin-appearance-accent', 'appearance.cards.accent.title', ['accent', 'colour', 'color', 'theme']),
      card('admin-appearance-layout', 'appearance.cards.layout.title', ['sidebar', 'top bar', 'navigation', 'layout']),
      card('admin-appearance-page-width', 'appearance.cards.pageWidth.title', ['width', 'full width', 'contained']),
      card('admin-appearance-pause-screen', 'appearance.cards.pauseScreen.title', ['pause', 'player', 'bedtime', 'cinematic']),
      card('admin-appearance-card-style', 'find.cards.cardStyle', ['card', 'card style', 'cards', 'library', 'shelf', 'poster', 'list', 'detailed', 'default']),
      card('admin-appearance-navigation', 'find.cards.navigation', ['sidebar', 'side bar', 'top bar', 'menu', 'tabs', 'navigation', 'sections', 'default', 'lock']),
      card('admin-appearance-branding', 'admin.appearance.branding.title', ['server name', 'name', 'login message', 'sign-in notice', 'branding']),
      card('admin-appearance-css', 'admin.appearance.css.title', ['css', 'custom css', 'stylesheet'])
    ]
  },
  {
    id: 'features',
    group: 'settings',
    icon: ToggleRight,
    keywords: ['features', 'switch on', 'enable'],
    cards: [
      card('features-shelf-views', 'admin.features.shelfViews.title', ['ways to browse', 'browse by', 'group by', 'shelf views', 'folders', 'disk folders', 'custom folders']),
      card('features-ratings', 'admin.features.ratings.title', ['ratings', 'stars', 'reviews', 'scores']),
      card('features-movies', 'admin.features.movies.title', ['missing films', 'collections', 'watch party', 'watch together']),
      card('features-requests', 'admin.features.requests.title', ['requests', 'auto accept', 'approve']),
      card('features-seerr', 'admin.features.requests.seerrTitle', ['seerr', 'requests', 'media requests']),
      card('features-import-servers', 'admin.features.importServers.title', ['import', 'servers', 'local network', 'lan', 'allow'])
    ]
  },
  {
    id: 'playback',
    group: 'settings',
    icon: MonitorPlay,
    keywords: ['playback', 'video', 'player', 'transcoding'],
    cards: [
      card('playback-subtitles', 'admin.playback.subtitles.title', ['subtitles', 'captions', 'cc']),
      card('playback-hardware', 'admin.playback.hwaccel.title', ['hardware acceleration', 'gpu', 'vaapi', 'qsv', 'nvenc', 'transcoding']),
      card('playback-converted', 'admin.playback.copies.title', ['converted copies', 'convert', 'convert media folder', 'compatibility', 'transcode']),
      card('playback-intro', 'admin.playback.intro.title', ['intro', 'opening clip', 'pre-roll', 'trailer'])
    ]
  },
  {
    id: 'liveTv',
    group: 'settings',
    icon: RadioTower,
    keywords: ['live tv', 'iptv', 'channels', 'm3u', 'epg', 'guide'],
    cards: [
      card('live-enable', 'admin.liveTv.switch.label', ['live tv', 'turn on']),
      card('live-sources', 'admin.liveTv.sources.title', ['m3u', 'playlist', 'iptv', 'xmltv', 'epg']),
      card('live-filters', 'admin.liveTv.filters.title', ['categories', 'languages', 'countries', 'hide']),
      card('live-health', 'admin.liveTv.health.title', ['offline', 'dead channels']),
      card('live-lineups', 'admin.liveTv.lineups.title', ['lineup', 'line-up', 'order']),
      card('live-channels', 'admin.liveTv.channels.title', ['channels', 'kids', 'hide channel'])
    ]
  },
  {
    id: 'network',
    group: 'settings',
    icon: Globe,
    keywords: ['network', 'remote', 'internet', 'outside', 'tailscale'],
    cards: [
      card('network-device', 'network.device.title', ['ip address', 'this device']),
      card('network-tailscale', () => 'Tailscale', ['tailscale', 'funnel', 'vpn']),
      card('network-remote', 'network.settings.title', ['remote access', 'outside access', 'internet', 'away from home', '2fa', 'two-factor']),
      card('network-accounts', 'network.accounts.title', ['accounts', 'two-factor', 'home only']),
      card('network-sign-ins', 'network.recent.title', ['sign-ins', 'logins', 'outside'])
    ]
  },
  {
    id: 'backups',
    group: 'settings',
    icon: DatabaseBackup,
    keywords: ['backup', 'restore', 'snapshot'],
    cards: [
      card('backups-automatic', 'admin.backups.automatic', ['backup', 'schedule', 'copy', 'second copy', 'nas', 'destination']),
      card('backups-list', 'admin.backups.stored', ['backup', 'download', 'restore', 'snapshot', 'back up now'])
    ]
  },
  {
    id: 'logs',
    group: 'system',
    icon: ScrollText,
    keywords: ['logs', 'errors', 'debug'],
    cards: []
  }
];

// The two pages, as the rail and the search see them.
export const userPage = {
  id: 'settings',
  path: '/settings',
  groups: ['account', 'yours', 'connect'],
  sections: userSections,
  // Older ?tab= names still used in links, docs and the apps.
  aliases: { account: 'security', preferences: 'shelves', stats: 'activity', apikeys: 'apps', sessions: 'devices' },
  groupLabel: (group) => t(`settings.nav.groups.${group}`),
  label: (id) => t(`settings.nav.${id}.label`),
  desc: (id) => t(`settings.nav.${id}.desc`),
  labelKey: (id) => `settings.nav.${id}.label`,
  descKey: (id) => `settings.nav.${id}.desc`
};

export const adminPage = {
  id: 'admin',
  path: '/admin',
  groups: ['server', 'library', 'people', 'settings', 'system'],
  sections: adminSections,
  aliases: { stats: 'overview', settings: 'appearance', config: 'appearance' },
  groupLabel: (group) => t(`admin.nav.groups.${group}`),
  label: (id) => t(`admin.nav.items.${id}.label`),
  desc: (id) => t(`admin.nav.items.${id}.desc`),
  labelKey: (id) => `admin.nav.items.${id}.label`,
  descKey: (id) => `admin.nav.items.${id}.desc`
};

// The rail: [{ label, items: [{ id, label, icon, desc }] }], in the current language.
export function railGroups(page) {
  return page.groups.map((group) => ({
    label: page.groupLabel(group),
    items: page.sections
      .filter((section) => section.group === group)
      .map((section) => ({ id: section.id, icon: section.icon, label: page.label(section.id), desc: page.desc(section.id) }))
  }));
}
