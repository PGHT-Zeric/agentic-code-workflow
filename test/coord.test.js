import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, write } from './support.js';
import { editTargets, claimName, keyOf } from '../src/coord/target.js';
import { compareTurn, waitCycle, pickVictim } from '../src/coord/rank.js';
import { tryClaim, releaseSession, putWait, listClaims, activeWaits } from '../src/coord/claims.js';
import { guardEdit } from '../src/coord/guard.js';
import { entryPath } from '../src/coord/state.js';
import { readJournal } from '../src/memory/journal.js';

const project = () => {
  const root = tempDir('aca-coord-');
  write(path.join(root, '.aca', 'config.json'), '{}\n');
  return root;
};
const T = (rel) => ({ rel, key: keyOf(rel) });
const who = (session, priority = 'medium', extra = {}) => ({ session, agent: 'cursor', task: null, priority, ...extra });
const NOW = 1_000_000;

// ---- which files an edit is about ----

test('editTargets: the path keys agents use, in any common spelling, and nothing from the file body', () => {
  const via = (tool_input) => editTargets({ tool_input });
  assert.deepEqual(via({ file_path: 'src/a.js', contents: 'import x from "./b/c.js"' }), ['src/a.js']);
  assert.deepEqual(via({ path: 'a.js' }), ['a.js']);
  assert.deepEqual(via({ target_file: 'a.js' }), ['a.js']);
  assert.deepEqual(via({ filePath: 'a.js', notebook_path: 'n.ipynb' }), ['a.js', 'n.ipynb']);
  assert.deepEqual(via({ file_path: 'a.js', path: 'a.js' }), ['a.js'], 'no duplicates');
  assert.deepEqual(via({ file_path: 'x\ny' }), [], 'a multi-line value is not a path');
});

test('editTargets: an unknown shape falls back to the one value that looks like a path', () => {
  const via = (tool_input) => editTargets({ tool_input });
  assert.deepEqual(via({ somewhere: 'src/deep/x.ts', contents: 'a/b.js' }), ['src/deep/x.ts']);
  assert.deepEqual(via({ mode: 'overwrite', contents: 'x' }), []);
  assert.deepEqual(via({ new_string: 'src/not/this.js' }), [], 'edit text is never read as a path');
  assert.deepEqual(editTargets({}), []);
  assert.deepEqual(editTargets({ tool_input: null }), []);
  assert.deepEqual(editTargets({ tool_input: 42 }), []);
});

test('editTargets: a patch (Codex apply_patch) names every file it adds, updates, moves or deletes', () => {
  const patch = '*** Begin Patch\n*** Update File: src/a.js\n@@\n-x\n+y\n*** Add File: docs/new.md\n+hi\n*** Delete File: old.txt\n*** Update File: b.js\n*** Move to: c.js\n*** End Patch';
  const want = ['src/a.js', 'docs/new.md', 'old.txt', 'b.js', 'c.js'];
  assert.deepEqual(editTargets({ tool_input: patch }), want);
  assert.deepEqual(editTargets({ tool_input: { input: patch } }), want);
  assert.deepEqual(editTargets({ tool_input: { command: patch } }), want);
});

test('claimName: a path inside the project becomes a project-relative name; the rest is ignored', () => {
  const root = project();
  const inside = claimName(root, path.join(root, 'src', 'a.js'));
  assert.equal(inside.rel, 'src/a.js');
  assert.equal(inside.key, keyOf('src/a.js'));
  assert.equal(claimName(root, 'src/a.js', { cwd: root }).rel, 'src/a.js', 'relative to the folder the agent is in');
  assert.equal(claimName(root, '../elsewhere.js', { cwd: root }), null, 'outside the project');
  assert.equal(claimName(root, path.join(tempDir(), 'x.js')), null, 'another folder entirely');
  assert.equal(claimName(root, root), null, 'the project folder itself');
  assert.equal(claimName(root, path.join(root, '.git', 'index')), null);
  assert.equal(claimName(root, path.join(root, '.aca', 'state', 'coord', 'x.json')), null, 'aca\'s own files');
  assert.notEqual(claimName(root, path.join(root, '.aca', 'config.json')), null, 'the committed config is a normal file');
});

