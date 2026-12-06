// A plan is a list of operations. Each one can preview what it would do and then
// apply it, so every command gets dry-run, backups and an honest report for free.
//
// An operation is { kind, target, preview() -> { action, note? }, apply(ctx) -> { action, note? } }
// Actions: create | update | same | skip | remove | run | error

import fs from 'node:fs';
import path from 'node:path';
import { readText, readJson, writeAtomic, writeJson, copyTree, removeTree, isDir, isFile, listFiles, fileHash } from './fsx.js';
import { upsertBlock, removeBlock } from './blocks.js';
import { tildify } from './paths.js';

export const MARKER = '.aca-managed';

/** Create a file; with `overwrite`, replace a different one. `mode` sets permissions (e.g. 0o755). */
export function writeFileOp(target, content, { overwrite = false, mode = null } = {}) {
  const preview = () => {
    const cur = readText(target);
    if (cur === null) return { action: 'create' };
    if (cur === content) return { action: 'same' };
    return overwrite ? { action: 'update' } : { action: 'skip', note: 'exists, kept as is' };
  };
  return {
    kind: 'file',
    target,
    preview,
    apply({ backup }) {
      const p = preview();
      if (p.action === 'create' || p.action === 'update') {
        backup.save(target);
        writeAtomic(target, content);
        if (mode !== null) fs.chmodSync(target, mode);
      }
      return p;
    },
  };
}

/** Insert or refresh an aca-managed block inside a text file. */
export function blockOp(target, id, body, style = 'md') {
  const next = () => upsertBlock(readText(target) ?? '', id, body, style);
  const preview = () => {
    const cur = readText(target);
    if (cur === null) return { action: 'create' };
    try {
      return next() === cur ? { action: 'same' } : { action: 'update', note: 'managed block only' };
    } catch (e) {
      return { action: 'error', note: e.message };
    }
  };
  return {
    kind: 'block',
    target,
    preview,
    apply({ backup }) {
      const p = preview();
      if (p.action === 'create' || p.action === 'update') {
        backup.save(target);
        writeAtomic(target, next());
      }
      return p;
    },
  };
}

/** Remove an aca-managed block; delete the file if nothing else is left. */
export function removeBlockOp(target, id, style = 'md') {
  const preview = () => {
    const cur = readText(target);
    if (cur === null) return { action: 'same', note: 'file absent' };
    try {
      return removeBlock(cur, id, style).removed ? { action: 'remove' } : { action: 'same' };
    } catch (e) {
      return { action: 'error', note: e.message };
    }
  };
  return {
    kind: 'block',
    target,
    preview,
    apply({ backup }) {
      const p = preview();
      if (p.action !== 'remove') return p;
      backup.save(target);
      const res = removeBlock(readText(target), id, style);
      if (res.empty) {
        removeTree(target);
        return { action: 'remove', note: 'file was only aca content' };
      }
      writeAtomic(target, res.text);
      return p;
    },
  };
}

/** JSON text with object keys sorted, so two objects that differ only in key order compare equal. */
function canonical(value) {
  const sorted = (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x);
  return JSON.stringify(value, sorted);
}

/**
 * Edit a JSON file. `edit(obj)` mutates and returns the object.
 * Files that are not strict JSON are left untouched and reported.
 * With `removeIf(next)` true for the edited result, the file is deleted instead of rewritten.
 */
export function jsonOp(target, edit, { removeIf = null } = {}) {
  const compute = () => {
    const cur = readJson(target, null);
    const next = edit(structuredClone(cur ?? {}));
    const same = canonical(cur ?? {}) === canonical(next) && cur !== null;
    return { cur, next, same, drop: cur !== null && removeIf !== null && removeIf(next) };
  };
  const preview = () => {
    try {
      const { cur, same, drop } = compute();
      if (drop) return { action: 'remove', note: 'nothing else left in it' };
      if (cur === null) return { action: 'create' };
      return same ? { action: 'same' } : { action: 'update' };
    } catch (e) {
      return { action: 'error', note: e.message };
    }
  };
  return {
    kind: 'json',
    target,
    preview,
    apply({ backup }) {
      const p = preview();
      if (p.action === 'remove') {
        backup.save(target);
        removeTree(target);
      } else if (p.action === 'create' || p.action === 'update') {
        backup.save(target);
        writeJson(target, compute().next);
      }
      return p;
    },
  };
}

