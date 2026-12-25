#!/usr/bin/env node
// Builds the GitHub wiki from docs/, so the wiki is never a second copy that drifts.
//
//   node scripts/build-wiki.mjs <wiki-dir>   write the pages into a checkout of the wiki repo
//   node scripts/build-wiki.mjs --check      only check that every link resolves
//
// docs/ stays the one place to edit. The Wiki workflow runs this on every push to main
// that touches the docs and pushes the result to the wiki; pages edited in the wiki
// itself are overwritten. The page list, names and sidebar groups are below; a new doc
// that isn't listed still gets a page, under "More".
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = process.env.GITHUB_REPOSITORY || 'OddOmens/Plinthio';
const branch = 'main';
const blobUrl = (p) => `https://github.com/${repo}/blob/${branch}/${p}`;
const treeUrl = (p) => `https://github.com/${repo}/tree/${branch}/${p}`;
const editUrl = (p) => `https://github.com/${repo}/edit/${branch}/${p}`;
const rawUrl = (p) => `https://raw.githubusercontent.com/${repo}/${branch}/${p}`;

// Sidebar groups, in order. `name` is the wiki page name, so it's also the page's address
// and title (hyphens show as spaces) — renaming one breaks links people have saved.
const GROUPS = [
  ['Get started', [
    ['docs/server-app.md', 'Plinthio-Server-App'],
    ['docs/setup.md', 'Setup'],
    ['docs/configuration.md', 'Configuration'],
  ]],
  ['Using Plinthio', [
    ['docs/libraries.md', 'Libraries'],
    ['docs/reading-and-listening.md', 'Reading-and-Listening'],
    ['docs/video.md', 'Movies-and-Shows'],
    ['docs/live-tv.md', 'Live-TV'],
    ['docs/together.md', 'Together'],
    ['docs/sync-apps.md', 'Reading-Apps'],
  ]],
  ['Running a server', [
    ['docs/accounts-and-access.md', 'Accounts-and-Access'],
    ['docs/remote-access.md', 'Away-from-Home'],
    ['docs/administration.md', 'Administration'],
  ]],
  ['When something goes wrong', [
    ['docs/troubleshooting.md', 'Troubleshooting'],
    ['docs/error-codes.md', 'Error-Codes'],
  ]],
  ['For developers', [
    ['docs/api.md', 'API'],
    ['docs/architecture.md', 'Architecture'],
    ['docs/translating.md', 'Translating'],
    ['RELEASING.md', 'Releasing'],
  ]],
  ['Releases', [
    ['CHANGELOG.md', 'Changelog'],
    ['docs/release-records', 'Release-Records'],
  ]],
];

const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));
const firstHeading = (md) => (md.match(/^# (.+)$/m) || [])[1]?.trim();

// Titles and one-line descriptions come from the table in docs/README.md, so the wiki's
// home page says what the docs index says.
const blurbs = new Map();
for (const m of read('docs/README.md').matchAll(/^\| \[([^\]]+)\]\(([^)]+)\) \| (.+?) \|$/gm)) {
  blurbs.set(path.posix.join('docs', m[2]).replace(/\/$/, ''), { title: m[1], covers: m[3] });
}

// source path -> { name, title, group }
const pages = new Map();
for (const [group, list] of GROUPS) {
  for (const [src, name] of list) {
    if (!exists(src)) continue; // a doc was removed; drop its page rather than fail
    pages.set(src, { name, group });
  }
}
for (const file of fs.readdirSync(path.join(root, 'docs')).sort()) {
  const src = `docs/${file}`;
  if (!file.endsWith('.md') || file === 'README.md' || pages.has(src)) continue;
  const title = firstHeading(read(src)) || file.replace(/\.md$/, '');
  pages.set(src, { name: title.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, ''), group: 'More' });
}
const records = fs.readdirSync(path.join(root, 'docs/release-records'))
  .filter((f) => /^v\d+\.\d+\.\d+.*\.md$/.test(f))
  .sort((a, b) => cmpVersion(b, a));
for (const f of records) {
  pages.set(`docs/release-records/${f}`, { name: `Release-${f.replace(/\.md$/, '')}`, group: null });
}
for (const [src, page] of pages) {
  page.title = blurbs.get(src)?.title
    || (src === 'CHANGELOG.md' ? 'Changelog' : null)
    || (src === 'docs/release-records' ? 'Release records' : null)
    || (src.endsWith('.md') ? firstHeading(read(src)) : null)
    || page.name.replace(/-/g, ' ');
}

