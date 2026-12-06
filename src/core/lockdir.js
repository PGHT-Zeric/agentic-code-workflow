// A short critical section shared by processes. `mkdir` either creates the folder or fails, atomically,
// so whoever created it holds the lock. Sections here last microseconds: a lock older than `staleMs`
// belongs to a process that died.

import fs from 'node:fs';
import path from 'node:path';

const cell = new Int32Array(new SharedArrayBuffer(4));
const BUSY = new Set(['EEXIST', 'EPERM', 'EACCES', 'EBUSY']); // Windows says EPERM while a folder is being removed

/** Block this thread for `ms` milliseconds without spinning the CPU. */
export function sleepSync(ms) {
  Atomics.wait(cell, 0, 0, ms);
}

function lockAge(dir) {
  try {
    return Date.now() - fs.statSync(dir).mtimeMs;
  } catch {
    return 0;
  }
}

function dropLock(dir) {
  try {
    fs.rmdirSync(dir);
  } catch {
    // already gone, or held for a moment by a virus scanner: the next caller retries
  }
}

/** Run `fn` while holding the lock folder `dir`. Throws "lock busy" if it stays taken for `waitMs`. */
export function withLock(dir, fn, { waitMs = 1500, staleMs = 2000 } = {}) {
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      fs.mkdirSync(dir);
      break;
    } catch (e) {
      if (!BUSY.has(e.code)) throw e;
      if (lockAge(dir) > staleMs) dropLock(dir);
      else if (Date.now() > deadline) throw new Error(`lock busy: ${dir}`);
      else sleepSync(4 + Math.floor(Math.random() * 8));
    }
  }
  try {
    return fn();
  } finally {
    dropLock(dir);
  }
}
