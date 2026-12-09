import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tempDir, write, read, cli, sandboxEnv, BIN } from './support.js';
import { addTask, listTasks, setStatus, movePriority, editTask, removeTask, getTask, statusOf, taskSummary, taskPriority, taskLine, TASKS_FILE } from '../src/tasks/store.js';
import { UsageError } from '../src/core/args.js';

/** A folder that looks like an aca project to the CLI (only the config file's existence matters here). */
function project() {
  const root = tempDir('aca-tasks-');
  write(path.join(root, '.aca', 'config.json'), '{}\n');
  return root;
}
const fileOf = (root) => path.join(root, TASKS_FILE);
const env = () => sandboxEnv(tempDir('aca-home-'));

test('the first task creates mem/TASKS.md; ids count up; priority defaults to medium', () => {
  const root = project();
  assert.deepEqual(addTask(root, { title: 'first' }), { id: 'T-001', title: 'first', priority: 'medium', status: 'open' });
  assert.equal(addTask(root, { title: 'second', priority: 'high' }).id, 'T-002');
  const text = read(fileOf(root));
  assert.match(text, /^# Tasks\n/);
  assert.ok(!text.includes('\r'), 'LF');
  assert.match(text, /## High\n\n- \[ \] T-002 second\n\n## Medium\n\n- \[ \] T-001 first\n\n## Low\n$/);
});

test('the file keeps the format: one line per task, newest at the bottom of its priority', () => {
  const root = project();
  addTask(root, { title: 'a', priority: 'high' });
  addTask(root, { title: 'b', priority: 'low' });
  addTask(root, { title: 'c', priority: 'medium' });
  addTask(root, { title: 'd', priority: 'high', body: 'why it matters\nsecond line' });
  const body = read(fileOf(root)).split('## High')[1];
  assert.equal(body, '\n\n- [ ] T-001 a\n- [ ] T-004 d\n  why it matters\n  second line\n\n## Medium\n\n- [ ] T-003 c\n\n## Low\n\n- [ ] T-002 b\n');
});

test('list orders by priority then id, hides done work unless asked, and carries the body', () => {
  const root = project();
  addTask(root, { title: 'low one', priority: 'low' });
  addTask(root, { title: 'high one', priority: 'high', body: 'details' });
  addTask(root, { title: 'medium one' });
  setStatus(root, ['T-003'], 'done');
  assert.deepEqual(listTasks(root).map((t) => [t.id, t.priority, t.status]), [['T-002', 'high', 'open'], ['T-001', 'low', 'open']]);
  assert.equal(listTasks(root)[0].body, 'details');
  assert.deepEqual(listTasks(root, { all: true }).map((t) => t.id), ['T-002', 'T-003', 'T-001']);
  assert.deepEqual(listTasks(project()), [], 'no file, no tasks');
});

test('start, done and priority change one line and move the task with its body', () => {
  const root = project();
  addTask(root, { title: 'work', priority: 'low', body: 'notes' });
  addTask(root, { title: 'other' });
  assert.equal(setStatus(root, ['T-001'], 'doing')[0].status, 'doing');
  assert.match(read(fileOf(root)), /- \[~\] T-001 work\n {2}notes/);
  assert.deepEqual(movePriority(root, 'T-001', 'high'), { id: 'T-001', title: 'work', priority: 'high', status: 'doing' });
  const text = read(fileOf(root));
  assert.match(text, /## High\n\n- \[~\] T-001 work\n {2}notes\n\n## Medium\n\n- \[ \] T-002 other/);
  assert.doesNotMatch(text.split('## Low')[1], /T-001/);
  setStatus(root, ['T-001', 'T-002'], 'done');
  assert.deepEqual(listTasks(root), []);
  assert.deepEqual(movePriority(root, 'T-002', 'medium').priority, 'medium', 'same priority is a no-op');
});

test('a task can be named as T-001, t-1, 1 or 001; unknown ones and bad priorities are usage errors', () => {
  const root = project();
  addTask(root, { title: 'x' });
  for (const ref of ['T-001', 't-1', '1', '001']) assert.equal(setStatus(root, [ref], 'doing')[0].id, 'T-001');
  assert.throws(() => setStatus(root, ['T-009'], 'done'), (e) => e instanceof UsageError && /No task "T-009"/.test(e.message));
  assert.throws(() => setStatus(root, ['T-001', 'nope'], 'done'), UsageError);
  assert.equal(listTasks(root, { all: true })[0].status, 'doing', 'nothing was applied when one name was wrong');
  assert.throws(() => addTask(root, { title: 'y', priority: 'urgent' }), /high, medium or low/);
  assert.throws(() => addTask(root, { title: '  ' }), /title is required/);
  assert.throws(() => movePriority(root, 'T-001', 'now'), UsageError);
});

test('ids are never reused after a task is done', () => {
  const root = project();
  addTask(root, { title: 'one' });
  setStatus(root, ['T-001'], 'done');
  assert.equal(addTask(root, { title: 'two' }).id, 'T-002');
});

test('a hand-edited file works: free text stays, lines without an id get one, CRLF and heading case survive', () => {
  const root = project();
  write(fileOf(root), '# Tasks\r\n\r\nMy own intro.\r\n\r\n## high\r\n\r\n- [ ] ship the thing\r\n- [x] T-007 old news\r\n\r\n## Notes\r\n\r\n- [ ] not a task, wrong section\r\n');
  assert.deepEqual(listTasks(root).map((t) => [t.id, t.title]), [[null, 'ship the thing']]);
  assert.equal(addTask(root, { title: 'next', priority: 'high' }).id, 'T-009');
  const text = read(fileOf(root));
  assert.ok(text.includes('My own intro.'));
  assert.ok(text.includes('- [ ] T-008 ship the thing'), 'numbered after the highest id in the file');
  assert.ok(text.includes('- [ ] not a task, wrong section'), 'other sections are left alone');
  assert.ok(/\r\n/.test(text) && !/[^\r]\n/.test(text), 'still CRLF all the way');
  assert.deepEqual(listTasks(root).map((t) => t.id), ['T-008', 'T-009']);
});

test('summary and priority lookup feed the brief and the edit guard', () => {
  const root = project();
  assert.equal(taskSummary(root), null);
  addTask(root, { title: 'urgent fix', priority: 'high' });
  addTask(root, { title: 'tidy up', priority: 'low' });
  addTask(root, { title: 'another', priority: 'high' });
  const summary = taskSummary(root);
  assert.deepEqual(summary.counts, { high: 2, medium: 0, low: 1 });
  assert.equal(summary.open, 3);
  assert.deepEqual(summary.top, { id: 'T-001', title: 'urgent fix', priority: 'high' });
  assert.equal(taskPriority(root, 'T-002'), 'low');
  assert.equal(taskPriority(root, 't-3'), 'high');
  setStatus(root, ['T-001'], 'done');
  assert.equal(taskPriority(root, 'T-001'), null, 'done work has no priority to compete with');
  assert.equal(taskPriority(root, 'T-099'), null);
  assert.equal(taskSummary(root).top.id, 'T-003');
  assert.equal(taskLine(root), 'Tasks: 1 high, 1 low open. Top: T-003 [high] another');
  assert.equal(taskLine(root, '4f2a91c0'), 'Tasks: 1 high, 1 low open. Top: T-003 [high] another. Your session id: 4f2a91c0');
  setStatus(root, ['T-002', 'T-003'], 'done');
  assert.equal(taskLine(root, '4f2a91c0'), '', 'nothing open, nothing to say');
});

// ---- the command ----

test('aca task: add, list, start, done, priority', () => {
  const root = project();
  const run = (...args) => cli(['task', ...args], { cwd: root, env: env() });
  assert.match(run('add', 'Fix the login redirect', '--priority', 'high').out, /added T-001 \[high\] Fix the login redirect/);
  assert.match(run('add', 'Update the README', '-p', 'low').out, /added T-002 \[low\]/);
  assert.match(run('add', 'Add rate limiting').out, /added T-003 \[medium\]/);
  assert.equal(run('list').out, 'High\n  T-001  Fix the login redirect\nMedium\n  T-003  Add rate limiting\nLow\n  T-002  Update the README\n3 open (1 high, 1 medium, 1 low)\n');
  assert.match(run('start', 'T-003').out, /started T-003/);
  assert.match(run('list').out, /T-003 {2}Add rate limiting \[in progress\]/);
  assert.match(run('priority', 'T-002', 'high').out, /T-002 is now high/);
  assert.match(run('done', 'T-001', 'T-003').out, /done T-001, T-003/);
  assert.equal(run('list').out, 'High\n  T-002  Update the README\n1 open (1 high) \u00b7 2 done\n');
});

test('aca task list --json keeps stdout clean and complete', () => {
  const root = project();
  cli(['task', 'add', 'one', '--priority', 'high', '--body', 'why'], { cwd: root, env: env() });
  const r = cli(['task', 'list', '--json'], { cwd: root, env: env() });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out), { open: 1, counts: { high: 1, medium: 0, low: 0 }, tasks: [{ id: 'T-001', title: 'one', status: 'open', priority: 'high', body: 'why' }] });
  assert.equal(r.err, '');
});

test('aca task: mistakes are usage errors (exit 2) with the next step in the message', () => {
  const root = project();
  const run = (...args) => cli(['task', ...args], { cwd: root, env: env() });
  assert.equal(run().code, 2);
  assert.equal(run('frobnicate').code, 2);
  assert.match(run('done', 'T-5').err, /No task "T-5".*aca task list/s);
  assert.match(run('add').err, /title is required/);
  assert.match(run('add', 'x', '--priority', 'asap').err, /high, medium or low/);
  assert.match(run('priority', 'T-1').err, /Usage: aca task priority/);
  const outside = cli(['task', 'list'], { cwd: tempDir('aca-none-'), env: env() });
  assert.equal(outside.code, 2);
  assert.match(outside.err, /aca init/);
  assert.equal(run('--help').code, 0);
});

test('aca task start --session ties the task to that agent session (the edit guard reads it)', () => {
  const root = project();
  cli(['task', 'add', 'big one', '-p', 'high'], { cwd: root, env: env() });
  const r = cli(['task', 'start', 'T-001', '--session', '4f2a91c0-aaaa-bbbb-cccc-1234567890ab'], { cwd: root, env: env() });
  assert.match(r.out, /started T-001 for session 4f2a91c0/);
  const saved = JSON.parse(read(path.join(root, '.aca', 'state', 'coord', 'sessions', '4f2a91c0.json')));
  assert.equal(saved.task, 'T-001');
});

test('parallel `aca task add` calls lose nothing and never share an id', { timeout: 120_000 }, async () => {
  const root = project();
  const home = env();
  const add = (n) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, 'task', 'add', `parallel ${n}`], { cwd: root, env: home, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (c) => (c === 0 ? resolve() : reject(new Error(err))));
  });
  await Promise.all(Array.from({ length: 6 }, (_, n) => add(n)));
  const tasks = listTasks(root);
  assert.equal(tasks.length, 6);
  assert.equal(new Set(tasks.map((t) => t.id)).size, 6);
  assert.deepEqual(tasks.map((t) => t.title).sort(), Array.from({ length: 6 }, (_, n) => `parallel ${n}`));
});

