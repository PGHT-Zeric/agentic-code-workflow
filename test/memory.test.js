import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseSections, typeOf, parseFrontmatter } from '../src/memory/sections.js';
import { tokenize, buildIndex, searchIndex, stem } from '../src/memory/search.js';
import { addEntry, writeHandoff, readActive, loadSections, searchMem, findSection } from '../src/memory/store.js';
import { appendJournal, readJournal } from '../src/memory/journal.js';
import { tempDir, write, read } from './support.js';

const NOTE = `---
title: Auth notes
type: note
tags: [auth, jwt]
updated: 2026-01-02
---

Intro text.

# Top
## Token refresh
We refresh in src/auth/refresh.js.
\`\`\`md
# not a heading
\`\`\`
## Token refresh
second one
`;

test('parseSections: front matter, fences, duplicate slugs, line numbers', () => {
  const s = parseSections(NOTE, 'mem/notes/auth.md');
  assert.deepEqual(s.map((x) => x.heading), ['Auth notes', 'Top', 'Token refresh', 'Token refresh']);
  assert.deepEqual(s.map((x) => x.slug), ['auth-notes', 'top', 'token-refresh', 'token-refresh-2']);
  assert.equal(s[0].level, 0);
  assert.equal(s[0].type, 'note');
  assert.deepEqual(s[0].tags, ['auth', 'jwt']);
  assert.equal(s[0].updated, '2026-01-02');
  assert.match(s[2].body, /# not a heading/);
  const lines = NOTE.split('\n');
  assert.equal(lines[s[2].line - 1], '## Token refresh');
});

test('typeOf follows file conventions and front matter', () => {
  assert.equal(typeOf('mem/GOTCHAS.md'), 'gotcha');
  assert.equal(typeOf('mem/KEY_DECISIONS.md'), 'decision');
  assert.equal(typeOf('docs/adr/0001-x.md'), 'decision');
  assert.equal(typeOf('mem/ACTIVE_CONTEXT.md'), 'active');
  assert.equal(typeOf('mem/notes/a.md'), 'note');
  assert.equal(typeOf('docs/guide.md'), 'doc');
  assert.equal(typeOf('docs/guide.md', { type: 'runbook' }), 'runbook');
  assert.deepEqual(parseFrontmatter('no front matter').meta, {});
});

test('decision headings carry their date', () => {
  const s = parseSections('## 2026-03-04 Use SQLite\nbody', 'mem/KEY_DECISIONS.md');
  assert.equal(s[0].updated, '2026-03-04');
});

test('tokenize splits camelCase and snake_case, stems, drops stop words', () => {
  assert.deepEqual(tokenize('parseConfig and the load_files'), ['parse', 'config', 'load', 'file']);
  assert.equal(stem('failing'), 'fail');
  assert.equal(stem('files'), 'file');
  assert.equal(stem('policies'), 'policy');
});

function fixture() {
  const root = tempDir();
  write(path.join(root, '.aca', 'config.json'), JSON.stringify({ project: { name: 'demo', kind: 'brownfield' } }));
  write(path.join(root, 'mem', 'GOTCHAS.md'), '# Gotchas\n\n## Windows cmd shims fail\nspawn of npm.cmd needs cmd.exe and quoting.\n\n## Date parsing\nUse ISO strings only.\n');
  write(path.join(root, 'mem', 'KEY_DECISIONS.md'), '# Decisions\n\n## 2026-01-01 Use SQLite for storage\nOne file database, no server.\n\n## 2026-02-01 Adopt parseConfig helper\nShared config parsing.\n');
  write(path.join(root, 'docs', 'guide.md'), '# Guide\n\nHow to run the app. Windows users see gotchas.\n');
  return root;
}

test('search ranks the right section first and respects type filters', () => {
  const root = fixture();
  const cfg = { memory: { paths: ['mem', 'docs'] } };
  assert.equal(searchMem(root, cfg, 'windows spawn npm')[0].section.id, 'mem/GOTCHAS.md#windows-cmd-shims-fail');
  assert.equal(searchMem(root, cfg, 'database storage sqlite')[0].section.slug, '2026-01-01-use-sqlite-for-storage');
  assert.equal(searchMem(root, cfg, 'parse config')[0].section.type, 'decision');
  const onlyDocs = searchMem(root, cfg, 'windows', { type: 'doc' });
  assert.ok(onlyDocs.length && onlyDocs.every((h) => h.section.type === 'doc'));
  assert.deepEqual(searchMem(root, cfg, 'zzzz nothing'), []);
  assert.deepEqual(searchMem(root, cfg, 'the and of'), []);
});

test('search results include a snippet that shows the match', () => {
  const root = fixture();
  const hit = searchMem(root, { memory: { paths: ['mem'] } }, 'quoting')[0];
  assert.match(hit.snippet, /quoting/);
  assert.ok(hit.snippet.length <= 110);
});

test('findSection resolves ids, slugs and fragments; ambiguity is explained', () => {
  const root = fixture();
  const sections = loadSections(root, { memory: { paths: ['mem', 'docs'] } });
  assert.equal(findSection(sections, 'mem/GOTCHAS.md#date-parsing').heading, 'Date parsing');
  assert.equal(findSection(sections, 'date-parsing').heading, 'Date parsing');
  assert.equal(findSection(sections, 'sqlite').type, 'decision');
  assert.throws(() => findSection(sections, 'nonexistent-thing'), /No memory section/);
  assert.throws(() => findSection(sections, 'md#'), /ambiguous/);
});

test('addEntry: gotcha, decision with date, note with front matter', () => {
  const root = fixture();
  const g = addEntry(root, { type: 'gotcha', title: 'Port 3000 busy', body: 'Kill the old dev server.' });
  assert.equal(g.id, 'mem/GOTCHAS.md#port-3000-busy');
  const d = addEntry(root, { type: 'decision', title: 'Use Fastify', body: 'Faster than Express here.' });
  assert.match(d.id, /^mem\/KEY_DECISIONS\.md#\d{4}-\d{2}-\d{2}-use-fastify$/);
  const n = addEntry(root, { type: 'note', title: 'Release steps', body: '1. tag\n2. push', tags: ['release'] });
  assert.equal(n.file, 'mem/notes/release-steps.md');
  assert.match(read(path.join(root, n.file)), /^---\ntitle: Release steps\ntype: note\ntags: \[release\]\n/);
  assert.equal(searchMem(root, { memory: { paths: ['mem'] } }, 'port busy dev server')[0].section.id, g.id);
});

test('addEntry refuses duplicates and empty input; force replaces only that section', () => {
  const root = fixture();
  assert.throws(() => addEntry(root, { type: 'gotcha', title: 'Date Parsing!', body: 'x' }), /already exists/);
  assert.throws(() => addEntry(root, { type: 'gotcha', title: '', body: 'x' }), /title/);
  assert.throws(() => addEntry(root, { type: 'gotcha', title: 'A', body: ' ' }), /body/);
  assert.throws(() => addEntry(root, { type: 'bogus', title: 'A', body: 'x' }), /type must be/);
  const res = addEntry(root, { type: 'gotcha', title: 'Date parsing', body: 'Always UTC.', force: true });
  assert.equal(res.replaced, true);
  const text = read(path.join(root, 'mem', 'GOTCHAS.md'));
  assert.match(text, /Always UTC\./);
  assert.doesNotMatch(text, /ISO strings/);
  assert.match(text, /Windows cmd shims fail/);
});

test('addEntry keeps CRLF files consistent', () => {
  const root = tempDir();
  write(path.join(root, 'mem', 'GOTCHAS.md'), '# Gotchas\r\n\r\n## A\r\nbody\r\n');
  addEntry(root, { type: 'gotcha', title: 'B', body: 'line1\nline2' });
  const text = read(path.join(root, 'mem', 'GOTCHAS.md'));
  assert.ok(!/[^\r]\n/.test(text), 'no bare LF');
});

test('handoff updates only the given sections and stamps the date', () => {
  const root = tempDir();
  write(path.join(root, 'mem', 'ACTIVE_CONTEXT.md'), '# Active context\n\nUpdated: 2020-01-01\n\n## Task\n(none yet)\n\n## Status\nold status\n\n## Next\n\n## Blockers\n');
  writeHandoff(root, { task: 'Build login', next: 'Write tests' });
  const text = read(path.join(root, 'mem', 'ACTIVE_CONTEXT.md'));
  assert.match(text, /Updated: \d{4}-\d{2}-\d{2}/);
  assert.doesNotMatch(text, /2020-01-01/);
  assert.match(text, /## Status\nold status/);
  assert.deepEqual(readActive(root), { task: 'Build login', next: 'Write tests', blockers: '' });
  writeHandoff(root, { blockers: 'Waiting on API key' });
  assert.equal(readActive(root).blockers, 'Waiting on API key');
  assert.equal(readActive(root).task, 'Build login');
});

test('handoff creates the file and missing sections; placeholder task reads as empty', () => {
  const root = tempDir();
  assert.equal(readActive(root), null);
  writeHandoff(root, { status: 'started' });
  assert.match(read(path.join(root, 'mem', 'ACTIVE_CONTEXT.md')), /## Status\n\nstarted\n/);
  write(path.join(root, 'mem', 'ACTIVE_CONTEXT.md'), '# A\n\n## Task\n(none yet)\n');
  assert.equal(readActive(root).task, '');
});

test('journal appends, returns the newest entries, skips corrupt lines, and trims', () => {
  const root = tempDir();
  for (let i = 0; i < 3; i++) appendJournal(root, { n: i });
  fs.appendFileSync(path.join(root, '.aca', 'state', 'journal.jsonl'), '{torn\n');
  appendJournal(root, { n: 3 });
  assert.deepEqual(readJournal(root, 2).map((e) => e.n), [3]);
  assert.deepEqual(readJournal(root, 10).map((e) => e.n), [0, 1, 2, 3]);
  for (let i = 0; i < 520; i++) appendJournal(root, { n: i });
  assert.ok(fs.readFileSync(path.join(root, '.aca', 'state', 'journal.jsonl'), 'utf8').split('\n').length < 400);
});

test('buildIndex handles an empty corpus', () => {
  const idx = buildIndex([]);
  assert.deepEqual(searchIndex(idx, [], 'anything'), []);
});
