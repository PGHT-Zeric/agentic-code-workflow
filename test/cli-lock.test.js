// `aca lock`: status, release and mode, run for real against a throwaway home and project.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tempDir, write, cli } from './support.js';
import { A, B, FAST, guardedProject, edit, claims } from './coordfix.js';
import { addTask } from '../src/tasks/store.js';
import { declareTask } from '../src/coord/session.js';

const lock = (project, args, extra = {}) => cli(['lock', ...args], { cwd: extra.cwd ?? project.root, env: { ...project.env, ...extra.env } });

test('lock mode shows, saves and checks the choice; the environment wins but does not stop the save', () => {
  const p = guardedProject();
  assert.equal(lock(p, ['mode']).out.trim(), 'watch (default)');
  assert.equal(lock(p, ['mode', 'enforce']).out.trim(), 'edit guard: enforce');
  assert.equal(lock(p, ['mode']).out.trim(), 'enforce (saved)');
  assert.equal(lock(p, ['mode', 'Off']).out.trim(), 'edit guard: off', 'case does not matter');

  const shadowed = lock(p, ['mode', 'watch'], { env: { ACA_COORD: 'off' } });
  assert.equal(shadowed.code, 0);
  assert.match(shadowed.err, /ACA_COORD=off is set in this shell and wins/);
  assert.equal(lock(p, ['mode'], { env: { ACA_COORD: 'off' } }).out.trim(), 'off (from ACA_COORD)');
  assert.equal(lock(p, ['mode']).out.trim(), 'watch (saved)', 'the saved choice took effect');

  const bad = lock(p, ['mode', 'maybe']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Usage: aca lock mode \[off\|watch\|enforce\]/);
  assert.equal(lock(p, ['mode', 'watch', 'off']).code, 2);
});

test('lock mode needs no project, but status and release do', () => {
  const p = guardedProject();
  const elsewhere = tempDir('aca-else-');
  assert.equal(lock(p, ['mode'], { cwd: elsewhere }).code, 0);
  for (const args of [['status'], ['release', '--all']]) {
    const r = lock(p, args, { cwd: elsewhere });
    assert.equal(r.code, 2, args.join(' '));
    assert.match(r.err, /No \.aca\/config\.json found/);
  }
});

test('lock with no or an unknown command prints help', () => {
  const p = guardedProject();
  assert.equal(lock(p, []).code, 2);
  assert.match(lock(p, ['--help']).out, /aca lock release/);
  const unknown = lock(p, ['frobnicate']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /Unknown lock command "frobnicate"/);
});

test('lock status on a quiet project says so, in text and in JSON', () => {
  const p = guardedProject();
  assert.match(lock(p, ['status']).out, /Edit guard: watch \(default\)\nNothing is claimed and nothing has overlapped\./);
  const data = JSON.parse(lock(p, ['status', '--json']).out);
  assert.deepEqual([data.mode, data.source, data.claims, data.waits, data.events], ['watch', 'default', [], [], []]);
  assert.deepEqual(data.counts, { conflict: 0, held: 0, waited: 0, yield: 0 });
});

