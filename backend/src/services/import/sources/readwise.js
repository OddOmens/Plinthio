// Readwise's CSV export (readwise.io/export): one row per highlight, from every app Readwise
// collects them from (Kindle, Apple Books, Kobo, Instapaper and more), with the book's title
// and author, the person's note, colour and date. Readwise's import layout (Highlight, Title,
// Author, Note, Date) is read too, since people keep files in that shape for it.

import { importKey } from '../../readingImport.js';
import { fileError, headerKey, readCsv } from './_files.js';
import { highlightColor } from './bookorbit.js';
import { cleanText, isoTime } from '../model.js';

const pick = (record, names) => {
  for (const n of names) if (record[n]) return record[n];
  return null;
};

// Readwise turns ".tag" notes into tags (and ".h1" into headings); a note that is only those
// isn't anything the person wrote.
const note = (v) => {
  const text = cleanText(v, 5000);
  return text && !/^(?:\.[\w-]+\s*)+$/.test(text) ? text : null;
};

// "2024-05-01 10:11:12.123456+00:00", as the export writes its times.
const time = (v) => isoTime(String(v || '').trim().replace(' ', 'T'));

function highlightRow(r) {
  return {
    title: cleanText(pick(r, ['booktitle', 'title'])),
    author: cleanText(pick(r, ['bookauthor', 'author']), 300),
    text: cleanText(r.highlight, 10000),
    note: note(r.note),
    color: highlightColor(r.color),
    chapter: null,
    createdAt: time(pick(r, ['highlightedat', 'date']))
  };
}

export function readFile(name, buffer, { maxRows = Infinity } = {}) {
  const csv = readCsv(buffer, { maxRows, file: name });
  const keys = new Set((csv?.columns || []).map(headerKey));
  if (!csv || !keys.has('highlight') || !(keys.has('booktitle') || keys.has('title'))) throw fileError('P511', name);
  return { kind: 'highlights', rows: csv.records.map(highlightRow).filter((h) => h.text && h.title) };
}

// Highlights per book, by title and author. The same passage imported into Readwise twice
// (Kindle syncs again after a device reset) is one highlight.
function toBundle(files) {
  const titles = new Map();
  const seen = new Set();
  for (const row of files.flatMap((f) => f.rows)) {
    const key = `rw:${importKey(row)}`;
    const same = `${key}\u0000${row.text}\u0000${row.note || ''}`;
    if (seen.has(same)) continue;
    seen.add(same);
    if (!titles.has(key)) titles.set(key, { key, title: row.title, author: row.author, highlights: [] });
    titles.get(key).highlights.push(row);
  }
  return {
    titles: [...titles.values()],
    videos: [],
    libraries: [],
    warnings: []
  };
}

export default {
  id: 'readwise',
  group: 'reading',
  ns: 'importReading',
  input: 'files',
  accept: ['.csv'],
  readFile,
  toBundle
};
