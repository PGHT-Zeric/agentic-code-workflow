// Local, per-machine session log (.aca/state/journal.jsonl). Never committed.

import fs from 'node:fs';
import path from 'node:path';

const KEEP = 300;
const LIMIT = 500;
const journalFile = (root) => path.join(root, '.aca', 'state', 'journal.jsonl');

function readLines(file) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

export function appendJournal(root, entry) {
  const file = journalFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  const lines = readLines(file);
  if (lines.length > LIMIT) fs.writeFileSync(file, `${lines.slice(-KEEP).join('\n')}\n`);
}

/** Newest entries last. Corrupt lines are skipped. */
export function readJournal(root, n = 10) {
  const out = [];
  for (const line of readLines(journalFile(root)).slice(-n)) {
    try {
      out.push(JSON.parse(line));
    } catch {
      // a torn write: ignore the line
    }
  }
  return out;
}
