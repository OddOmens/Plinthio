import { ref, computed, toValue } from 'vue';
import { t, englishNamespace } from '../i18n';

// Lower case, accents dropped (é → e, ł → l), so "theme", "thème" and "THEME" all meet.
// Only Latin combining marks go: dropping the Japanese voicing marks would turn が into か.
const FOLDED = { ł: 'l', ß: 'ss', ø: 'o', æ: 'ae', œ: 'oe', đ: 'd', ı: 'i' };
function fold(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łßøæœđı]/g, (ch) => FOLDED[ch]);
}

// The English wording of a key, matched too: English is always loaded, and it's what people
// coming from guides and other apps tend to type.
function english(key, params) {
  const [namespace, ...path] = key.split('.');
  let node = englishNamespace(namespace);
  for (const part of path) node = node?.[part];
  if (typeof node !== 'string') return '';
  return params ? node.replace(/\{(\w+)\}/g, (match, name) => params[name] ?? match) : node;
}

// A section's or card's words in the reader's language (and English), from its `words` key.
function localWords(key) {
  if (!key) return [];
  return [t(key), english(key)].join(',').split(',').map((word) => word.trim()).filter(Boolean);
}

function cardTitle(card) {
  if (typeof card.title === 'function') return { text: card.title(), english: '' };
  const params = card.params?.();
  return { text: t(card.title, params), english: english(card.title, params) };
}

// Everything on one page that can be found: each section and each card inside it. `elsewhere`
// labels entries that live on the other page (Settings ↔ Admin), so results can say so.
export function settingsEntries(page, { elsewhere = '' } = {}) {
  const entries = [];
  page.sections.forEach((section) => {
    const label = page.label(section.id);
    const desc = page.desc(section.id);
    const group = page.groupLabel(section.group);
    entries.push({
      key: `${page.id}:${section.id}`,
      path: page.path,
      sectionId: section.id,
      cardId: null,
      icon: section.icon,
      title: label,
      crumb: [elsewhere, group].filter(Boolean),
      elsewhere: !!elsewhere,
      fields: {
        title: fold(label),
        english: fold(english(page.labelKey(section.id))),
        keywords: [...(section.keywords || []), ...localWords(section.words)].map(fold),
        other: fold([desc, english(page.descKey(section.id))].join(' ')),
        section: true
      }
    });
    for (const card of section.cards || []) {
      const title = cardTitle(card);
      entries.push({
        key: `${page.id}:${card.id}`,
        path: page.path,
        sectionId: section.id,
        cardId: card.id,
        aliases: card.aliases || [],
        icon: section.icon,
        title: title.text,
        crumb: [elsewhere, label].filter(Boolean),
        elsewhere: !!elsewhere,
        fields: {
          title: fold(title.text),
          english: fold(title.english),
          keywords: [...(card.keywords || []), ...localWords(card.words)].map(fold),
          other: fold(label),
          section: false
        }
      });
    }
  });
  return entries;
}

// How well one word of the query fits an entry: lower is better, null is no match. A
// section's keywords are broad, so a card that has the same word comes before it.
function wordScore(word, { title, english: inEnglish, keywords, other, section }) {
  if (title.startsWith(word)) return 0;
  if (title.includes(` ${word}`)) return 1;
  if (title.includes(word)) return 2;
  let best = inEnglish.startsWith(word) ? 1 : inEnglish.includes(word) ? 3 : null;
  for (const folded of keywords) {
    let score = folded === word ? 1 : folded.startsWith(word) ? 2 : folded.includes(word) ? 3 : null;
    if (score === null) continue;
    if (section) score += 1;
    if (best === null || score < best) best = score;
  }
  if (best !== null) return best;
  if (other.includes(word)) return 4;
  return null;
}

const MAX_RESULTS = 30;

// `entries`: a ref, getter or array of settingsEntries(). Every word typed has to match
// somewhere; titles count for most, then keywords, then section names and descriptions.
export function useSettingsSearch(entries) {
  const query = ref('');
  const words = computed(() => fold(query.value).split(/\s+/).filter(Boolean));

  const results = computed(() => {
    if (!words.value.length) return [];
    const scored = [];
    toValue(entries).forEach((entry, order) => {
      let total = 0;
      for (const word of words.value) {
        const score = wordScore(word, entry.fields);
        if (score === null) return;
        total += score;
      }
      // This page's own entries first when they fit as well.
      scored.push({ entry, rank: total * 2 + (entry.elsewhere ? 1 : 0), order });
    });
    scored.sort((a, b) => a.rank - b.rank || a.order - b.order);
    return scored.slice(0, MAX_RESULTS).map((s) => s.entry);
  });

  return { query, results };
}
