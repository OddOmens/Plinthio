import express from 'express';
import { getDb } from '../config/database.js';
import { authenticateToken, requireAdmin } from '../middleware/auth.js';
import { logger } from '../services/logger.js';
import { handle } from '../utils/http.js';
import { getRatingSettings, saveRatingSettings } from '../services/ratings.js';
import { getShowMissingFilms, saveShowMissingFilms } from '../services/collections.js';
import { isPartyModeEnabled, savePartyModeEnabled } from './party.js';
import { endAllParties } from '../services/party.js';
import { isLiveTvEnabled, saveLiveTvEnabled } from '../services/liveTv.js';
import multer from 'multer';
import { getIntroSettings, saveIntroSettings, installIntro, removeIntro, INTRO_MAX_BYTES } from '../services/intro.js';
import { getSetting, setSetting } from '../services/settings.js';
import {
  ACCENT_THEMES, DEFAULT_ACCENT_THEME, LAYOUT_MODES, DEFAULT_LAYOUT_MODE,
  PAGE_WIDTHS, DEFAULT_PAGE_WIDTH, PAUSE_SCREENS, DEFAULT_PAUSE_SCREEN, CARD_STYLES, DEFAULT_CARD_STYLE
} from '../config/appearance.js';

const router = express.Router();

// Default language (frontend/src/i18n LANGUAGES). 'auto' follows the browser; a user's own
// choice always wins.
const LANGUAGES = ['auto', 'en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ja', 'ko', 'zh'];
const DEFAULT_LANGUAGE = 'auto';

// Whether subtitles are switched on when a video starts, and in which language. 'auto' is
// each person's own language. The server's default; a person's own choice always wins
// (preferences.subtitles). Codes are ISO 639-1, as in frontend/src/utils/languages.js.
const SUBTITLE_LANGUAGES = ['auto', 'en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'ja', 'ko', 'zh',
  'ar', 'cs', 'da', 'el', 'fi', 'he', 'hi', 'hu', 'id', 'no', 'ro', 'ru', 'sv', 'th', 'tr', 'uk', 'vi'];
const DEFAULT_SUBTITLES = { on: false, language: 'auto' };

function parseSubtitles(raw) {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return {
        on: parsed.on === true,
        language: SUBTITLE_LANGUAGES.includes(parsed.language) ? parsed.language : DEFAULT_SUBTITLES.language
      };
    }
  } catch (e) {
    // Malformed stored JSON: use defaults
  }
  return { ...DEFAULT_SUBTITLES };
}

// Which of their own looks people may choose (true) or must take from the server (false).
const USER_CUSTOMIZATION_KEYS = ['enabled', 'accentColor', 'layoutMode', 'pageWidth', 'pauseScreen', 'cardStyle'];
const DEFAULT_USER_CUSTOMIZATION = Object.fromEntries(USER_CUSTOMIZATION_KEYS.map((key) => [key, true]));

function parseUserCustomization(raw) {
  if (!raw) return { ...DEFAULT_USER_CUSTOMIZATION };
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.fromEntries(USER_CUSTOMIZATION_KEYS.map((key) => [key, parsed[key] !== false]));
    }
  } catch (e) {
    // Malformed stored JSON: use defaults
  }
  return { ...DEFAULT_USER_CUSTOMIZATION };
}

const isPlainObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

