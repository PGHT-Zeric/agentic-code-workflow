// The edit guard with real processes: every hook call below is its own `aca hook cursor ...` process,
// started at the same time as the others, the way two agents would call it. Waiting is tied to what the
// processes have done (a wait entry appears), not to a fixed number of milliseconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { A, B, guardedProject, hookProc, until, isWaiting, pendingAfter, claims } from './coordfix.js';
import { addTask } from '../src/tasks/store.js';
import { declareTask } from '../src/coord/session.js';
import { readJournal } from '../src/memory/journal.js';

const ENFORCE = { ACA_COORD: 'enforce', ACA_COORD_POLL_MS: '20' };
const LONG = { ...ENFORCE, ACA_COORD_HOLD_MS: '30000' };
const ALLOW = { permission: 'allow' };
const coordEvents = (root, event) => readJournal(root, 100).filter((e) => e.kind === 'coord' && e.event === event);

test('a second agent is held until the first agent\'s turn ends, then goes ahead', async () => {
  const { root, env } = guardedProject();
  assert.deepEqual((await hookProc(root, env, 'edit', A, { more: LONG })).json, ALLOW);
  const second = hookProc(root, env, 'edit', B, { more: LONG });
  await until(() => isWaiting(root, 'bbbb2222'), 'the second agent to be held');
  assert.equal(await pendingAfter(second, 300), true, 'still held: the first agent has not finished');
  assert.deepEqual(claims(root), [['src.js', 'aaaa1111']]);

  assert.deepEqual((await hookProc(root, env, 'stop', A)).json, {});
  const done = await second;
  assert.deepEqual(done.json, ALLOW);
  assert.ok(done.ms >= 300, `it really waited (${done.ms} ms)`);
  assert.deepEqual(claims(root), [['src.js', 'bbbb2222']], 'the file is now the second agent\'s');
  assert.equal(coordEvents(root, 'waited').length, 1);
});

test('a hold that runs out refuses with words the agent can act on, and the first agent is not disturbed', async () => {
  const { root, env } = guardedProject();
  await hookProc(root, env, 'edit', A, { more: ENFORCE });
  const refused = await hookProc(root, env, 'edit', B, { more: { ...ENFORCE, ACA_COORD_HOLD_MS: '500' } });
  assert.equal(refused.code, 0, 'a refusal is an answer, not a crash');
  assert.equal(refused.json.permission, 'deny');
  assert.match(refused.json.agent_message, /being edited by another agent \(cursor session aaaa1111\)/);
  assert.equal(refused.json.user_message, refused.json.agent_message, 'the model reads the user message in Cursor');
  assert.ok(refused.ms >= 500, `it held for the whole time first (${refused.ms} ms)`);
  assert.deepEqual(claims(root), [['src.js', 'aaaa1111']]);
  assert.equal(coordEvents(root, 'held').length, 1);
});

test('when the owner is done, the higher task priority goes first, not whoever asked first', async () => {
  const { root, env } = guardedProject();
  addTask(root, { title: 'urgent fix', priority: 'high' }); // T-001
  addTask(root, { title: 'tidy later', priority: 'low' }); // T-002
  declareTask(root, 'hhhh3333', 'T-001');
  declareTask(root, 'llll4444', 'T-002');
  await hookProc(root, env, 'edit', A, { more: LONG });

  const low = hookProc(root, env, 'edit', 'llll4444-0000', { more: LONG });
  await until(() => isWaiting(root, 'llll4444'), 'the low-priority agent to be held (it asked first)');
  const high = hookProc(root, env, 'edit', 'hhhh3333-0000', { more: LONG });
  await until(() => isWaiting(root, 'hhhh3333'), 'the high-priority agent to be held');

  await hookProc(root, env, 'stop', A);
  assert.deepEqual((await high).json, ALLOW, 'the urgent task went first');
  assert.deepEqual(claims(root), [['src.js', 'hhhh3333']]);
  assert.equal(await pendingAfter(low, 400), true, 'the low-priority agent keeps waiting while the urgent one works');

  await hookProc(root, env, 'stop', 'hhhh3333-0000');
  assert.deepEqual((await low).json, ALLOW, 'and goes next');
  assert.deepEqual(claims(root), [['src.js', 'llll4444']]);
});

