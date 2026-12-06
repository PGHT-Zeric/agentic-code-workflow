import { test } from 'node:test';
import assert from 'node:assert/strict';
import { upsertBlock, removeBlock, findBlock } from '../src/core/blocks.js';

const ORIGINAL = '# Title\n\nUser text.\n';

test('upsert appends after a blank line and is idempotent', () => {
  const once = upsertBlock(ORIGINAL, 'x', 'body');
  assert.equal(once, `${ORIGINAL}\n<!-- aca:begin x -->\nbody\n<!-- aca:end x -->\n`);
  assert.equal(upsertBlock(once, 'x', 'body'), once);
});

test('upsert replaces only the block body', () => {
  const once = upsertBlock(`${ORIGINAL}`, 'x', 'v1');
  const twice = upsertBlock(`before\n${once}after\n`, 'x', 'v2');
  assert.match(twice, /before\n# Title/);
  assert.match(twice, /v2/);
  assert.doesNotMatch(twice, /v1/);
  assert.ok(twice.endsWith('after\n'));
});

test('upsert into an empty file writes only the block', () => {
  assert.equal(upsertBlock('', 'x', 'b'), '<!-- aca:begin x -->\nb\n<!-- aca:end x -->\n');
});

test('line endings follow the file (CRLF stays CRLF)', () => {
  const crlf = '# T\r\n\r\ntext\r\n';
  const out = upsertBlock(crlf, 'x', 'a\nb');
  assert.ok(!/[^\r]\n/.test(out), 'no bare LF');
  assert.match(out, /a\r\nb\r\n<!-- aca:end x -->\r\n$/);
});

test('remove restores the original text', () => {
  const withBlock = upsertBlock(ORIGINAL, 'x', 'b');
  const res = removeBlock(withBlock, 'x');
  assert.equal(res.removed, true);
  assert.equal(res.text, ORIGINAL);
  assert.equal(res.empty, false);
});

test('remove reports an empty file when only the block existed', () => {
  const res = removeBlock(upsertBlock('', 'x', 'b'), 'x');
  assert.equal(res.empty, true);
});

test('remove on a missing block changes nothing', () => {
  assert.deepEqual(removeBlock(ORIGINAL, 'x'), { text: ORIGINAL, removed: false, empty: false });
});

test('a block without an end marker is refused', () => {
  assert.throws(() => upsertBlock('<!-- aca:begin x -->\nhalf', 'x', 'b'), /no end marker/);
  assert.throws(() => findBlock('<!-- aca:begin x -->', 'x'), /no end marker/);
});

test('hash style works for TOML and ini files', () => {
  const out = upsertBlock('a = 1\n', 'cfg', 'b = 2', 'hash');
  assert.equal(out, 'a = 1\n\n# aca:begin cfg\nb = 2\n# aca:end cfg\n');
  assert.equal(removeBlock(out, 'cfg', 'hash').text, 'a = 1\n');
});

test('two different blocks coexist', () => {
  let text = upsertBlock('', 'a', '1');
  text = upsertBlock(text, 'b', '2');
  assert.equal(findBlock(text, 'a').body.trim(), '1');
  assert.equal(findBlock(text, 'b').body.trim(), '2');
});
