// mem/archive/: memory moved out of the files agents read often, word for word. It stays in the search index
// (`aca mem search` finds it), so nothing is lost, it just stops costing tokens on every read.

import fs from 'node:fs';
import path from 'node:path';
import { readText } from '../core/fsx.js';

export const ARCHIVE_DIR = 'mem/archive';

/** The archive file for a date: one per month, `mem/archive/2026-12.md`. */
export const archiveFile = (date) => `${ARCHIVE_DIR}/${date.slice(0, 7)}.md`;

/** The highest task number in the archive, so archived ids are never handed out again. 0 when none. */
export function archivedTaskMax(root) {
  let names = [];
  try {
    names = fs.readdirSync(path.join(root, ARCHIVE_DIR)).filter((n) => n.endsWith('.md'));
  } catch {
    return 0;
  }
  let max = 0;
  for (const name of names) {
    for (const m of (readText(path.join(root, ARCHIVE_DIR, name)) ?? '').matchAll(/\bT-(\d+)\b/g)) max = Math.max(max, Number(m[1]));
  }
  return max;
}
