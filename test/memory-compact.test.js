// `aca mem compact`: shrink the memory files agents read often, losing nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, write, read, cli, sandboxEnv } from './support.js';
import { splitStatus, splitTasks, planCompact } from '../src/memory/compact.js';
import { runPlan } from '../src/core/plan.js';
import { searchMem } from '../src/memory/store.js';
import { addTask, TASKS_FILE } from '../src/tasks/store.js';

const ACTIVE = `# Active context

Updated: 2026-12-01

## Task
Ship it.

## Status
- one
- two
  more about two
- three

- four
- five

## Next
1. Do the next thing.
`;

const TASKS = `# Tasks

## High

- [x] T-001 Done high
  detail of the done one
- [ ] T-002 Still open
  its detail

## Low

- [X] T-003 Done low
`;

/** A folder that looks like an aca project, with the two memory files. */
function project({ active = ACTIVE, tasks = TASKS } = {}) {
  const root = tempDir('aca-compact-');
  write(path.join(root, '.aca', 'config.json'), '{}\n');
  if (active !== null) write(path.join(root, 'mem', 'ACTIVE_CONTEXT.md'), active);
  if (tasks !== null) write(path.join(root, TASKS_FILE), tasks);
  return root;
}

const lines = (text) => text.split('\n').filter((l) => l.trim());

test('splitStatus keeps the newest items as written and moves the rest with their detail lines', () => {
  const res = splitStatus(ACTIVE, 3);
  assert.equal(res.count, 2);
  assert.deepEqual(res.moved, ['- one', '- two', '  more about two']);
  assert.match(res.text, /## Status\n\n- three\n\n- four\n- five\n\n## Next\n1\. Do the next thing\.\n$/);
  assert.match(res.text, /^# Active context\n\nUpdated: 2026-12-01\n\n## Task\nShip it\.\n/);
  assert.equal(splitStatus(ACTIVE, 5), null, 'nothing to move');
  assert.equal(splitStatus('# Active\n\n## Task\nx\n', 0), null, 'no Status section');
});

test('splitStatus keeps CRLF files CRLF', () => {
  const res = splitStatus(ACTIVE.replace(/\n/g, '\r\n'), 1);
  assert.ok(!/[^\r]\n/.test(res.text), 'every line ends with CRLF');
});

test('splitTasks moves done tasks with their indented detail, and keeps open ones', () => {
  const res = splitTasks(TASKS);
  assert.equal(res.count, 2);
  assert.deepEqual(res.moved, ['- [x] T-001 Done high', '  detail of the done one', '- [X] T-003 Done low']);
  assert.match(res.text, /## High\n\n- \[ \] T-002 Still open\n  its detail\n\n## Low\n\n$/);
  assert.equal(splitTasks('# Tasks\n\n- [ ] T-001 open\n'), null);
});

test('compact loses no line: every line is in the shrunk file or the archive', async () => {
  const root = project();
  const before = [...lines(ACTIVE), ...lines(TASKS)];
  const plan = planCompact(root, { keep: 2, date: '2026-12-09' });
  assert.equal(plan.archive, 'mem/archive/2026-12.md');
  assert.deepEqual(plan.changes.map((c) => [c.file, c.count]), [['mem/ACTIVE_CONTEXT.md', 3], [TASKS_FILE, 2]]);
  assert.ok(plan.changes.every((c) => c.after < c.before));
  await runPlan(plan.ops, { backup: { save() {} } });

  const after = [read(path.join(root, 'mem', 'ACTIVE_CONTEXT.md')), read(path.join(root, TASKS_FILE)), read(path.join(root, plan.archive))].flatMap(lines);
  for (const line of before) assert.ok(after.includes(line), `kept: ${line}`);
  assert.match(read(path.join(root, plan.archive)), /^---\ntitle: Archive 2026-12\ntype: archive\n---\n/);
  assert.deepEqual(planCompact(root, { keep: 2 }).ops, [], 'a second run has nothing to do');
});

test('a dry run writes nothing', async () => {
  const root = project();
  await runPlan(planCompact(root, { keep: 0 }).ops, { dryRun: true });
  assert.equal(read(path.join(root, 'mem', 'ACTIVE_CONTEXT.md')), ACTIVE);
  assert.ok(!fs.existsSync(path.join(root, 'mem', 'archive')));
});

test('archived memory is still found by search, typed archive', async () => {
  const root = project();
  await runPlan(planCompact(root, { keep: 0, date: '2026-12-09' }).ops, { backup: { save() {} } });
  assert.doesNotMatch(read(path.join(root, 'mem', 'ACTIVE_CONTEXT.md')), /more about two/, '--keep 0 moves every item');
  const hits = searchMem(root, {}, 'more about two');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].section.type, 'archive');
  assert.match(hits[0].section.id, /^mem\/archive\/2026-12\.md#/);
});

test('a later run appends to the month\'s archive', async () => {
  const root = project();
  await runPlan(planCompact(root, { keep: 3, date: '2026-12-09' }).ops, { backup: { save() {} } });
  write(path.join(root, TASKS_FILE), '# Tasks\n\n## Low\n\n- [x] T-004 Another\n');
  await runPlan(planCompact(root, { keep: 3, date: '2026-12-10' }).ops, { backup: { save() {} } });
  const text = read(path.join(root, 'mem', 'archive', '2026-12.md'));
  assert.match(text, /T-001 Done high[\s\S]*## 2026-12-10 done tasks from mem\/TASKS\.md\n\n- \[x\] T-004 Another\n$/);
});

test('an archived task id is never handed out again', async () => {
  const root = project({ tasks: '# Tasks\n\n## High\n\n- [ ] T-001 open\n- [x] T-007 the highest, done\n' });
  await runPlan(planCompact(root).ops, { backup: { save() {} } });
  assert.doesNotMatch(read(path.join(root, TASKS_FILE)), /T-007/);
  assert.equal(addTask(root, { title: 'new' }).id, 'T-008');
});

test('aca mem compact previews, --apply writes with a backup, and a clean tree says so', () => {
  const root = project();
  const env = sandboxEnv(tempDir('aca-home-'));
  const dry = cli(['mem', 'compact', '--keep', '2'], { cwd: root, env });
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /Compact memory \(nothing written\)/);
  assert.equal(read(path.join(root, 'mem', 'ACTIVE_CONTEXT.md')), ACTIVE);

  const done = cli(['mem', 'compact', '--keep', '2', '--apply'], { cwd: root, env });
  assert.equal(done.code, 0, done.err);
  assert.match(done.out, /Backup: \S+ {2}\(undo: aca undo \S+\)/);
  assert.ok(fs.existsSync(path.join(root, 'mem', 'archive', `${new Date().toISOString().slice(0, 7)}.md`)));

  assert.match(cli(['mem', 'compact', '--keep', '2'], { cwd: root, env }).out, /Nothing to compact/);
  assert.equal(cli(['mem', 'compact', '--keep', 'x'], { cwd: root, env }).code, 2);
});
