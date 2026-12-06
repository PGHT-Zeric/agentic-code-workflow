import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createBackup, restoreRun } from '../src/core/backup.js';
import { tempDir, write, read } from './support.js';

test('save copies once; restore brings the original back', () => {
  const dir = tempDir();
  const file = write(path.join(dir, 'conf.json'), 'original');
  const backup = createBackup(path.join(dir, 'bk'));
  backup.save(file);
  fs.writeFileSync(file, 'changed');
  backup.save(file);
  assert.equal(backup.count(), 1);
  assert.equal(restoreRun(backup.dir), 1);
  assert.equal(read(file), 'original');
});

test('a file that did not exist is deleted on restore', () => {
  const dir = tempDir();
  const file = path.join(dir, 'new.txt');
  const backup = createBackup(path.join(dir, 'bk'));
  backup.save(file);
  write(file, 'created later');
  restoreRun(backup.dir);
  assert.equal(fs.existsSync(file), false);
});

test('restore fails clearly without a manifest', () => {
  assert.throws(() => restoreRun(tempDir()), /No manifest/);
});
