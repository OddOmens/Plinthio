// Places a highlight from another app in an EPUB and writes the CFI the web reader's epub.js
// would have made for the same selection, so imported highlights draw like the reader's own.
//
// epub.js numbers steps its own way: elements are (index among element siblings + 1) * 2,
// with [id] when the element has one, but a text step is 2i + 1 where i counts only the text
// nodes among its siblings. The EPUB CFI spec counts text between elements instead, so in
// <p><b>x</b>tail</p> the tail is /3 to the spec and /1 to epub.js. A CFI from another app is
// therefore resolved with the spec's rules and written again with epub.js's.

import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import sax from 'sax';

const DOC = 9;
const ELEMENT = 1;
const TEXT = 3;

const MAX_EPUB_BYTES = 200 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 2 * 1024 * 1024;
const MAX_CHAPTER_BYTES = 16 * 1024 * 1024;
// A text found more often than this is too common to place by text alone anyway.
const MAX_HITS = 200;
// How far (in letters) the text may sit from where the other app's position points.
const NEAR = 400;

const localName = (name) => String(name || '').replace(/^.*:/, '').toLowerCase();

// Enough of an XML DOM to walk the way epub.js does. sax's loose mode is used because it
// knows HTML's named entities (&nbsp; and friends), which browsers accept in XHTML with an
// XHTML doctype and EPUBs use freely.
function parseXml(xml) {
  const doc = { nodeType: DOC, children: [], parent: null };
  let current = doc;
  const parser = sax.parser(false, { lowercase: true });
  parser.onopentag = (tag) => {
    const el = { nodeType: ELEMENT, name: localName(tag.name), id: tag.attributes.id || null, attrs: tag.attributes, children: [], parent: current };
    current.children.push(el);
    current = el;
  };
  parser.onclosetag = () => { current = current.parent || doc; };
  parser.ontext = (data) => { if (current !== doc) current.children.push({ nodeType: TEXT, data, parent: current }); };
  // A comment still splits the text around it into two text nodes.
  parser.oncomment = () => { if (current !== doc) current.children.push({ nodeType: 8, parent: current }); };
  parser.onerror = () => { parser.error = null; parser.resume(); };
  // XML parsers turn CRLF into LF before anything sees the text, and offsets count that way.
  parser.write(String(xml).replace(/^﻿/, '').replace(/\r\n?/g, '\n')).close();
  return doc;
}

const elementChildren = (node) => node.children.filter((c) => c.nodeType === ELEMENT);
const textChildren = (node) => node.children.filter((c) => c.nodeType === TEXT);
const firstElement = (node, name) => {
  for (const c of node.children) {
    if (c.nodeType !== ELEMENT) continue;
    if (c.name === name) return c;
    const deeper = firstElement(c, name);
    if (deeper) return deeper;
  }
  return null;
};
const textOf = (node) => (node.nodeType === TEXT ? node.data : (node.children || []).map(textOf).join(''));

