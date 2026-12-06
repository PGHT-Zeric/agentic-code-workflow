import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { createBackup } from '../src/core/backup.js';
import {
  writeFileOp, blockOp, removeBlockOp, jsonOp, copyDirOp, removeDirOp, callOp, runPlan, hasErrors, MARKER,
} from '../src/core/plan.js';
import { tempDir, write, read } from './support.js';

const mk = () => {
  const dir = tempDir();
  return { dir, backup: createBackup(path.join(dir, 'bk')) };
};

test('writeFileOp creates, then reports same, and never overwrites by default', async () => {
  const { dir, backup } = mk();
  const file = path.join(dir, 'a.txt');
  assert.equal((await runPlan([writeFileOp(file, 'x')], { backup }))[0].action, 'create');
  assert.equal((await runPlan([writeFileOp(file, 'x')], { backup }))[0].action, 'same');
  assert.equal((await runPlan([writeFileOp(file, 'y')], { backup }))[0].action, 'skip');
  assert.equal(read(file), 'x');
  assert.equal((await runPlan([writeFileOp(file, 'y', { overwrite: true })], { backup }))[0].action, 'update');
  assert.equal(read(file), 'y');
});

test('dry run previews without touching the disk', async () => {
  const { dir } = mk();
  const file = path.join(dir, 'a.txt');
  const res = await runPlan([writeFileOp(file, 'x')], { dryRun: true });
  assert.equal(res[0].action, 'create');
  assert.equal(fs.existsSync(file), false);
});

test('blockOp keeps user text and is idempotent; removeBlockOp restores', async () => {
  const { dir, backup } = mk();
  const file = write(path.join(dir, 'AGENTS.md'), '# Mine\n\nkeep me\n');
  assert.equal((await runPlan([blockOp(file, 'p', 'rule')], { backup }))[0].action, 'update');
  assert.equal((await runPlan([blockOp(file, 'p', 'rule')], { backup }))[0].action, 'same');
  assert.match(read(file), /keep me/);
  assert.equal((await runPlan([removeBlockOp(file, 'p')], { backup }))[0].action, 'remove');
  assert.equal(read(file), '# Mine\n\nkeep me\n');
});

test('removeBlockOp deletes a file that held only the block', async () => {
  const { dir, backup } = mk();
  const file = path.join(dir, 'only.md');
  await runPlan([blockOp(file, 'p', 'rule')], { backup });
  await runPlan([removeBlockOp(file, 'p')], { backup });
  assert.equal(fs.existsSync(file), false);
});

test('jsonOp merges, detects no-op, and refuses invalid JSON', async () => {
  const { dir, backup } = mk();
  const file = write(path.join(dir, 'c.json'), '{"keep":1}');
  const add = (o) => ({ ...o, added: true });
  assert.equal((await runPlan([jsonOp(file, add)], { backup }))[0].action, 'update');
  assert.deepEqual(JSON.parse(read(file)), { keep: 1, added: true });
  assert.equal((await runPlan([jsonOp(file, add)], { backup }))[0].action, 'same');
  const bad = write(path.join(dir, 'bad.json'), '{ // comment\n}');
  const res = await runPlan([jsonOp(bad, add)], { backup });
  assert.equal(res[0].action, 'error');
  assert.equal(hasErrors(res), true);
  assert.equal(read(bad), '{ // comment\n}');
});

test('copyDirOp installs, updates, and never clobbers a foreign folder', async () => {
  const { dir, backup } = mk();
  const src = path.join(dir, 'src');
  write(path.join(src, 'SKILL.md'), 'v1');
  const dest = path.join(dir, 'dest');
  assert.equal((await runPlan([copyDirOp(src, dest, '1')], { backup }))[0].action, 'create');
  assert.ok(fs.existsSync(path.join(dest, MARKER)));
  assert.equal((await runPlan([copyDirOp(src, dest, '1')], { backup }))[0].action, 'same');
  write(path.join(src, 'SKILL.md'), 'v2');
  assert.equal((await runPlan([copyDirOp(src, dest, '1')], { backup }))[0].action, 'update');
  assert.equal(read(path.join(dest, 'SKILL.md')), 'v2');

  const foreign = write(path.join(dir, 'foreign', 'SKILL.md'), 'mine');
  assert.equal((await runPlan([copyDirOp(src, path.dirname(foreign), '1')], { backup }))[0].action, 'skip');
  assert.equal(read(foreign), 'mine');
  assert.equal((await runPlan([removeDirOp(path.dirname(foreign))], { backup }))[0].action, 'skip');
  assert.equal((await runPlan([removeDirOp(dest)], { backup }))[0].action, 'remove');
});

test('callOp runs its function and one failing op does not stop the rest', async () => {
  const { dir, backup } = mk();
  let ran = false;
  const ops = [
    callOp('x', 'boom', () => { throw new Error('nope'); }),
    callOp('y', 'ok', () => { ran = true; return 'done'; }),
    writeFileOp(path.join(dir, 'z.txt'), 'z'),
  ];
  const res = await runPlan(ops, { backup });
  assert.deepEqual(res.map((r) => r.action), ['error', 'run', 'create']);
  assert.equal(ran, true);
});
