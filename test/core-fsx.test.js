import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readText, writeAtomic, readJson, writeJson, parseLoose, listFiles, fileHash } from '../src/core/fsx.js';
import { tempDir, write } from './support.js';

test('writeAtomic creates folders, overwrites, leaves no temp files', () => {
  const dir = tempDir();
  const file = path.join(dir, 'a', 'b', 'x.txt');
  writeAtomic(file, 'one');
  writeAtomic(file, 'two');
  assert.equal(readText(file), 'two');
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['x.txt']);
});

test('writeAtomic writes through a symlink instead of replacing it', (t) => {
  const dir = tempDir();
  const real = write(path.join(dir, 'real.txt'), 'old');
  const link = path.join(dir, 'link.txt');
  try {
    fs.symlinkSync(real, link);
  } catch {
    t.skip('symlinks not permitted here');
    return;
  }
  writeAtomic(link, 'new');
  assert.ok(fs.lstatSync(link).isSymbolicLink());
  assert.equal(readText(real), 'new');
});

test('readText returns the fallback for a missing file', () => {
  assert.equal(readText(path.join(tempDir(), 'none.txt')), null);
  assert.equal(readText(path.join(tempDir(), 'none.txt'), 'x'), 'x');
});

test('readJson strips a BOM and names the file on bad JSON', () => {
  const dir = tempDir();
  const good = write(path.join(dir, 'g.json'), '\uFEFF{"a":1}');
  assert.deepEqual(readJson(good), { a: 1 });
  const bad = write(path.join(dir, 'b.json'), '{oops');
  assert.throws(() => readJson(bad), /Invalid JSON in .*b\.json/);
  assert.equal(readJson(path.join(dir, 'none.json'), 'dflt'), 'dflt');
});

test('writeJson ends with a newline and round-trips', () => {
  const file = path.join(tempDir(), 'o.json');
  writeJson(file, { a: [1, 2] });
  assert.ok(readText(file).endsWith('}\n'));
  assert.deepEqual(readJson(file), { a: [1, 2] });
});

test('parseLoose handles comments and trailing commas but not strings', () => {
  const text = '{\n // line\n "url": "http://x//y", /* block */ "a": [1,2,],\n}';
  assert.deepEqual(parseLoose(text), { url: 'http://x//y', a: [1, 2] });
});

test('listFiles returns sorted posix paths and skips vendor folders', () => {
  const dir = tempDir();
  write(path.join(dir, 'src', 'b.js'));
  write(path.join(dir, 'src', 'a.js'));
  write(path.join(dir, 'node_modules', 'x', 'i.js'));
  write(path.join(dir, '.git', 'config'));
  assert.deepEqual(listFiles(dir), ['src/a.js', 'src/b.js']);
});

test('fileHash is stable and content sensitive', () => {
  assert.equal(fileHash('a'), fileHash('a'));
  assert.notEqual(fileHash('a'), fileHash('b'));
});