test('claimName: Windows paths in Cursor\'s forms, and names that differ only in case', { skip: process.platform !== 'win32' }, () => {
  const root = project();
  const slashes = `/${root.replace(/\\/g, '/')}/src/a.js`; // "/c:/Users/..." as Cursor writes workspace folders
  assert.equal(claimName(root, slashes).rel, 'src/a.js');
  assert.equal(claimName(root, path.join(root, 'SRC', 'A.JS')).key, keyOf('src/a.js'), 'case-insensitive file system');
  assert.equal(claimName(root, root.toUpperCase() + '\\src\\a.js').rel.toLowerCase(), 'src/a.js');
});

// ---- who goes first ----

test('compareTurn: higher priority first, then who asked first, then the session name', () => {
  const t = (priority, since, session = 's') => ({ priority, since, session });
  assert.ok(compareTurn(t('high', 9), t('medium', 1)) < 0);
  assert.ok(compareTurn(t('medium', 9), t('low', 1)) < 0);
  assert.ok(compareTurn(t('low', 1), t('low', 2)) < 0);
  assert.ok(compareTurn(t('low', 1, 'a'), t('low', 1, 'b')) < 0);
  assert.ok(compareTurn(t('weird', 1), t('medium', 2)) < 0, 'an unknown priority counts as medium');
  assert.equal(compareTurn(t('high', 1), t('high', 1)), 0);
});

test('waitCycle finds the sessions waiting on each other, through me, and the victim is the one who goes last', () => {
  const wait = (session, key, priority = 'medium', since = 1) => ({ session, key, priority, since });
  const owner = { f1: 'A', f2: 'B', f3: 'C' };
  const holderOf = (w) => owner[w.key];
  const two = [wait('A', 'f2', 'medium', 1), wait('B', 'f1', 'medium', 2)];
  assert.deepEqual(waitCycle('A', two, holderOf), ['A', 'B']);
  assert.deepEqual(waitCycle('B', two, holderOf), ['B', 'A']);
  assert.equal(pickVictim(['A', 'B'], two), 'B', 'asked later');
  assert.equal(pickVictim(['A', 'B'], [wait('A', 'f2', 'low', 1), wait('B', 'f1', 'high', 2)]), 'A', 'lower priority yields even if it asked first');
  const three = [wait('A', 'f2'), wait('B', 'f3', 'medium', 2), wait('C', 'f1', 'medium', 3)];
  assert.deepEqual(waitCycle('A', three, holderOf), ['A', 'B', 'C']);
  assert.equal(pickVictim(['A', 'B', 'C'], three), 'C');
  assert.deepEqual(waitCycle('A', [wait('A', 'f2')], holderOf), [], 'B waits for nothing: no cycle');
  assert.deepEqual(waitCycle('A', [wait('A', 'f1')], holderOf), [], 'waiting for my own file is not a cycle');
  assert.deepEqual(waitCycle('X', two, holderOf), [], 'a cycle that does not include me is not mine to break');
  assert.deepEqual(waitCycle('A', [], holderOf), []);
});

// ---- claims ----

test('the first agent to touch a file owns it; the same agent may keep editing; another is held', () => {
  const root = project();
  const a = who('aaaa1111', 'high', { task: 'T-001' });
  const b = who('bbbb2222');
  assert.deepEqual(tryClaim(root, a, T('src/x.js'), { now: NOW }), { state: 'granted' });
  assert.deepEqual(tryClaim(root, a, T('src/x.js'), { now: NOW + 10_000 }), { state: 'granted' });
  const held = tryClaim(root, b, T('src/x.js'), { now: NOW + 10_001 });
  assert.equal(held.state, 'held');
  assert.equal(held.holder.session, 'aaaa1111');
  assert.equal(held.holder.task, 'T-001');
  assert.equal(held.holder.priority, 'high');
  assert.equal(tryClaim(root, b, T('src/other.js'), { now: NOW }).state, 'granted', 'other files are free');
});