// Matching ignores what differs between apps for the same words: spacing and line breaks,
// curly or straight quotes, dashes, soft hyphens, ligatures, accents and case.
const QUOTES = { '‘': "'", '’': "'", '‚': "'", '‛': "'", '′': "'", 'ʼ': "'", '“': '"', '”': '"', '„': '"', '‟': '"', '″': '"' };
function normChar(ch) {
  if (/\s/.test(ch) || /[­​-‍⁠﻿]/.test(ch)) return '';
  if (QUOTES[ch]) return QUOTES[ch];
  if (/[‐-―]/.test(ch)) return '-';
  return ch.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function normalizeText(text) {
  let out = '';
  for (const ch of String(text || '')) out += normChar(ch);
  return out;
}

// One chapter's searchable text: the body's text nodes run together without spacing, with a
// map from every searchable letter back to its text node and offset.
function indexChapter(doc) {
  const html = elementChildren(doc)[0];
  const body = html && firstElement(html, 'body');
  const nodes = [];
  const firstFlat = [];
  const nodeOf = [];
  const rawStart = [];
  const rawEnd = [];
  let flat = '';
  const walk = (node) => {
    for (const c of node.children) {
      if (c.nodeType === ELEMENT) {
        if (c.name !== 'script' && c.name !== 'style') walk(c);
      } else if (c.nodeType === TEXT) {
        const n = nodes.length;
        nodes.push(c);
        firstFlat.push(flat.length);
        let offset = 0;
        for (const ch of c.data) {
          const out = normChar(ch);
          for (const o of out) {
            flat += o;
            nodeOf.push(n);
            rawStart.push(offset);
            rawEnd.push(offset + ch.length);
          }
          offset += ch.length;
        }
      }
    }
  };
  if (body) walk(body);
  const heading = body ? ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((h) => firstElement(body, h)).find(Boolean) : null;
  const title = html ? firstElement(html, 'title') : null;
  return {
    html,
    flat,
    nodes,
    firstFlat,
    nodeOf: Int32Array.from(nodeOf),
    rawStart: Int32Array.from(rawStart),
    rawEnd: Int32Array.from(rawEnd),
    names: [heading, title].filter(Boolean).map((n) => normalizeText(textOf(n))).filter(Boolean)
  };
}

// The searchable index of a point in a text node: the first letter at or after it.
function flatAt(chapter, node, offset) {
  const n = chapter.nodes.indexOf(node);
  if (n < 0) return -1;
  let k = chapter.firstFlat[n];
  while (k < chapter.flat.length && chapter.nodeOf[k] === n && chapter.rawStart[k] < offset) k++;
  return k;
}

// ── epub.js CFIs ──────────────────────────────────────────────────────────────────────

function stepsTo(node) {
  const steps = [];
  for (let cur = node; cur.parent && cur.parent.nodeType !== DOC; cur = cur.parent) {
    steps.unshift(cur.nodeType === TEXT
      ? { type: 'text', index: textChildren(cur.parent).indexOf(cur) }
      : { type: 'element', index: elementChildren(cur.parent).indexOf(cur), id: cur.id || null });
  }
  return steps;
}

const stepString = (s) => (s.type === 'text' ? `${s.index * 2 + 1}` : `${(s.index + 1) * 2}${s.id ? `[${s.id}]` : ''}`);
const join = (steps) => steps.map(stepString).join('/');
const sameStep = (a, b) => !!a && !!b && a.type === b.type && a.index === b.index && (a.id || null) === (b.id || null);

// Like epub.js's EpubCFI.fromRange: the steps start and end share go in front, except the
// last one, which stays in both even when the range starts and ends in one text node.
function rangeCfi(base, startNode, startOffset, endNode, endOffset) {
  const start = stepsTo(startNode);
  const end = stepsTo(endNode);
  const common = [];
  for (let i = 0; i < start.length - 1 && sameStep(start[i], end[i]); i++) common.push(start[i]);
  return `epubcfi(${base}!/${join(common)},/${join(start.slice(common.length))}:${startOffset},/${join(end.slice(common.length))}:${endOffset})`;
}

// ── Reading another app's position ────────────────────────────────────────────────────

// "epubcfi(/6/8!/4/2/2,/1:0,/1:118)" → { spine, parent, start, end } with each step a
// number and the terminal offset kept. Assertions in [] are skipped (they may hold commas).
export function parseCfi(cfi) {
  const m = /^epubcfi\((.*)\)$/.exec(String(cfi || '').trim());
  if (!m) return null;
  const parts = [''];
  let depth = 0;
  for (let i = 0; i < m[1].length; i++) {
    const ch = m[1][i];
    if (ch === '^') { i++; continue; }
    if (ch === '[') depth++;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === ',') { parts.push(''); continue; }
    if (depth === 0 && ch !== ']') parts[parts.length - 1] += ch;
  }
  const path = (s) => {
    const steps = [];
    let offset = null;
    for (const part of s.split('/').slice(1)) {
      const step = /^(\d+)(?::(\d+))?/.exec(part);
      if (!step) return null;
      steps.push(Number(step[1]));
      if (step[2] !== undefined) offset = Number(step[2]);
    }
    return { steps, offset };
  };
  const [head, ...range] = parts;
  const [baseText, localText = ''] = head.split('!');
  const base = path(baseText);
  if (!base || base.steps.length < 2 || base.steps[1] % 2) return null;
  const parent = path(localText);
  const start = range.length === 2 ? path(range[0]) : null;
  const end = range.length === 2 ? path(range[1]) : null;
  if (!parent || (range.length && (!start || !end)) || (range.length !== 0 && range.length !== 2)) return null;
  return { spine: base.steps[1] / 2 - 1, parent, start, end };
}

