import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { parseFlags, UsageError } from '../src/core/args.js';
import { countTokens, clipTokens } from '../src/core/tokens.js';
import { findAcaRoot, findProject } from '../src/core/root.js';
import { changedFiles, inGit } from '../src/core/git.js';
import { table } from '../src/core/out.js';
import { tempDir, write, makeRepo, git } from './support.js';

test('parseFlags returns flags and positionals; bad flags raise UsageError', () => {
  const spec = { json: { type: 'boolean' }, max: { type: 'string' } };
  const { flags, args } = parseFlags(['search', '--max', '5', '--json', 'q'], spec);
  assert.deepEqual(flags, { max: '5', json: true });
  assert.deepEqual(args, ['search', 'q']);
  assert.throws(() => parseFlags(['--nope'], spec), UsageError);
});

test('countTokens and clipTokens are monotonic and clip at line edges', () => {
  assert.equal(countTokens(''), 0);
  assert.ok(countTokens('x'.repeat(400)) >= 100);
  const long = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n');
  const clipped = clipTokens(long, 50);
  assert.ok(countTokens(clipped) < 90);
  assert.match(clipped, /clipped/);
  assert.equal(clipTokens('short', 50), 'short');
});

test('findAcaRoot walks up to .aca/config.json; findProject falls back', () => {
  const root = tempDir();
  write(path.join(root, '.aca', 'config.json'), '{}');
  const deep = path.join(root, 'a', 'b');
  write(path.join(deep, 'f.txt'));
  assert.equal(findAcaRoot(deep), root);
  assert.equal(findProject(deep), root);
  const bare = tempDir();
  assert.equal(findAcaRoot(bare), null);
  assert.equal(findProject(bare), path.resolve(bare));
});

test('changedFiles lists modified and untracked files; null outside git', () => {
  const repo = makeRepo({ 'a.txt': '1', 'b.txt': '1' });
  assert.deepEqual(changedFiles(repo), []);
  write(path.join(repo, 'a.txt'), '2');
  write(path.join(repo, 'new.txt'), 'n');
  assert.deepEqual(changedFiles(repo), ['a.txt', 'new.txt']);
  assert.equal(changedFiles(tempDir()), null);
  assert.equal(inGit(repo), true);
});

test('changedFiles works before the first commit', () => {
  const dir = tempDir();
  git(dir, 'init', '-q');
  write(path.join(dir, 'x.txt'), 'x');
  assert.deepEqual(changedFiles(dir), ['x.txt']);
});

test('table aligns columns', () => {
  assert.equal(table([['a', 'bb'], ['ccc', 'd']]), 'a    bb\nccc  d');
});
