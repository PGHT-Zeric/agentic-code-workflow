// Per-project session state under .aca/state/ (never committed).

import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { readJson, writeJson, fileHash, listFiles } from '../core/fsx.js';
import { gitOut, inGit } from '../core/git.js';

export const stateDir = (root) => path.join(root, '.aca', 'state');

/** Read a state file. A missing or corrupt file reads as `fallback`. */
export function readState(root, name, fallback = null) {
  try {
    return readJson(path.join(stateDir(root), `${name}.json`), fallback);
  } catch {
    return fallback;
  }
}

export function writeState(root, name, value) {
  writeJson(path.join(stateDir(root), `${name}.json`), value);
}

const IGNORED = /^(\.aca\/state\/|mem\/)/;
const MAX_HASH_BYTES = 5 * 1024 * 1024;
const lines = (text) => (text ?? '').split('\n').filter(Boolean);

/** Git's own blob hash of a working file, so committed and uncommitted copies agree. */
function blobSha(abs) {
  try {
    const st = fs.statSync(abs);
    if (st.isDirectory()) return undefined;
    if (st.size > MAX_HASH_BYTES) return `big:${st.size}:${Math.floor(st.mtimeMs)}`;
    const buf = fs.readFileSync(abs);
    return crypto.createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
  } catch {
    return null;
  }
}

function statFingerprint(root, files) {
  const rows = files.filter((f) => !IGNORED.test(f)).map((f) => {
    try {
      const st = fs.statSync(path.join(root, f));
      return `${f}\0${st.size}:${Math.floor(st.mtimeMs)}`;
    } catch {
      return `${f}\0gone`;
    }
  });
  return fileHash(rows.sort().join('\n'));
}

/**
 * Content fingerprint of the working tree (ignores .aca/state and mem/).
 * Same files, same hash, whether or not they are committed. Outside git there is no content
 * to ask for, so the tree is listed (vendor and build folders skipped, at most 20,000 files)
 * and compared by size and modified time.
 */
export function fingerprint(root, listed = null) {
  if (!inGit(root)) return statFingerprint(root, listed ?? listFiles(root));
  const entries = new Map();
  for (const row of lines(gitOut(root, ['ls-files', '-s']))) {
    const tab = row.indexOf('\t');
    entries.set(row.slice(tab + 1), row.slice(0, tab).split(' ')[1]);
  }
  const override = (files, missing) => {
    for (const f of files) {
      const sha = blobSha(path.join(root, f));
      if (sha !== undefined) entries.set(f, sha ?? missing);
    }
  };
  override(lines(gitOut(root, ['ls-files', '-m'])), 'deleted');
  override(lines(gitOut(root, ['ls-files', '-d'])), 'deleted');
  override(lines(gitOut(root, ['ls-files', '-o', '--exclude-standard'])), 'gone');
  const rows = [...entries].filter(([f]) => !IGNORED.test(f)).map(([f, h]) => `${f}\0${h}`).sort();
  return fileHash(rows.join('\n'));
}