test('stopped is a status: `[-]` in the file, off the open list, still listed with --all', () => {
  const root = project();
  addTask(root, { title: 'a', priority: 'high' });
  addTask(root, { title: 'b', priority: 'high' });
  assert.equal(setStatus(root, ['T-001'], 'stopped')[0].status, 'stopped');
  assert.match(read(fileOf(root)), /- \[-\] T-001 a/);
  assert.deepEqual(listTasks(root).map((t) => t.id), ['T-002']);
  assert.deepEqual(listTasks(root, { all: true }).map((t) => t.status), ['stopped', 'open']);
  assert.equal(taskSummary(root).top.id, 'T-002');
  assert.equal(taskPriority(root, 'T-001'), null, 'stopped work does not compete for files');
  assert.equal(setStatus(root, ['T-001'], 'open')[0].status, 'open');
});

test('status names: pending, in-progress, complete and stop are accepted; others are usage errors', () => {
  assert.deepEqual(['pending', 'in-progress', 'complete', 'stop', 'done'].map(statusOf), ['open', 'doing', 'done', 'stopped', 'done']);
  assert.throws(() => statusOf('later'), /pending, in-progress, done or stopped/);
});

test('edit changes the title and/or notes in place; show reads one task', () => {
  const root = project();
  addTask(root, { title: 'old', body: 'note one\nnote two' });
  addTask(root, { title: 'other' });
  editTask(root, 'T-001', { title: 'new title' });
  assert.equal(getTask(root, 'T-001').body, 'note one\nnote two', 'notes kept when only the title changes');
  editTask(root, 'T-001', { body: 'fresh' });
  assert.deepEqual(getTask(root, 't-1'), { id: 'T-001', title: 'new title', priority: 'medium', status: 'open', body: 'fresh' });
  editTask(root, 'T-001', { body: '' });
  assert.equal(getTask(root, 'T-001').body, '');
  assert.equal(getTask(root, 'T-002').title, 'other');
  assert.throws(() => editTask(root, 'T-001', {}), /Nothing to change/);
  assert.throws(() => editTask(root, 'T-001', { title: ' ' }), /cannot be empty/);
});