test('a finished session frees its files; one release does not touch another session', () => {
  const root = project();
  const [a, b] = [who('aaaa1111'), who('bbbb2222')];
  tryClaim(root, a, T('one.js'), { now: NOW });
  tryClaim(root, a, T('two.js'), { now: NOW });
  tryClaim(root, b, T('three.js'), { now: NOW });
  assert.equal(releaseSession(root, 'aaaa1111', { now: NOW }), 2);
  assert.deepEqual(listClaims(root, { now: NOW }).map((c) => c.file), ['three.js']);
  assert.equal(tryClaim(root, b, T('one.js'), { now: NOW }).state, 'granted');
  assert.equal(releaseSession(root, 'cccc3333', { now: NOW }), 0);
});

test('a session that ends while it was waiting does not keep a place in the line', () => {
  const root = project();
  const [owner, aborted, next] = [who('aaaa1111'), who('highhigh', 'high'), who('lowlowlo', 'low')];
  tryClaim(root, owner, T('x.js'), { now: NOW });
  putWait(root, aborted, T('x.js'), NOW + 10);
  releaseSession(root, 'highhigh', { now: NOW + 20 });
  assert.deepEqual(activeWaits(root, { now: NOW + 30 }), []);
  releaseSession(root, 'aaaa1111', { now: NOW + 40 });
  assert.equal(tryClaim(root, next, T('x.js'), { now: NOW + 50 }).state, 'granted', 'not queued behind a chat that is gone');
});

test('a claim nobody has touched for the stale limit is taken over', () => {
  const root = project();
  const [a, b] = [who('aaaa1111'), who('bbbb2222')];
  tryClaim(root, a, T('x.js'), { now: NOW, staleMs: 5000 });
  assert.equal(tryClaim(root, b, T('x.js'), { now: NOW + 4999, staleMs: 5000 }).state, 'held');
  assert.equal(tryClaim(root, b, T('x.js'), { now: NOW + 5001, staleMs: 5000 }).state, 'granted');
  assert.equal(tryClaim(root, a, T('x.js'), { now: NOW + 5002, staleMs: 5000 }).state, 'held', 'and the old owner now waits like anyone');
});

test('damaged claim files read as "free"; a claim without an owner is not an owner', () => {
  const root = project();
  const file = write(entryPath(root, 'claims', T('x.js').key), '{ not json');
  assert.equal(tryClaim(root, who('aaaa1111'), T('x.js'), { now: NOW }).state, 'granted');
  fs.writeFileSync(file, JSON.stringify({ file: 'x.js' }));
  assert.equal(tryClaim(root, who('bbbb2222'), T('x.js'), { now: NOW }).state, 'granted');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).session, 'bbbb2222');
});

test('when the file frees up, the waiter with the higher priority gets it, and the others keep waiting', () => {
  const root = project();
  const [a, low, high] = [who('aaaa1111'), who('lowlowlo', 'low'), who('highhigh', 'high')];
  tryClaim(root, a, T('x.js'), { now: NOW });
  putWait(root, low, T('x.js'), NOW + 100);
  putWait(root, high, T('x.js'), NOW + 900); // asked last, but its task matters more
  releaseSession(root, 'aaaa1111', { now: NOW + 1000 });
  const queued = tryClaim(root, low, T('x.js'), { now: NOW + 1001 });
  assert.equal(queued.state, 'queued');
  assert.equal(queued.ahead.session, 'highhigh');
  assert.equal(tryClaim(root, high, T('x.js'), { now: NOW + 1002 }).state, 'granted');
  assert.equal(tryClaim(root, low, T('x.js'), { now: NOW + 1003 }).state, 'held', 'now it waits for the new owner');
});