// A point from spec steps, starting at the document element: even steps are elements, odd
// ones the run of text between two elements, where the offset counts across that run.
function specPoint(html, steps, offset) {
  let node = html;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step % 2 === 0) {
      node = elementChildren(node)[step / 2 - 1];
      if (!node) return null;
      continue;
    }
    if (i !== steps.length - 1) return null;
    const before = (step - 1) / 2;
    let seen = 0;
    const run = [];
    for (const c of node.children) {
      if (c.nodeType === ELEMENT) { seen++; if (seen > before) break; continue; }
      if (seen === before && c.nodeType === TEXT) run.push(c);
    }
    let left = offset || 0;
    for (const t of run) {
      if (left <= t.data.length) return { node: t, offset: left };
      left -= t.data.length;
    }
    return null;
  }
  // A position on an element: its first text.
  const walk = (n) => (n.nodeType === TEXT ? n : (n.children || []).map(walk).find(Boolean) || null);
  const text = walk(node);
  return text ? { node: text, offset: 0 } : null;
}

function cfiAnchor(book, cfi) {
  const parsed = parseCfi(cfi);
  if (!parsed) return null;
  const chapter = book.chapter(parsed.spine);
  if (!chapter?.html) return null;
  const startSteps = parsed.start ? [...parsed.parent.steps, ...parsed.start.steps] : parsed.parent.steps;
  const start = specPoint(chapter.html, startSteps, parsed.start ? parsed.start.offset : parsed.parent.offset);
  return { spine: parsed.spine, at: start ? flatAt(chapter, start.node, start.offset) : null };
}

// KOReader's XPointer: /body/DocFragment[5]/body/p[1]/text().0, where DocFragment is the
// 1-based spine item and the rest an XPath with 1-based same-name indices.
function xpointerAnchor(book, xpointer) {
  const m = /^\/body\/DocFragment\[(\d+)\](\/.*)?$/.exec(String(xpointer || '').trim());
  if (!m) return null;
  const spine = Number(m[1]) - 1;
  const chapter = book.chapter(spine);
  if (!chapter?.html) return null;
  let node = chapter.html;
  let offset = 0;
  for (const part of (m[2] || '').split('/').slice(1)) {
    const step = /^([\w:.-]+|text\(\))(?:\[(\d+)\])?(?:\.(\d+))?$/.exec(part);
    if (!step) return { spine, at: null };
    const index = Number(step[2] || 1) - 1;
    if (step[1] === 'text()') {
      node = textChildren(node).filter((t) => t.data.trim())[index] || textChildren(node)[index];
    } else {
      const name = localName(step[1]);
      node = elementChildren(node).filter((c) => c.name === name)[index];
    }
    if (!node) return { spine, at: null };
    if (step[3] !== undefined) offset = Number(step[3]);
  }
  if (node.nodeType !== TEXT) {
    const walk = (n) => (n.nodeType === TEXT ? n : (n.children || []).map(walk).find(Boolean) || null);
    node = walk(node);
    offset = 0;
    if (!node) return { spine, at: null };
  }
  return { spine, at: flatAt(chapter, node, offset) };
}

// ── The book ──────────────────────────────────────────────────────────────────────────

