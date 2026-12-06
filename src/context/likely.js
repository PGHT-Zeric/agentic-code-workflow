// Likely files for a task: path and content matches weighted by rarity, plus
// working-tree changes, recent commits and past sessions. Deterministic; uses git when present.

import path from 'node:path';
import fs from 'node:fs';
import { listFiles } from '../core/fsx.js';
import { gitOut, inGit, changedFiles } from '../core/git.js';
import { readJournal } from '../memory/journal.js';
import { STOP } from '../memory/search.js';

const SKIP_DIR = /(^|\/)(node_modules|dist|build|target|vendor|\.next|coverage|__pycache__)\//;
const SKIP_FILE = /(\.min\.|\.lock$|-lock\.|\.map$|\.(png|jpe?g|gif|ico|svg|woff2?|ttf|pdf|zip|gz|mp4|mov|exe|dll|bin|so|dylib|class|jar|pyc)$)/i;
const TEST_FILE = /(^|\/)(tests?|__tests__|spec)\/|\.(test|spec)\.|(^|\/)test_/;
const MAX_TERMS = 6;
const MAX_READ = 200 * 1024;
const MAX_SCAN = 3000;

const lines = (text) => (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
const wanted = (f) => !SKIP_DIR.test(f) && !SKIP_FILE.test(f);

/** Search words from free text: camelCase and snake_case split, stop words removed. */
export function searchTerms(text) {
  const spaced = String(text).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  const words = (spaced.match(/[a-z0-9]+/g) ?? []).filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(words)].sort((a, b) => b.length - a.length).slice(0, MAX_TERMS);
}

function candidateFiles(root, useGit) {
  if (!useGit) return listFiles(root).filter(wanted);
  const tracked = gitOut(root, ['ls-files']);
  const fresh = gitOut(root, ['ls-files', '--others', '--exclude-standard']);
  return [...new Set([...lines(tracked), ...lines(fresh)])].filter(wanted);
}

/** Map of file -> number of matching lines for one term. */
function countHits(root, term, files, useGit) {
  const hits = new Map();
  if (useGit) {
    for (const row of lines(gitOut(root, ['grep', '-I', '-i', '-c', '-F', '--untracked', '-e', term]))) {
      const cut = row.lastIndexOf(':');
      hits.set(row.slice(0, cut), Number(row.slice(cut + 1)));
    }
    return hits;
  }
  for (const f of files.slice(0, MAX_SCAN)) {
    try {
      const abs = path.join(root, f);
      if (fs.statSync(abs).size > MAX_READ) continue;
      const n = fs.readFileSync(abs, 'utf8').toLowerCase().split(term).length - 1;
      if (n) hits.set(f, n);
    } catch {
      // unreadable file: skip it
    }
  }
  return hits;
}

function recentFiles(root) {
  const out = gitOut(root, ['log', '-n', '30', '--name-only', '--pretty=format:']);
  return new Set(lines(out));
}

/** Rank files for a task. Returns [{ file, score, why }] best first. */
export function likelyFiles(root, task, { limit = 8 } = {}) {
  const terms = searchTerms(task);
  if (!terms.length) return [];
  const useGit = inGit(root);
  const files = candidateFiles(root, useGit);
  const total = files.length || 1;
  const score = new Map();
  const why = new Map();
  const note = (f, s, text) => {
    score.set(f, (score.get(f) ?? 0) + s);
    why.set(f, [...(why.get(f) ?? []), text]);
  };

  for (const term of terms) {
    const hits = countHits(root, term, files, useGit);
    const inPath = files.filter((f) => f.toLowerCase().includes(term));
    const df = new Set([...hits.keys(), ...inPath]).size;
    const idf = Math.log(1 + total / (1 + df));
    for (const f of inPath) note(f, 3 * idf, `path~${term}`);
    for (const [f, n] of hits) if (wanted(f)) note(f, idf * (1 + Math.log(1 + n)), `${term}x${n}`);
  }

  const changed = new Set(changedFiles(root) ?? []);
  const recent = useGit ? recentFiles(root) : new Set();
  const past = new Set(readJournal(root, 20).flatMap((e) => e.files ?? []));
  for (const f of [...score.keys()]) {
    if (changed.has(f)) note(f, 1.5, 'modified');
    else if (past.has(f)) note(f, 0.7, 'past session');
    else if (recent.has(f)) note(f, 0.5, 'recent');
    if (TEST_FILE.test(f)) score.set(f, score.get(f) * 0.85);
    if (/\.md$/i.test(f)) score.set(f, score.get(f) * 0.7);
  }

  return [...score.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([file, s]) => ({ file, score: Number(s.toFixed(2)), why: why.get(file).slice(0, 4).join(' ') }));
}
