import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { tempDir, write, read, ROOT } from './support.js';
import { withLock, sleepSync } from '../src/core/lockdir.js';

const MODULE = pathToFileURL(path.join(ROOT, 'src', 'core', 'lockdir.js')).href;

test('withLock returns the value, runs one at a time in this process, and releases the folder', () => {
  const dir = path.join(tempDir(), 'locks', 'a');
  assert.equal(withLock(dir, () => 42), 42);
  assert.equal(fs.existsSync(dir), false, 'released');
  assert.throws(() => withLock(dir, () => { throw new Error('boom'); }), /boom/);
  assert.equal(fs.existsSync(dir), false, 'released after an error too');
});

test('withLock gives up with a clear error when the lock stays busy, and breaks a lock a dead process left', () => {
  const dir = path.join(tempDir(), 'busy');
  fs.mkdirSync(dir);
  assert.throws(() => withLock(dir, () => 1, { waitMs: 60, staleMs: 60_000 }), /lock busy/);
  const old = new Date(Date.now() - 10_000);
  fs.utimesSync(dir, old, old);
  assert.equal(withLock(dir, () => 'took over', { waitMs: 60, staleMs: 2000 }), 'took over');
});

test('sleepSync really waits', () => {
  const t0 = Date.now();
  sleepSync(60);
  assert.ok(Date.now() - t0 >= 50);
});

/** Several processes bump one counter file in lock step. Returns the final count. */
async function bump({ locked, workers = 6, rounds = 50, pauseMs = 12 }) {
  const dir = tempDir('aca-lock-');
  const counter = write(path.join(dir, 'count.txt'), '0');
  const startAt = Date.now() + 1200; // a shared start line, so the processes really overlap
  const code = `
    import fs from 'node:fs';
    import { withLock, sleepSync } from ${JSON.stringify(MODULE)};
    const [counter, lockDir, startAt, rounds, locked, pauseMs] = process.argv.slice(1);
    while (Date.now() < Number(startAt)) sleepSync(2);
    const step = () => {
      const n = Number(fs.readFileSync(counter, 'utf8'));
      sleepSync(Number(pauseMs)); // a wide read-then-write window: without a lock, updates are lost
      fs.writeFileSync(counter, String(n + 1));
    };
    for (let i = 0; i < Number(rounds); i++) locked === '1' ? withLock(lockDir, step, { waitMs: 20000 }) : step();
  `;
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', code, counter, path.join(dir, 'lock'), String(startAt), String(rounds), locked ? '1' : '0', String(pauseMs)], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`worker exited ${c}: ${err}`))));
  });
  await Promise.all(Array.from({ length: workers }, run));
  return { count: Number(read(counter)), total: workers * rounds };
}

test('withLock serialises processes: no update is lost (and without it, updates are lost)', { timeout: 120_000 }, async () => {
  let control;
  for (let tryNo = 0; tryNo < 4; tryNo++) {
    control = await bump({ locked: false });
    if (control.count < control.total) break;
  }
  assert.ok(control.count < control.total, `the control must lose updates or this test proves nothing (got ${control.count}/${control.total} after 4 tries)`);
  const guarded = await bump({ locked: true });
  assert.equal(guarded.count, guarded.total);
});
