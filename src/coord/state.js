// What agents know about each other: small JSON files under .aca/state/coord/ (never committed).
//   claims/<key>.json    the agent session that is editing a file
//   waits/<session>.json a session held back by someone else's claim
//   sessions/<id>.json   the task a session says it is working on (set by `aca task start --session`)
//   locks/<key>/         short critical sections (see core/lockdir.js)
// A missing or damaged file reads as "nothing here": the guard must never fail because of its own bookkeeping.

import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from '../core/fsx.js';
import { stateDir } from '../gate/state.js';

export const coordDir = (root) => path.join(stateDir(root), 'coord');
export const entryPath = (root, kind, name) => path.join(coordDir(root), kind, `${name}.json`);

/** One entry, or null when it is missing or damaged. */
export function readEntry(file) {
  try {
    return readJson(file, null);
  } catch {
    return null;
  }
}

export const saveEntry = (file, value) => writeJson(file, value);

export function dropEntry(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // held open for a moment by another process: it is dropped on the next pass
  }
}

/** Every readable entry of one kind, each with `source`: the path of the file it was read from. */
export function listEntries(root, kind) {
  const dir = path.join(coordDir(root), kind);
  let names;
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.json'));
  } catch {
    return [];
  }
  return names.flatMap((n) => {
    const file = path.join(dir, n);
    const data = readEntry(file);
    return data && typeof data === 'object' ? [{ ...data, source: file }] : [];
  });
}
