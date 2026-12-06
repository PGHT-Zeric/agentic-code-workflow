import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { readJson, writeJson } from './fsx.js';

function stamp() {
  const iso = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `${iso}-${crypto.randomBytes(2).toString('hex')}`;
}

function flatName(abs) {
  return abs.replace(/[:\\/]+/g, '__').replace(/^_+/, '');
}

/**
 * One backup session. `save(file)` copies a file once before it is changed;
 * a file that did not exist is recorded so restore can remove it again.
 */
export function createBackup(rootDir) {
  const runId = stamp();
  const dir = path.join(rootDir, runId);
  const entries = new Map();

  function flush() {
    fs.mkdirSync(dir, { recursive: true });
    writeJson(path.join(dir, 'manifest.json'), { runId, entries: [...entries.values()] });
  }

  return {
    runId,
    dir,
    save(file) {
      const abs = path.resolve(file);
      if (entries.has(abs)) return;
      if (!fs.existsSync(abs)) {
        entries.set(abs, { original: abs, backup: null });
      } else {
        const copy = path.join(dir, flatName(abs));
        fs.mkdirSync(dir, { recursive: true });
        fs.copyFileSync(abs, copy);
        entries.set(abs, { original: abs, backup: copy });
      }
      flush();
    },
    count: () => entries.size,
  };
}

/** Undo one backup run: restore saved files, delete files that did not exist before. */
export function restoreRun(runDir) {
  const manifest = readJson(path.join(runDir, 'manifest.json'));
  if (!manifest) throw new Error(`No manifest in ${runDir}`);
  for (const { original, backup } of manifest.entries) {
    if (backup) {
      fs.mkdirSync(path.dirname(original), { recursive: true });
      fs.copyFileSync(backup, original);
    } else {
      fs.rmSync(original, { force: true });
    }
  }
  return manifest.entries.length;
}