/** Hash of a folder's content, ignoring the marker file. */
export function treeHash(dir) {
  const parts = listFiles(dir, { skip: new Set() })
    .filter((rel) => rel !== MARKER)
    .map((rel) => `${rel}\0${fileHash(readText(path.join(dir, rel)) ?? '')}`);
  return fileHash(parts.join('\n'));
}

/** Copy a folder that aca owns (marked with MARKER). Never replaces a foreign folder. */
export function copyDirOp(src, dest, version) {
  const wanted = treeHash(src);
  const preview = () => {
    if (!isDir(dest)) return { action: 'create' };
    if (!isFile(path.join(dest, MARKER))) return { action: 'skip', note: 'exists and is not managed by aca' };
    return treeHash(dest) === wanted ? { action: 'same' } : { action: 'update' };
  };
  return {
    kind: 'dir',
    target: dest,
    preview,
    apply() {
      const p = preview();
      if (p.action === 'create' || p.action === 'update') {
        removeTree(dest);
        copyTree(src, dest);
        writeAtomic(path.join(dest, MARKER), `${JSON.stringify({ version, hash: wanted })}\n`);
      }
      return p;
    },
  };
}

/** Delete a folder, only if aca owns it. */
export function removeDirOp(dest) {
  const preview = () => {
    if (!isDir(dest)) return { action: 'same', note: 'absent' };
    return isFile(path.join(dest, MARKER)) ? { action: 'remove' } : { action: 'skip', note: 'not managed by aca' };
  };
  return {
    kind: 'dir',
    target: dest,
    preview,
    apply() {
      const p = preview();
      if (p.action === 'remove') removeTree(dest);
      return p;
    },
  };
}

/** Delete specific files (and their folder when it ends up empty). */
export function removeFilesOp(files) {
  const present = () => files.filter(isFile);
  return {
    kind: 'file',
    target: files.length === 1 ? files[0] : path.dirname(files[0]),
    preview: () => (present().length ? { action: 'remove', note: present().map((f) => path.basename(f)).join(', ') } : { action: 'same', note: 'absent' }),
    apply({ backup }) {
      const found = present();
      if (!found.length) return { action: 'same', note: 'absent' };
      for (const file of found) {
        backup.save(file);
        removeTree(file);
      }
      const dir = path.dirname(files[0]);
      if (isDir(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
      return { action: 'remove', note: found.map((f) => path.basename(f)).join(', ') };
    },
  };
}

/** An opaque step (for example an external installer). Previews as "run". */
export function callOp(target, label, fn) {
  return {
    kind: 'call',
    target,
    preview: () => ({ action: 'run', note: label }),
    async apply(ctx) {
      const note = await fn(ctx);
      return { action: 'run', note: note ?? label };
    },
  };
}

/** Run or preview every operation. Never throws; failures become `error` results. */
export async function runPlan(ops, { dryRun = false, backup = null } = {}) {
  const results = [];
  for (const op of ops) {
    try {
      const r = dryRun ? op.preview() : await op.apply({ backup });
      results.push({ kind: op.kind, target: op.target, ...r });
    } catch (e) {
      results.push({ kind: op.kind, target: op.target, action: 'error', note: e.message });
    }
  }
  return results;
}

/** One printable line per result. Paths under `base` are shown relative to it. */
export function formatResult(r, base = null) {
  const note = r.note ? `  (${r.note})` : '';
  const inBase = base && r.target.startsWith(base + path.sep);
  const shown = inBase ? r.target.slice(base.length + 1).split(path.sep).join('/') : tildify(r.target);
  return `${r.action.padEnd(7)} ${shown}${note}`;
}

export const hasErrors = (results) => results.some((r) => r.action === 'error');
