// Read and write project memory (Markdown under mem/ and docs/).

import fs from 'node:fs';
import path from 'node:path';
import { readText, writeAtomic, listFiles, isDir } from '../core/fsx.js';
import { UsageError } from '../core/args.js';
import { parseSections, slugify } from './sections.js';
import { buildIndex, searchIndex } from './search.js';

const today = () => new Date().toISOString().slice(0, 10);
const ACTIVE = 'mem/ACTIVE_CONTEXT.md';
const TARGETS = { gotcha: 'mem/GOTCHAS.md', decision: 'mem/KEY_DECISIONS.md' };
const HEADERS = { gotcha: '# Gotchas\n', decision: '# Key decisions\n' };
const HANDOFF = { task: 'Task', status: 'Status', next: 'Next', blockers: 'Blockers' };
const normTitle = (h) => h.replace(/^\d{4}-\d{2}-\d{2}\s+/, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Markdown files that count as memory, relative to the project root. */
export function memFiles(root, cfg) {
  const dirs = cfg?.memory?.paths ?? ['mem', 'docs'];
  return dirs.flatMap((d) => (isDir(path.join(root, d))
    ? listFiles(path.join(root, d)).filter((f) => /\.md$/i.test(f)).map((f) => `${d}/${f}`)
    : []));
}

export function loadSections(root, cfg) {
  const out = [];
  for (const file of memFiles(root, cfg)) {
    const abs = path.join(root, file);
    const text = readText(abs);
    if (text === null) continue;
    const mtime = fs.statSync(abs).mtime.toISOString().slice(0, 10);
    for (const s of parseSections(text, file)) out.push({ ...s, updated: s.updated ?? mtime });
  }
  return out;
}

export function searchMem(root, cfg, query, opts) {
  const sections = loadSections(root, cfg);
  return searchIndex(buildIndex(sections), sections, query, opts);
}

/** Resolve an id, a slug, or a unique fragment to one section. */
export function findSection(sections, ref) {
  const want = ref.trim().toLowerCase();
  const exact = sections.find((s) => s.id.toLowerCase() === want);
  if (exact) return exact;
  const bySlug = sections.filter((s) => s.slug === want);
  const pool = bySlug.length ? bySlug : sections.filter((s) => s.id.toLowerCase().includes(want));
  if (pool.length === 1) return pool[0];
  if (pool.length > 1) throw new UsageError(`"${ref}" is ambiguous. Use the full id:\n${pool.slice(0, 5).map((s) => `  ${s.id}`).join('\n')}`);
  throw new UsageError(`No memory section "${ref}". Try: aca mem search "<words>"`);
}

function appendSection(text, heading, body) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const base = text.endsWith('\n') ? text : `${text}${eol}`;
  return `${base}${eol}## ${heading}${eol}${eol}${body.trim().replace(/\r?\n/g, eol)}${eol}`;
}

function replaceBody(text, section, all, body) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const next = all.find((s) => s.line > section.line);
  const end = next ? next.line - 1 : lines.length;
  return [...lines.slice(0, section.line), '', ...body.trim().split(/\r?\n/), '', ...lines.slice(end)].join(eol);
}

function addNote(root, { title, body, tags, force }) {
  const slug = slugify(title);
  const rel = `mem/notes/${slug}.md`;
  const abs = path.join(root, rel);
  if (fs.existsSync(abs) && !force) throw new UsageError(`${rel} already exists. Use --force to replace it.`);
  const tagLine = tags.length ? `tags: [${tags.join(', ')}]\n` : '';
  writeAtomic(abs, `---\ntitle: ${title}\ntype: note\n${tagLine}updated: ${today()}\n---\n\n# ${title}\n\n${body.trim()}\n`);
  return { id: `${rel}#${slug}`, file: rel, created: true, replaced: false };
}

/**
 * Add a gotcha, decision or note. Refuses duplicates unless `force`.
 * Returns { id, file, created, replaced }.
 */
export function addEntry(root, { type, title, body, tags = [], force = false }) {
  if (!['gotcha', 'decision', 'note'].includes(type)) throw new UsageError('type must be gotcha, decision or note');
  if (!title?.trim()) throw new UsageError('A title is required');
  if (!body?.trim()) throw new UsageError('A body is required (--body "<text>" or --body - to read stdin)');
  if (type === 'note') return addNote(root, { title: title.trim(), body, tags, force });

  const rel = TARGETS[type];
  const abs = path.join(root, rel);
  const text = readText(abs) ?? HEADERS[type];
  const all = parseSections(text, rel);
  const dup = all.find((s) => normTitle(s.heading) === normTitle(title));
  if (dup && !force) throw new UsageError(`"${dup.heading}" already exists in ${rel}. Use --force to replace it, or pick a new title.`);
  const heading = type === 'decision' ? `${today()} ${title.trim()}` : title.trim();
  writeAtomic(abs, dup ? replaceBody(text, dup, all, body) : appendSection(text, heading, body));
  return { id: dup ? dup.id : `${rel}#${slugify(heading)}`, file: rel, created: !dup, replaced: Boolean(dup) };
}

function setSection(text, name, body) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const all = parseSections(text, ACTIVE);
  const i = all.findIndex((s) => s.level === 2 && s.heading.toLowerCase() === name.toLowerCase());
  const block = ['', ...(body.trim() ? body.trim().split(/\r?\n/) : []), ''];
  if (i === -1) {
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
    return [...lines, '', `## ${name}`, ...block].join(eol);
  }
  const end = all[i + 1] ? all[i + 1].line - 1 : lines.length;
  return [...lines.slice(0, all[i].line), ...block, ...lines.slice(end)].join(eol);
}

function stampUpdated(text) {
  if (/^Updated:.*$/m.test(text)) return text.replace(/^Updated:.*$/m, `Updated: ${today()}`);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const [first, ...rest] = text.split(/\r?\n/);
  return [first, '', `Updated: ${today()}`, ...rest].join(eol);
}

/** Update Task/Status/Next/Blockers in mem/ACTIVE_CONTEXT.md. Only given fields change. */
export function writeHandoff(root, fields) {
  const abs = path.join(root, ACTIVE);
  let text = readText(abs) ?? `# Active context\n\nUpdated: ${today()}\n`;
  for (const [key, name] of Object.entries(HANDOFF)) {
    if (fields[key] != null) text = setSection(text, name, fields[key]);
  }
  writeAtomic(abs, stampUpdated(text));
  return ACTIVE;
}

/** Task / Next / Blockers lines from ACTIVE_CONTEXT.md, ignoring placeholders. */
export function readActive(root) {
  const text = readText(path.join(root, ACTIVE));
  if (text === null) return null;
  const first = (name) => {
    const s = parseSections(text, ACTIVE).find((x) => x.level === 2 && x.heading.toLowerCase() === name);
    const line = s?.body.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
    return /^\(none/i.test(line) ? '' : line.replace(/^[-*]\s*/, '');
  };
  return { task: first('task'), next: first('next'), blockers: first('blockers') };
}