test('rm deletes tasks with their notes, checks every name first, leaves the rest alone', () => {
  const root = project();
  addTask(root, { title: 'a', body: 'notes' });
  addTask(root, { title: 'b' });
  addTask(root, { title: 'c' });
  assert.throws(() => removeTask(root, ['T-001', 'T-009']), UsageError);
  assert.equal(listTasks(root).length, 3, 'nothing removed when one name was wrong');
  assert.deepEqual(removeTask(root, ['T-001', 'T-003']).map((t) => t.id), ['T-001', 'T-003']);
  assert.deepEqual(listTasks(root).map((t) => t.id), ['T-002']);
  assert.ok(!read(fileOf(root)).includes('notes'));
});

test('aca task: show, edit, stop, status, rm and list --status', () => {
  const root = project();
  const run = (...args) => cli(['task', ...args], { cwd: root, env: env() });
  run('add', 'Write docs', '--body', 'for v1');
  run('add', 'Try the old API');
  assert.match(run('show', 'T-001').out, /^T-001 \[medium\] Write docs \(open\)\nfor v1\n$/);
  assert.match(run('edit', 'T-001', '--title', 'Write the docs').out, /edited T-001 \[medium\] Write the docs/);
  assert.match(run('stop', 'T-002').out, /stopped T-002/);
  assert.equal(run('list').out, 'Medium\n  T-001  Write the docs\n1 open (1 medium) \u00b7 1 stopped\n');
  assert.equal(run('list', '--status', 'stopped').out, 'Medium\n  T-002  Try the old API [stopped]\n1 open (1 medium) \u00b7 1 stopped\n');
  assert.match(run('status', 'T-001', 'in-progress').out, /T-001 is now doing/);
  assert.match(run('status', 'T-001', 'complete').out, /T-001 is now done/);
  assert.match(run('status', 'T-001', 'later').err, /pending, in-progress, done or stopped/);
  assert.match(run('rm', 'T-001', 'T-002').out, /removed T-001, T-002/);
  assert.match(run('list').out, /No open tasks/);
  assert.equal(run('rm').code, 2);
});