test('equal priority: whoever asked first goes first; a waiter that stopped asking loses its place', () => {
  const root = project();
  const [early, late] = [who('earlyear'), who('latelate')];
  putWait(root, early, T('x.js'), NOW + 100);
  putWait(root, late, T('x.js'), NOW + 200);
  assert.equal(tryClaim(root, late, T('x.js'), { now: NOW + 250, activeMs: 6000 }).state, 'queued');
  assert.equal(tryClaim(root, early, T('x.js'), { now: NOW + 251, activeMs: 6000 }).state, 'granted');
  releaseSession(root, 'earlyear', { now: NOW + 300 });
  putWait(root, early, T('x.js'), NOW + 300);
  assert.equal(tryClaim(root, late, T('x.js'), { now: NOW + 300 + 6001, activeMs: 6000 }).state, 'granted', 'the earlier waiter went quiet, so it no longer holds the line');
});

test('putWait keeps the time a session first asked for a file, across retries, and starts again for a new file', () => {
  const root = project();
  const a = who('aaaa1111');
  putWait(root, a, T('x.js'), NOW);
  assert.equal(putWait(root, a, T('x.js'), NOW + 5000).since, NOW);
  assert.equal(putWait(root, a, T('y.js'), NOW + 6000).since, NOW + 6000);
  assert.deepEqual(activeWaits(root, { now: NOW + 6100, activeMs: 6000 }).map((w) => w.file), ['y.js']);
});

// ---- the guard (hold loop) with a fake clock ----

/** A clock and a sleep that move together, so a hold takes no real time. `at` runs things at chosen moments. */
function fakeTime(start = NOW) {
  let now = start;
  const timers = [];
  return {
    clock: () => now,
    sleep: async (ms) => {
      now += ms;
      for (const t of timers.filter((x) => !x.done && x.when <= now)) {
        t.done = true;
        t.fn();
      }
    },
    at: (ms, fn) => timers.push({ when: start + ms, fn, done: false }),
    advance: (ms) => (now += ms),
  };
}
const opts = (root, time, extra = {}) => ({ root, clock: time.clock, sleep: time.sleep, hold: 1000, poll: 100, staleMs: 300_000, activeMs: 6000, ...extra });

test('enforce: a free file is allowed at once; a busy one is held until the owner finishes, then allowed', async () => {
  const root = project();
  const time = fakeTime();
  const [a, b] = [who('aaaa1111'), who('bbbb2222')];
  assert.deepEqual(await guardEdit({ ...opts(root, time), who: a, target: T('x.js'), mode: 'enforce' }), { allow: true, waitedMs: 0 });
  time.at(450, () => releaseSession(root, 'aaaa1111', { now: time.clock() }));
  const r = await guardEdit({ ...opts(root, time), who: b, target: T('x.js'), mode: 'enforce' });
  assert.equal(r.allow, true);
  assert.ok(r.waitedMs >= 450 && r.waitedMs <= 600, `waited ${r.waitedMs} ms`);
  assert.equal(listClaims(root, { now: time.clock() })[0].session, 'bbbb2222');
  assert.deepEqual(activeWaits(root, { now: time.clock(), activeMs: 6000 }), [], 'no wait left behind');
});

test('enforce: still busy when the hold runs out, so the edit is refused with the owner named; the retry keeps its place', async () => {
  const root = project();
  const time = fakeTime();
  const [a, b] = [who('aaaa1111', 'high', { task: 'T-004' }), who('bbbb2222')];
  await guardEdit({ ...opts(root, time), who: a, target: T('x.js'), mode: 'enforce' });
  const first = await guardEdit({ ...opts(root, time), who: b, target: T('x.js'), mode: 'enforce' });
  assert.equal(first.allow, false);
  assert.equal(first.why, 'held');
  assert.equal(first.holder.session, 'aaaa1111');
  assert.equal(first.holder.task, 'T-004');
  const since = activeWaits(root, { now: time.clock(), activeMs: 6000 })[0].since;
  time.advance(2000);
  const second = await guardEdit({ ...opts(root, time), who: b, target: T('x.js'), mode: 'enforce' });
  assert.equal(second.allow, false);
  assert.equal(activeWaits(root, { now: time.clock(), activeMs: 6000 })[0].since, since, 'same place in line');
  assert.ok(readJournal(root, 10).some((e) => e.kind === 'coord' && e.event === 'held' && e.file === 'x.js'));
});