test('lock status shows who owns what, who waits, and the latest conflicts', async () => {
  const p = guardedProject();
  addTask(p.root, { title: 'urgent', priority: 'high' });
  declareTask(p.root, 'aaaa1111', 'T-001');
  await edit(p.root, A);
  assert.equal((await edit(p.root, B)).permission, 'deny'); // B is held, then refused: a wait and a "held" event

  const text = lock(p, ['status'], { env: { ACA_COORD: 'enforce' } }).out;
  assert.match(text, /Edit guard: enforce \(from ACA_COORD\)/);
  assert.match(text, /Editing now\n\s+src\.js\s+cursor aaaa1111\s+T-001 \[high\]\s+<1s/);
  assert.match(text, /Waiting\n\s+src\.js\s+cursor bbbb2222\s+\[medium\]/);
  assert.match(text, /Logged: overlaps 0, refused 1, waits 0, deadlocks 0\nLatest\n.*refused after .* src\.js {2}cursor bbbb2222 vs cursor aaaa1111/);

  const data = JSON.parse(lock(p, ['status', '--json'], { env: { ACA_COORD: 'enforce' } }).out);
  assert.deepEqual(data.claims.map((c) => [c.file, c.session, c.task, c.priority, c.stale]), [['src.js', 'aaaa1111', 'T-001', 'high', false]]);
  assert.deepEqual(data.waits.map((w) => [w.file, w.session]), [['src.js', 'bbbb2222']]);
  assert.deepEqual(data.events.map((e) => e.event), ['held']);
  assert.deepEqual(data.counts, { conflict: 0, held: 1, waited: 0, yield: 0 });
  assert.doesNotMatch(JSON.stringify(data), /\.json|\\\\|[A-Za-z]:\//, 'no paths of aca\'s own bookkeeping files leak into the JSON');
});

test('lock status in watch mode lists the overlap that was let through', async () => {
  const p = guardedProject();
  await edit(p.root, A, 'src.js', {}, { ACA_COORD: 'watch' });
  await edit(p.root, B, 'src.js', {}, { ACA_COORD: 'watch' });
  const text = lock(p, ['status']).out;
  assert.match(text, /Logged: overlaps 1, refused 0, waits 0, deadlocks 0/);
  assert.match(text, /overlap \(not held\) {2}src\.js {2}cursor bbbb2222 vs cursor aaaa1111/);
  assert.doesNotMatch(text, /Waiting/, 'watch mode never holds anyone');
});

test('lock release frees one file for the next agent, from the project root or from a folder inside it', async () => {
  const p = guardedProject();
  write(path.join(p.root, 'docs', 'guide.md'), 'guide\n');
  await edit(p.root, A);
  await edit(p.root, A, 'docs/guide.md');
  assert.equal((await edit(p.root, B)).permission, 'deny');

  const freed = lock(p, ['release', 'src.js']);
  assert.equal(freed.code, 0);
  assert.match(freed.out, /released src\.js \(it was held by cursor aaaa1111\)/);
  assert.deepEqual(claims(p.root), [['docs/guide.md', 'aaaa1111']]);
  assert.deepEqual(await edit(p.root, B), { permission: 'allow' }, 'the other agent goes through at once');

  const again = lock(p, ['release', 'src.js']);
  assert.equal(again.code, 0);
  assert.match(again.out, /released src\.js \(it was held by cursor bbbb2222\)/, 'B owns it now, so it can be freed again');
  assert.match(lock(p, ['release', 'src.js']).out, /nothing to release: src\.js is not claimed/);

  const docs = path.join(p.root, 'docs');
  assert.match(lock(p, ['release', 'guide.md'], { cwd: docs }).out, /released docs\/guide\.md/, 'a name relative to the folder you are in');
  await edit(p.root, A, 'docs/guide.md');
  assert.match(lock(p, ['release', 'docs/guide.md'], { cwd: docs }).out, /released docs\/guide\.md/, 'or relative to the project, as the hold message prints it');
  assert.deepEqual(claims(p.root), []);
});

test('lock release by session and release all, including the waiters', async () => {
  const p = guardedProject();
  write(path.join(p.root, 'b.js'), 'b\n');
  await edit(p.root, A);
  await edit(p.root, A, 'b.js');
  await edit(p.root, B, 'c.js');
  await edit(p.root, B, 'src.js'); // refused: leaves B waiting
  assert.match(lock(p, ['release', '--session', A]).out, /released 2 claim\(s\) of session aaaa1111/);
  assert.deepEqual(claims(p.root), [['c.js', 'bbbb2222']]);
  assert.match(lock(p, ['release', '--session', 'zzzz9999']).out, /released 0 claim\(s\) of session zzzz9999/);

  await edit(p.root, A, 'd.js'); // not src.js: B, who was refused it, still has the first place in line for that file
  assert.match(lock(p, ['release', '--all']).out, /released 2 claim\(s\)/);
  assert.deepEqual(claims(p.root), []);
  const data = JSON.parse(lock(p, ['status', '--json']).out);
  assert.deepEqual(data.waits, [], 'a release all also forgets who was waiting');
});

test('lock release asks for exactly one thing to release', () => {
  const p = guardedProject();
  for (const args of [['release'], ['release', 'src.js', '--all'], ['release', '--session', 'x1', '--all'], ['release', 'a.js', 'b.js'], ['release', '--session', '!!!']]) {
    assert.equal(lock(p, args).code, 2, args.join(' '));
  }
  assert.match(lock(p, ['release', '.git/config']).out, /nothing to release/, 'git\'s own files are never claimed');
  assert.match(lock(p, ['release', '../elsewhere.js']).out, /nothing to release/);
});

test('every edit guard mode shows in --json with the right source', () => {
  const p = guardedProject();
  for (const mode of ['off', 'watch', 'enforce']) {
    const data = JSON.parse(lock(p, ['status', '--json'], { env: { ACA_COORD: mode } }).out);
    assert.deepEqual([data.mode, data.source], [mode, 'env']);
  }
  assert.equal(FAST.ACA_COORD, 'enforce');
});