test('two agents that each hold what the other wants: one steps back, the other finishes', async () => {
  const { root, env } = guardedProject();
  await hookProc(root, env, 'edit', A, { file: 'one.js', more: ENFORCE });
  await hookProc(root, env, 'edit', B, { file: 'two.js', more: ENFORCE });

  const first = hookProc(root, env, 'edit', A, { file: 'two.js', more: LONG });
  const second = hookProc(root, env, 'edit', B, { file: 'one.js', more: LONG });
  const results = await Promise.all([first, second]);

  const allowed = results.filter((r) => r.json.permission === 'allow');
  const stepped = results.filter((r) => r.json.permission === 'deny');
  assert.equal(allowed.length, 1, JSON.stringify(results.map((r) => r.json)));
  assert.equal(stepped.length, 1);
  assert.match(stepped[0].json.agent_message, /deadlock/);
  assert.match(stepped[0].json.agent_message, /Skip two\.js|Skip one\.js/);
  assert.ok(Math.max(...results.map((r) => r.ms)) < 15_000, 'nobody sat out the whole hold: the deadlock was found at once');
  assert.equal(coordEvents(root, 'yield').length, 1);
  assert.equal(claims(root).length, 2, 'the winner holds both files, the loser none');
  assert.equal(new Set(claims(root).map(([, session]) => session)).size, 1);
});

test('several agents reaching for one new file at the same moment: exactly one gets it', async () => {
  const { root, env } = guardedProject();
  const sessions = ['s1s1s1s1', 's2s2s2s2', 's3s3s3s3', 's4s4s4s4', 's5s5s5s5', 's6s6s6s6'];
  const results = await Promise.all(sessions.map((s) => hookProc(root, env, 'edit', `${s}-0000`, { file: 'fresh.js', more: { ...ENFORCE, ACA_COORD_HOLD_MS: '300' } })));
  const winners = results.filter((r) => r.json.permission === 'allow');
  assert.equal(winners.length, 1, JSON.stringify(results.map((r) => r.json.permission)));
  assert.equal(claims(root).length, 1);
  assert.equal(results.filter((r) => r.json.permission === 'deny').length, sessions.length - 1);
});

test('watch mode with real processes: nobody waits, the overlap is written down once', async () => {
  const { root, env } = guardedProject();
  const watch = { ACA_COORD: 'watch' };
  await hookProc(root, env, 'edit', A, { more: watch });
  const [b1, b2] = await Promise.all([hookProc(root, env, 'edit', B, { more: watch }), hookProc(root, env, 'edit', B, { more: watch })]);
  assert.deepEqual([b1.json, b2.json], [ALLOW, ALLOW]);
  assert.ok(Math.max(b1.ms, b2.ms) < 10_000);
  assert.equal(isWaiting(root, 'bbbb2222'), false, 'a watching agent never counts as waiting');
  assert.deepEqual(claims(root), [['src.js', 'aaaa1111']]);
  assert.ok(coordEvents(root, 'conflict').length >= 1, 'the overlap is in the journal');
});

test('a chat that dies without a stop hook cannot lock anyone out forever', async () => {
  const { root, env } = guardedProject();
  await hookProc(root, env, 'edit', A, { more: ENFORCE });
  const short = { ...ENFORCE, ACA_COORD_HOLD_MS: '200' };
  assert.equal((await hookProc(root, env, 'edit', B, { more: short })).json.permission, 'deny', 'a fresh claim holds the file');
  await new Promise((r) => setTimeout(r, 450)); // nobody touches the claim, so it is at least this old
  const aged = await hookProc(root, env, 'edit', B, { more: { ...short, ACA_COORD_STALE_MS: '300' } });
  assert.deepEqual(aged.json, ALLOW, 'the claim went stale, so the file is free');
  assert.deepEqual(claims(root), [['src.js', 'bbbb2222']]);
});