// The book's spine as epub.js reads it, with each chapter parsed on first use.
export function openEpub(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size > MAX_EPUB_BYTES) return null;
  const zip = new AdmZip(filePath);
  const entries = zip.getEntries();
  const byName = new Map(entries.map((e) => [e.entryName, e]));
  const byLower = new Map(entries.map((e) => [e.entryName.toLowerCase(), e]));
  const read = (name, max) => {
    const entry = byName.get(name) || byLower.get(String(name).toLowerCase());
    if (!entry || entry.isDirectory || entry.header.size > max) return null;
    return entry.getData().toString('utf8');
  };
  const container = read('META-INF/container.xml', MAX_PACKAGE_BYTES);
  const opfPath = (container && /full-path\s*=\s*["']([^"']+)["']/i.exec(container)?.[1])
    || entries.find((e) => e.entryName.toLowerCase().endsWith('.opf'))?.entryName;
  const opfText = opfPath && read(opfPath, MAX_PACKAGE_BYTES);
  if (!opfText) return null;
  const opf = parseXml(opfText);
  const pkg = elementChildren(opf).find((e) => e.name === 'package');
  if (!pkg) return null;
  const spineNode = elementChildren(pkg).find((e) => e.name === 'spine');
  const manifest = firstElement(pkg, 'manifest');
  if (!spineNode || !manifest) return null;
  const spineNodeIndex = elementChildren(pkg).indexOf(spineNode);
  const opfDir = path.posix.dirname(opfPath);
  const hrefs = new Map(elementChildren(manifest).filter((e) => e.name === 'item').map((e) => {
    let href = String(e.attrs.href || '').split('#')[0];
    try { href = decodeURIComponent(href); } catch { /* keep as written */ }
    return [e.attrs.id, path.posix.normalize(opfDir === '.' ? href : `${opfDir}/${href}`)];
  }));
  const spine = elementChildren(spineNode).filter((e) => e.name === 'itemref').map((ref, index) => ({
    href: hrefs.get(ref.attrs.idref) || null,
    base: `/${(spineNodeIndex + 1) * 2}/${(index + 1) * 2}${ref.attrs.id ? `[${ref.attrs.id}]` : ''}`
  }));

  const chapters = new Map();
  const chapter = (index) => {
    if (!Number.isInteger(index) || index < 0 || index >= spine.length) return null;
    if (!chapters.has(index)) {
      const text = spine[index].href && read(spine[index].href, MAX_CHAPTER_BYTES);
      chapters.set(index, text ? indexChapter(parseXml(text)) : null);
    }
    return chapters.get(index);
  };
  let totals = null;
  // Letters before each chapter and in the whole book, for a highlight's place in the book.
  const offsets = () => {
    if (!totals) {
      const before = [];
      let sum = 0;
      for (let i = 0; i < spine.length; i++) {
        before.push(sum);
        sum += chapter(i)?.flat.length || 0;
      }
      totals = { before, sum };
    }
    return totals;
  };
  return { spine, chapter, offsets };
}

// Every place the text occurs: [{ spine, at }].
function findAll(book, query) {
  const hits = [];
  for (let i = 0; i < book.spine.length && hits.length <= MAX_HITS; i++) {
    const flat = book.chapter(i)?.flat;
    if (!flat) continue;
    for (let at = flat.indexOf(query); at >= 0 && hits.length <= MAX_HITS; at = flat.indexOf(query, at + 1)) hits.push({ spine: i, at });
  }
  return hits;
}

function nearest(hits, at) {
  let best = null;
  for (const h of hits) if (!best || Math.abs(h.at - at) < Math.abs(best.at - at)) best = h;
  return best && Math.abs(best.at - at) <= NEAR ? best : null;
}

// { text, cfi?, xpointer?, chapter? } → { cfi, progress } or { reason: 'noText' | 'notFound' | 'ambiguous' }.
// The other app's position is trusted when the text is found where it points (or close by);
// otherwise the text has to be unique in the book, or in the chapter of that name.
export function placeHighlight(book, { text, cfi, xpointer, chapter: chapterName }) {
  const query = normalizeText(text);
  if (!query) return { reason: 'noText' };
  const anchor = (cfi && cfiAnchor(book, cfi)) || (xpointer && xpointerAnchor(book, xpointer)) || null;
  const hits = findAll(book, query);
  if (!hits.length) return { reason: 'notFound' };

  let hit = null;
  if (anchor) {
    const inChapter = hits.filter((h) => h.spine === anchor.spine);
    hit = anchor.at !== null && anchor.at >= 0 ? nearest(inChapter, anchor.at) : null;
    if (!hit && inChapter.length === 1) [hit] = inChapter;
  }
  if (!hit && hits.length === 1) [hit] = hits;
  if (!hit && chapterName) {
    const name = normalizeText(chapterName);
    const named = hits.filter((h) => book.chapter(h.spine).names.includes(name));
    if (named.length === 1) [hit] = named;
  }
  if (!hit) return { reason: 'ambiguous' };

  const ch = book.chapter(hit.spine);
  const last = hit.at + query.length - 1;
  const startNode = ch.nodes[ch.nodeOf[hit.at]];
  const endNode = ch.nodes[ch.nodeOf[last]];
  const { before, sum } = book.offsets();
  return {
    cfi: rangeCfi(book.spine[hit.spine].base, startNode, ch.rawStart[hit.at], endNode, ch.rawEnd[last]),
    progress: sum ? Math.round(((before[hit.spine] + hit.at) / sum) * 10000) / 100 : 0
  };
}