function cmpVersion(a, b) {
  const pa = a.match(/\d+/g).map(Number);
  const pb = b.match(/\d+/g).map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

// GitHub's heading anchors: lowercase, punctuation dropped, spaces to hyphens, repeats
// numbered. Used to check that links into a page point at a heading that's really there.
function anchorsOf(md) {
  const seen = new Map();
  const out = new Set();
  for (const line of stripCode(md).split('\n')) {
    const m = line.match(/^#{1,6} (.+?)\s*#*$/);
    if (!m) continue;
    const base = m[1].replace(/<[^>]+>/g, '').replace(/[`*_]|\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase().trim().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-');
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  return out;
}
const stripCode = (md) => md.replace(/^(```|~~~)[\s\S]*?^\1/gm, '');
const anchorCache = new Map();
const anchorsFor = (src) => {
  if (!anchorCache.has(src)) anchorCache.set(src, src.endsWith('.md') ? anchorsOf(read(src)) : null);
  return anchorCache.get(src);
};

const problems = [];

// Points one link from `fromSrc` at the right place in the wiki: another wiki page if the
// target is one, the file on GitHub if it's anything else in the repo.
function rewrite(target, fromSrc) {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target)) return target;
  const [rawPath, anchor] = target.split('#');
  if (!rawPath) {
    const a = anchorsFor(fromSrc);
    if (a && !a.has(anchor)) problems.push(`${fromSrc}: #${anchor} isn't a heading on this page`);
    return target;
  }
  const rel = path.posix.normalize(path.posix.join(path.posix.dirname(fromSrc), rawPath)).replace(/\/$/, '');
  if (rel.startsWith('..') || !exists(rel)) {
    problems.push(`${fromSrc}: ${target} doesn't exist`);
    return target;
  }
  const page = pages.get(rel);
  if (page) {
    if (anchor) {
      const a = anchorsFor(rel);
      if (a && !a.has(anchor)) problems.push(`${fromSrc}: ${target} — no such heading in ${rel}`);
    }
    return page.name + (anchor ? `#${anchor}` : '');
  }
  const isDir = fs.statSync(path.join(root, rel)).isDirectory();
  return (isDir ? treeUrl(rel) : blobUrl(rel)) + (anchor ? `#${anchor}` : '');
}

// Rewrites the links in a page, leaving code blocks and inline code alone.
function rewriteLinks(md, fromSrc) {
  return md.split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)$)/m).map((part, i) => {
    if (i % 2) return part;
    return part.split(/(`[^`\n]*`)/).map((bit, j) => {
      if (j % 2) return bit;
      return bit
        .replace(/(!?\[[^\]]*\])\(([^)\s]+)(\s+"[^"]*")?\)/g, (all, text, target, title = '') => {
          const out = text.startsWith('!') && !/^[a-z]+:/i.test(target)
            ? rawUrl(path.posix.normalize(path.posix.join(path.posix.dirname(fromSrc), target)))
            : rewrite(target, fromSrc);
          return `${text}(${out}${title})`;
        })
        .replace(/(<img[^>]*\ssrc=")([^"]+)(")/g, (all, a, src, b) =>
          /^[a-z]+:/i.test(src) ? all
            : a + rawUrl(path.posix.normalize(path.posix.join(path.posix.dirname(fromSrc), src))) + b);
    }).join('');
  }).join('');
}

const sourceNote = (src) =>
  `\n\n---\n\n<sub>This page is built from [\`${src}\`](${blobUrl(src)}) in the repository. ` +
  `To fix or add something, [edit it there](${editUrl(src)}); changes made in the wiki are overwritten.</sub>\n`;

// A page: the doc without its own top heading (the wiki shows the page name as the title),
// with links pointed at wiki pages, and a note saying where to edit it.
function buildPage(src) {
  const body = read(src).replace(/^﻿?# .+\n+/, '');
  return rewriteLinks(body, src).trimEnd() + sourceNote(src);
}

function link(src) {
  const p = pages.get(src);
  return `[${p.title}](${p.name})`;
}

function buildRecords() {
  const lines = [
    'What went into each release and why, newest first. The short version of every change is in the [Changelog](Changelog).',
    '',
    '| Release | Summary |',
    '| --- | --- |',
  ];
  for (const f of records) {
    const src = `docs/release-records/${f}`;
    const md = read(src).replace(/^# .+\n+/, '');
    const firstPara = (md.split(/\n\s*\n/)[0] || '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|');
    const summary = firstPara.length > 220 ? `${firstPara.slice(0, 217).replace(/\s+\S*$/, '')}…` : firstPara;
    lines.push(`| [${f.replace(/\.md$/, '')}](${pages.get(src).name}) | ${rewriteLinks(summary, src)} |`);
  }
  return lines.join('\n') + sourceNote('docs/release-records');
}

function buildHome() {
  const intro = read('docs/README.md').replace(/^# .+\n+/, '').split(/\n\s*\n/)[0];
  const latest = records[0]?.replace(/\.md$/, '');
  const shots = ['home', 'movie', 'comic-reader', 'phone-home']
    .filter((s) => exists(`docs/screenshots/${s}.webp`));
  const L = (src) => link(src);
  const out = [
    `<p align="center"><img src="${rawUrl('frontend/public/icons/logo.svg')}" alt="Plinthio logo" width="96" /></p>`,
    '',
    `<p align="center"><b>${intro.replace(/\s*\n\s*/g, ' ')}</b></p>`,
    '',
    `<p align="center"><a href="https://github.com/${repo}/releases/latest">Latest release${latest ? ` (${latest})` : ''}</a> · ` +
      `<a href="https://github.com/${repo}#readme">README</a> · ` +
      `<a href="https://github.com/${repo}/issues/new/choose">Report a problem</a> · ` +
      `<a href="https://github.com/${repo}/security/policy">Security</a></p>`,
    '',
  ];
  if (shots.length) {
    out.push('<table><tr>' + shots.map((s) =>
      `<td width="${Math.floor(100 / shots.length)}%"><img src="${rawUrl(`docs/screenshots/${s}.webp`)}" alt="" /></td>`).join('') + '</tr></table>', '');
  }
  out.push(
    '## Where to start',
    '',
    `- **Trying it on a Mac or Windows PC?** Install the ${L('docs/server-app.md')}: no Docker, no command line.`,
    `- **Running it on a server or NAS?** Follow ${L('docs/setup.md')}, then add your folders in ${L('docs/libraries.md')}.`,
    `- **Sharing it with family or friends?** See ${L('docs/accounts-and-access.md')} and ${L('docs/remote-access.md')}.`,
    `- **Reading on a Kobo, KOReader or Mihon?** ${L('docs/sync-apps.md')} covers setup and what syncs.`,
    `- **Something not working?** Start with ${L('docs/troubleshooting.md')}, or look up a P### code in ${L('docs/error-codes.md')}.`,
    `- **Writing a script or contributing?** The ${L('docs/api.md')} and ${L('docs/architecture.md')} pages are for you.`,
    '',
    '## Every page',
    '',
  );
  for (const [group, list] of groupedPages()) {
    out.push(`### ${group}`, '', '| Page | Covers |', '| --- | --- |');
    for (const src of list) {
      const covers = blurbs.get(src)?.covers;
      const desc = covers ? rewriteLinks(covers, 'docs/README.md')
        : src === 'CHANGELOG.md' ? 'Every change, version by version'
        : src === 'RELEASING.md' ? 'Versioning and cutting a release'
        : '';
      out.push(`| ${L(src)} | ${desc} |`);
    }
    out.push('');
  }
  return out.join('\n').trimEnd() + sourceNote('docs/README.md');
}

function groupedPages() {
  const order = [...GROUPS.map(([g]) => g), 'More'];
  const by = new Map(order.map((g) => [g, []]));
  for (const [src, p] of pages) if (p.group) by.get(p.group).push(src);
  return [...by].filter(([, list]) => list.length);
}

function buildSidebar() {
  const out = ['**[Home](Home)**', ''];
  for (const [group, list] of groupedPages()) {
    out.push(`**${group}**`, '');
    for (const src of list) out.push(`- ${link(src)}`);
    out.push('');
  }
  return out.join('\n').trimEnd() + '\n';
}

const footer = () =>
  `Plinthio's wiki is built from [docs/](${treeUrl('docs')}) on every change. ` +
  `Spotted a mistake? [Open an issue](https://github.com/${repo}/issues/new/choose) or edit the page's source file.\n`;

// Everything the wiki will hold, as filename -> contents.
const files = new Map([
  ['Home.md', buildHome()],
  ['_Sidebar.md', buildSidebar()],
  ['_Footer.md', footer()],
]);
for (const [src, p] of pages) {
  files.set(`${p.name}.md`, src === 'docs/release-records' ? buildRecords() : buildPage(src));
}

if (problems.length) {
  console.error(`Broken links in the docs (${problems.length}):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}

const outDir = process.argv[2];
if (!outDir || outDir === '--check') {
  console.log(`Wiki OK: ${files.size} pages, every link resolves.`);
  process.exit(0);
}

// Replace the wiki's pages wholesale, so a page removed from docs/ leaves the wiki too.
// Only top-level Markdown is touched; the wiki's .git folder is left alone.
fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith('.md') && !files.has(f)) fs.rmSync(path.join(outDir, f));
}
for (const [f, text] of files) fs.writeFileSync(path.join(outDir, f), text);
console.log(`Wrote ${files.size} wiki pages to ${outDir}`);
