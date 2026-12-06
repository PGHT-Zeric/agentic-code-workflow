// Lines added since the last commit or a base ref (plus whole untracked files), per file.
// Built-in checks look only at these, so existing code is never blamed.

import fs from 'node:fs';
import path from 'node:path';
import { gitOut, inGit } from '../core/git.js';

const MAX_FILE = 1024 * 1024;
const DIFF_ARGS = ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-prefix', '--relative'];

function parseDiff(diff, out) {
  let file = null;
  let line = 0;
  for (const row of diff.split('\n')) {
    if (row.startsWith('+++ ')) {
      const p = row.slice(4).replace(/\r$/, '');
      file = p === '/dev/null' ? null : p;
    } else if (row.startsWith('@@')) {
      line = Number(/\+(\d+)/.exec(row)?.[1] ?? 0);
    } else if (file && row.startsWith('+')) {
      if (!out.has(file)) out.set(file, []);
      out.get(file).push({ line, text: row.slice(1).replace(/\r$/, '') });
      line++;
    }
  }
}

/** Text of a small non-binary file, else null. */
export function readSmall(abs) {
  try {
    if (fs.statSync(abs).size > MAX_FILE) return null;
    const buf = fs.readFileSync(abs);
    return buf.subarray(0, 8000).includes(0) ? null : buf.toString('utf8');
  } catch {
    return null;
  }
}

/** The commit to compare against: HEAD, or the merge base with `base` (for CI on a pull request). */
export function compareRef(root, base) {
  if (!base) return 'HEAD';
  const found = gitOut(root, ['merge-base', 'HEAD', base])?.trim();
  if (!found) throw new Error(`Cannot compare with "${base}": it is unknown or shares no history with HEAD. In CI, fetch the full history (fetch-depth: 0).`);
  return found;
}

/**
 * Map of file -> [{ line, text }] for added lines. Null outside git.
 * Compares with the last commit, or with the merge base with `base` when given.
 */
export function addedLines(root, { base = null } = {}) {
  if (!inGit(root)) return null;
  const out = new Map();
  if (gitOut(root, ['rev-parse', '--verify', 'HEAD']) !== null) {
    parseDiff(gitOut(root, [...DIFF_ARGS, compareRef(root, base)]) ?? '', out);
  } else {
    parseDiff(gitOut(root, [...DIFF_ARGS, '--cached']) ?? '', out);
    parseDiff(gitOut(root, DIFF_ARGS) ?? '', out);
  }
  for (const file of (gitOut(root, ['ls-files', '-o', '--exclude-standard']) ?? '').split('\n').filter(Boolean)) {
    const text = readSmall(path.join(root, file));
    if (text !== null) out.set(file, text.split(/\r?\n/).map((t, i) => ({ line: i + 1, text: t })));
  }
  return out;
}