// The whole config, as GET answers and PATCH answers after saving.
async function buildConfig(db) {
  const rows = await db.all(`
    SELECT key, value FROM settings
    WHERE key IN ('server_name', 'custom_css', 'accent_theme', 'login_message', 'layout_mode', 'pause_screen', 'page_width', 'card_style', 'default_language', 'user_customization', 'subtitles_default')
  `);

  const config = {
    serverName: 'Plinthio',
    customCss: '',
    accentTheme: DEFAULT_ACCENT_THEME,
    loginMessage: '',
    layoutMode: DEFAULT_LAYOUT_MODE,
    pauseScreen: DEFAULT_PAUSE_SCREEN,
    pageWidth: DEFAULT_PAGE_WIDTH,
    cardStyle: DEFAULT_CARD_STYLE,
    defaultLanguage: DEFAULT_LANGUAGE,
    userCustomization: { ...DEFAULT_USER_CUSTOMIZATION },
    subtitles: { ...DEFAULT_SUBTITLES }
  };

  for (const row of rows) {
    if (row.key === 'server_name') config.serverName = row.value;
    if (row.key === 'custom_css') config.customCss = row.value;
    if (row.key === 'accent_theme') config.accentTheme = row.value;
    if (row.key === 'login_message') config.loginMessage = row.value;
    if (row.key === 'layout_mode') config.layoutMode = row.value;
    if (row.key === 'pause_screen' && PAUSE_SCREENS.includes(row.value)) config.pauseScreen = row.value;
    if (row.key === 'page_width' && PAGE_WIDTHS.includes(row.value)) config.pageWidth = row.value;
    if (row.key === 'card_style' && CARD_STYLES.includes(row.value)) config.cardStyle = row.value;
    if (row.key === 'default_language' && LANGUAGES.includes(row.value)) config.defaultLanguage = row.value;
    if (row.key === 'user_customization') config.userCustomization = parseUserCustomization(row.value);
    if (row.key === 'subtitles_default') config.subtitles = parseSubtitles(row.value);
  }

  config.ratings = await getRatingSettings(db);
  // Whether a movie collection also shows the films the library doesn't have.
  config.showMissingFilms = await getShowMissingFilms(db);
  config.partyModeEnabled = await isPartyModeEnabled(db);
  config.liveTvEnabled = await isLiveTvEnabled(db);
  // The opening sequence played before movies and episodes.
  Object.assign(config, await getIntroSettings(db));
  return config;
}

// Public: the login screen needs branding before auth.
router.get('/', async (req, res) => {
  try {
    res.json(await buildConfig(await getDb()));
  } catch (err) {
    // Public route, so the raw error stays server-side.
    console.error('[customization] load failed:', err);
    res.status(500).json({ error: 'Could not load server customization' });
  }
});

