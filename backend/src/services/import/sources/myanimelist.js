// MyAnimeList's list export (myanimelist.net/panel.php?go=export): one gzipped XML file for
// the anime list and one for the manga list, with each entry's MyAnimeList id, title, status,
// episodes or volumes seen, score (1–10) and start and finish days. Kitsu's export to
// MyAnimeList writes the same file, so it's read here too.
//
//   <myanimelist><myinfo><user_export_type>1</user_export_type>…</myinfo>
//     <anime><series_animedb_id>…</series_animedb_id><series_title>…</series_title>
//       <series_type>TV</series_type><series_episodes>26</series_episodes>
//       <my_watched_episodes>…</my_watched_episodes><my_start_date>0000-00-00</my_start_date>
//       <my_finish_date>…</my_finish_date><my_score>…</my_score><my_status>Completed</my_status>…</anime>
//     <manga><manga_mangadb_id>…</manga_mangadb_id><manga_title>…</manga_title>
//       <manga_volumes>…</manga_volumes><my_read_volumes>…</my_read_volumes>
//       <my_read_chapters>…</my_read_chapters>…</manga>
//   </myanimelist>

import { fileError, gunzip, isGzip, readXml, xmlChild, xmlChildren, xmlText } from './_files.js';
import { animeVideo, mangaTitle, chaptersOnly } from './_anime.js';
import { toNumber } from '../model.js';

// A whole list unpacks to a few megabytes; this leaves room for the longest.
const MAX_XML_BYTES = 64 * 1024 * 1024;

const count = (node, name) => {
  const n = toNumber(xmlText(node, name));
  return n !== null && n > 0 ? Math.floor(n) : 0;
};
// Kitsu writes 0 for a title MyAnimeList doesn't have.
const malId = (node, name) => {
  const id = xmlText(node, name);
  return /^\d+$/.test(id || '') && Number(id) > 0 ? id : null;
};

function animeRow(node) {
  return {
    id: malId(node, 'series_animedb_id'),
    title: xmlText(node, 'series_title'),
    kind: xmlText(node, 'series_type'),
    episodes: count(node, 'series_episodes'),
    watched: count(node, 'my_watched_episodes'),
    status: xmlText(node, 'my_status'),
    score: toNumber(xmlText(node, 'my_score')),
    finished: xmlText(node, 'my_finish_date')
  };
}

function mangaRow(node) {
  return {
    id: malId(node, 'manga_mangadb_id'),
    title: xmlText(node, 'manga_title'),
    volumes: count(node, 'manga_volumes'),
    volumesRead: count(node, 'my_read_volumes'),
    chaptersRead: count(node, 'my_read_chapters'),
    status: xmlText(node, 'my_status'),
    score: toNumber(xmlText(node, 'my_score'))
  };
}

export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const xml = isGzip(buffer) ? gunzip(buffer, { maxBytes: MAX_XML_BYTES, file: name }) : buffer;
  const root = xmlChild(readXml(xml, { file: name }), 'myanimelist');
  if (!root) throw fileError('P511', name);
  const anime = xmlChildren(root, 'anime');
  const manga = xmlChildren(root, 'manga');
  // An empty list still says which it is (user_export_type 1 is anime, 2 manga).
  const type = xmlText(xmlChild(root, 'myinfo'), 'user_export_type');
  if (!anime.length && !manga.length && !['1', '2'].includes(type)) throw fileError('P511', name);
  if (anime.length + manga.length > maxRows) throw fileError('P512', name);
  const rows = [...anime.map(animeRow), ...manga.map((m) => ({ ...mangaRow(m), manga: true }))];
  return { kind: manga.length || type === '2' ? 'mangaList' : 'animeList', rows: rows.filter((r) => r.id || r.title) };
}

function toBundle(files) {
  const videos = new Map();
  const titles = new Map();
  const warnings = [];
  for (const file of files) {
    let chaptersOnlyCount = 0;
    for (const row of file.rows) {
      const ref = row.id || row.title.toLowerCase();
      if (row.manga) {
        const title = mangaTitle({ ...row, key: `mal:manga:${ref}`, scale: 10 });
        if (!title || titles.has(title.key)) continue;
        if (chaptersOnly(title, row.chaptersRead)) chaptersOnlyCount++;
        titles.set(title.key, title);
      } else {
        const video = animeVideo({ ...row, key: `mal:anime:${ref}`, ids: { mal: row.id }, titles: [row.title], scale: 10 });
        if (video && !videos.has(video.key)) videos.set(video.key, video);
      }
    }
    if (chaptersOnlyCount) warnings.push({ code: 'chaptersOnly', file: file.name });
  }
  return { titles: [...titles.values()], videos: [...videos.values()], libraries: [], warnings };
}

export default {
  id: 'myanimelist',
  group: 'trackers',
  ns: 'importTrackers',
  input: 'files',
  accept: ['.gz', '.xml'],
  readFile,
  toBundle
};
