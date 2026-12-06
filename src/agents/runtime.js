// A private copy of aca under ~/.aca/runtime. Hooks and the `aca` command run from it, so they keep
// working when the checkout moves and never execute code from a folder the user is editing.

import fs from 'node:fs';
import path from 'node:path';
import { readText, readJson, writeAtomic, isDir, copyTree, removeTree, fileHash } from '../core/fsx.js';
import { MARKER, treeHash, writeFileOp, removeDirOp } from '../core/plan.js';
import { PKG_ROOT, acaHome, runtimeDir } from '../core/paths.js';

const PARTS = ['bin', 'src', 'skills', 'templates', 'registry', 'package.json'];

export const binDir = () => path.join(acaHome(), 'bin');

const samePath = (a, b) => {
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** Hash of the files a runtime copy holds. */
export function sourceHash(root = PKG_ROOT) {
  const parts = PARTS.map((name) => {
    const full = path.join(root, name);
    return `${name}:${isDir(full) ? treeHash(full) : fileHash(readText(full) ?? '')}`;
  });
  return fileHash(parts.join('\n'));
}

function readMark(dest) {
  try {
    return readJson(path.join(dest, MARKER), null);
  } catch {
    return null;
  }
}

function copyParts(stage) {
  for (const name of PARTS) {
    const from = path.join(PKG_ROOT, name);
    if (isDir(from)) copyTree(from, path.join(stage, name));
    else if (fs.existsSync(from)) fs.copyFileSync(from, path.join(stage, name));
  }
}

function swapIn(stage, dest) {
  const old = `${dest}.old-${process.pid}`;
  if (isDir(dest)) fs.renameSync(dest, old);
  try {
    fs.renameSync(stage, dest);
  } catch (e) {
    if (isDir(old)) fs.renameSync(old, dest); // put the previous copy back
    throw e;
  }
  removeTree(old);
}

/** Operation: copy the package into ~/.aca/runtime (only replaces a copy aca made). */
export function runtimeOp(version) {
  const dest = runtimeDir();
  const preview = () => {
    if (samePath(PKG_ROOT, dest)) return { action: 'same', note: 'running from the runtime copy' };
    if (!isDir(dest)) return { action: 'create' };
    const mark = readMark(dest);
    if (!mark) return { action: 'skip', note: 'exists and is not managed by aca' };
    return mark.hash === sourceHash() ? { action: 'same' } : { action: 'update' };
  };
  return {
    kind: 'dir',
    target: dest,
    preview,
    apply() {
      const p = preview();
      if (p.action !== 'create' && p.action !== 'update') return p;
      const stage = `${dest}.new-${process.pid}`;
      removeTree(stage);
      try {
        copyParts(stage);
        writeAtomic(path.join(stage, MARKER), `${JSON.stringify({ version, hash: sourceHash() })}\n`);
        swapIn(stage, dest);
      } finally {
        removeTree(stage);
      }
      return p;
    },
  };
}

export const removeRuntimeOp = () => removeDirOp(runtimeDir());

const CMD_SHIM = '@echo off\r\nnode "%~dp0..\\runtime\\bin\\aca.mjs" %*\r\nexit /b %ERRORLEVEL%\r\n';
const SH_SHIM = '#!/bin/sh\nhere=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nexec node "$here/../runtime/bin/aca.mjs" "$@"\n';

/** Operations: the `aca` launchers (aca.cmd for cmd/PowerShell on Windows, aca for POSIX shells and Git Bash). */
export function launcherOps(platform = process.platform) {
  const sh = writeFileOp(path.join(binDir(), 'aca'), SH_SHIM, { overwrite: true, mode: 0o755 });
  return platform === 'win32' ? [writeFileOp(path.join(binDir(), 'aca.cmd'), CMD_SHIM, { overwrite: true }), sh] : [sh];
}

/** Launchers belong to aca; they are removed with the bin folder when it holds nothing else. */
export function launcherFiles() {
  return ['aca.cmd', 'aca'].map((name) => path.join(binDir(), name));
}