// Every field is checked before any is saved, so a refused change saves nothing. An unknown
// accent or layout falls back to the default rather than failing, as it always has: older
// apps may send ids this server doesn't know.
router.patch('/', authenticateToken, requireAdmin, handle(async (req, res) => {
  const {
    serverName,
    customCss,
    accentTheme,
    loginMessage,
    layoutMode,
    pageWidth,
    cardStyle,
    userCustomization,
    ratings,
    showMissingFilms,
    partyModeEnabled,
    liveTvEnabled,
    pauseScreen,
    defaultLanguage,
    subtitles,
    introEnabled,
    introMovies,
    introShows
  } = req.body;

  const refuse = (error) => res.status(400).json({ error });
  if (pageWidth !== undefined && !PAGE_WIDTHS.includes(pageWidth)) {
    return refuse(`pageWidth must be one of ${PAGE_WIDTHS.join(', ')}`);
  }
  if (cardStyle !== undefined && !CARD_STYLES.includes(cardStyle)) {
    return refuse(`cardStyle must be one of ${CARD_STYLES.join(', ')}`);
  }
  if (pauseScreen !== undefined && !PAUSE_SCREENS.includes(pauseScreen)) {
    return refuse(`pauseScreen must be one of ${PAUSE_SCREENS.join(', ')}`);
  }
  if (defaultLanguage !== undefined && !LANGUAGES.includes(defaultLanguage)) {
    return refuse(`defaultLanguage must be one of ${LANGUAGES.join(', ')}`);
  }
  if (subtitles !== undefined) {
    if (!isPlainObject(subtitles)) return refuse('subtitles must be an object');
    if (subtitles.on !== undefined && typeof subtitles.on !== 'boolean') {
      return refuse('subtitles.on must be true or false');
    }
    if (subtitles.language !== undefined && !SUBTITLE_LANGUAGES.includes(subtitles.language)) {
      return refuse(`subtitles.language must be one of ${SUBTITLE_LANGUAGES.join(', ')}`);
    }
  }
  if (userCustomization !== undefined && !isPlainObject(userCustomization)) {
    return refuse('userCustomization must be an object');
  }

  const db = await getDb();
  // [settings key, value] for each simple setting in the request.
  const writes = [];

  if (serverName !== undefined) writes.push(['server_name', String(serverName).trim() || 'Plinthio']);
  // Admin-only, and the frontend injects it via textContent (never parsed as HTML). Any
  // HTML-parsing consumer (v-html) would need real sanitization first.
  if (customCss !== undefined) writes.push(['custom_css', String(customCss)]);
  if (accentTheme !== undefined) {
    writes.push(['accent_theme', ACCENT_THEMES.includes(accentTheme) ? accentTheme : DEFAULT_ACCENT_THEME]);
  }
  if (loginMessage !== undefined) writes.push(['login_message', String(loginMessage).trim()]);
  if (layoutMode !== undefined) {
    writes.push(['layout_mode', LAYOUT_MODES.includes(layoutMode) ? layoutMode : DEFAULT_LAYOUT_MODE]);
  }
  if (pageWidth !== undefined) writes.push(['page_width', pageWidth]);
  if (cardStyle !== undefined) writes.push(['card_style', cardStyle]);
  if (pauseScreen !== undefined) writes.push(['pause_screen', pauseScreen]);
  if (defaultLanguage !== undefined) writes.push(['default_language', defaultLanguage]);

  // Each part is saved on its own, so the language select doesn't switch subtitles off.
  if (subtitles !== undefined) {
    const current = parseSubtitles(await getSetting(db, 'subtitles_default'));
    writes.push(['subtitles_default', JSON.stringify({
      on: subtitles.on !== undefined ? subtitles.on : current.on,
      language: subtitles.language !== undefined ? subtitles.language : current.language
    })]);
  }

  if (userCustomization !== undefined) {
    const current = parseUserCustomization(await getSetting(db, 'user_customization'));
    const updated = Object.fromEntries(USER_CUSTOMIZATION_KEYS.map((key) => [
      key,
      userCustomization[key] !== undefined ? !!userCustomization[key] : current[key]
    ]));
    writes.push(['user_customization', JSON.stringify(updated)]);
  }

  for (const [key, value] of writes) await setSetting(db, key, value);

  if (ratings && typeof ratings === 'object') {
    await saveRatingSettings(db, ratings);
  }

  if (typeof showMissingFilms === 'boolean') {
    await saveShowMissingFilms(db, showMissingFilms);
  }

  if (typeof partyModeEnabled === 'boolean') {
    await savePartyModeEnabled(db, partyModeEnabled);
    if (!partyModeEnabled) endAllParties();
  }

  if (typeof liveTvEnabled === 'boolean') {
    await saveLiveTvEnabled(db, liveTvEnabled);
  }

  await saveIntroSettings(db, { introEnabled, introMovies, introShows });

  logger.info('system', `Customization updated by admin ${req.user.username}`);

  res.json({ message: 'Customization updated successfully', ...(await buildConfig(db)) });
}));

// Opening sequence upload (multipart, field "intro").
const introUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: INTRO_MAX_BYTES, files: 1 } });

router.post('/intro', authenticateToken, requireAdmin, (req, res) => {
  introUpload.single('intro')(req, res, async (err) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE';
      return res.status(tooBig ? 413 : 400).json({
        error: tooBig ? `The opening sequence must be smaller than ${INTRO_MAX_BYTES / 1024 / 1024} MB` : 'Upload failed'
      });
    }
    if (!req.file) return res.status(400).json({ error: 'Choose an MP4 file to upload' });
    try {
      const db = await getDb();
      await installIntro(db, req.file.buffer);
      logger.info('system', `Opening sequence uploaded by admin ${req.user.username}`);
      res.json(await getIntroSettings(db));
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });
});

// Back to the built-in clip.
router.delete('/intro', authenticateToken, requireAdmin, handle(async (req, res) => {
  const db = await getDb();
  await removeIntro();
  logger.info('system', `Opening sequence removed by admin ${req.user.username}`);
  res.json(await getIntroSettings(db));
}));

export default router;