test('enforce: with a waiter of higher priority ahead, a free file is still held back for it', async () => {
  const root = project();
  const time = fakeTime();
  putWait(root, who('highhigh', 'high'), T('x.js'), time.clock());
  const r = await guardEdit({ ...opts(root, time, { hold: 300 }), who: who('lowlowlo', 'low'), target: T('x.js'), mode: 'enforce' });
  assert.equal(r.allow, false);
  assert.equal(r.holder.session, 'highhigh');
  assert.equal(r.queued, true);
});

test('watch: never held, never claims on top of the owner, and notes each conflict once', async () => {
  const root = project();
  const time = fakeTime();
  const [a, b] = [who('aaaa1111', 'high', { task: 'T-004' }), who('bbbb2222')];
  await guardEdit({ ...opts(root, time), who: a, target: T('x.js'), mode: 'watch' });
  const before = time.clock();
  for (let i = 0; i < 3; i++) {
    const r = await guardEdit({ ...opts(root, time), who: b, target: T('x.js'), mode: 'watch' });
    assert.equal(r.allow, true);
    assert.equal(r.conflict.session, 'aaaa1111');
  }
  assert.equal(time.clock(), before, 'it never waited');
  assert.equal(listClaims(root, { now: time.clock() })[0].session, 'aaaa1111', 'the first owner keeps the claim');
  const noted = readJournal(root, 20).filter((e) => e.kind === 'coord' && e.event === 'conflict');
  assert.equal(noted.length, 1, 'one line, not one per edit');
  assert.deepEqual([noted[0].file, noted[0].mode, noted[0].who.session, noted[0].holder.session, noted[0].holder.priority], ['x.js', 'watch', 'bbbb2222', 'aaaa1111', 'high']);
  assert.deepEqual(activeWaits(root, { now: time.clock(), activeMs: 6000 }), [], 'a watching session never makes anyone queue');
});

test('deadlock: two agents each hold what the other wants. The one that asked later steps back, the other goes on', async () => {
  const root = project();
  const time = fakeTime();
  const [a, b] = [who('aaaa1111'), who('bbbb2222')];
  await guardEdit({ ...opts(root, time), who: a, target: T('f1.js'), mode: 'enforce' });
  await guardEdit({ ...opts(root, time), who: b, target: T('f2.js'), mode: 'enforce' });
  const pa = guardEdit({ ...opts(root, time), who: a, target: T('f2.js'), mode: 'enforce' }); // A asks first
  time.advance(10);
  const pb = guardEdit({ ...opts(root, time), who: b, target: T('f1.js'), mode: 'enforce' });
  const [ra, rb] = await Promise.all([pa, pb]);
  assert.equal(rb.allow, false);
  assert.equal(rb.why, 'deadlock');
  assert.equal(rb.winner.session, 'aaaa1111');
  assert.deepEqual(rb.dropped, ['f2.js'], 'B gave up only the file A was waiting for');
  assert.equal(ra.allow, true);
  const owners = Object.fromEntries(listClaims(root, { now: time.clock() }).map((c) => [c.file, c.session]));
  assert.deepEqual(owners, { 'f1.js': 'aaaa1111', 'f2.js': 'aaaa1111' });
});

test('deadlock: priority decides who steps back, whoever asked first', async () => {
  const root = project();
  const time = fakeTime();
  const [low, high] = [who('lowlowlo', 'low'), who('highhigh', 'high')];
  await guardEdit({ ...opts(root, time), who: low, target: T('f1.js'), mode: 'enforce' });
  await guardEdit({ ...opts(root, time), who: high, target: T('f2.js'), mode: 'enforce' });
  const pl = guardEdit({ ...opts(root, time), who: low, target: T('f2.js'), mode: 'enforce' }); // low asks first
  time.advance(10);
  const ph = guardEdit({ ...opts(root, time), who: high, target: T('f1.js'), mode: 'enforce' });
  const [rl, rh] = await Promise.all([pl, ph]);
  assert.equal(rl.allow, false);
  assert.equal(rl.why, 'deadlock');
  assert.equal(rh.allow, true, 'the high-priority agent gets f1 once low gave it up');
});
