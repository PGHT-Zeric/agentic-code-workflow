import path from 'node:path';
import { isFile } from './fsx.js';
import { gitRoot } from './git.js';

/** Walk up from `start` until `test(dir)` is true. */
export function findUp(start, test) {
  let dir = path.resolve(start);
  for (;;) {
    if (test(dir)) return dir;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** Nearest folder that already has `.aca/config.json`. */
export function findAcaRoot(start) {
  return findUp(start, (d) => isFile(path.join(d, '.aca', 'config.json')));
}

/** aca root, else git root, else `start` itself. */
export function findProject(start) {
  return findAcaRoot(start) ?? gitRoot(start) ?? path.resolve(start);
}
