// The task list: mem/TASKS.md, one line per task under its priority.
//   - [ ] T-001 Fix the login redirect     open
//   - [~] T-002 Add rate limiting          in progress
//   - [x] T-003 Update the README          done
// The file stays hand-editable. Commands change single lines and leave all other text as written.

import path from 'node:path';
import { readText, writeAtomic } from '../core/fsx.js';
import { withLock } from '../core/lockdir.js';
import { UsageError } from '../core/args.js';
import { stateDir } from '../gate/state.js';

export const LEVELS = ['high', 'medium', 'low'];
export const TASKS_FILE = 'mem/TASKS.md';

const TITLES = { high: 'High', medium: 'Medium', low: 'Low' };
const STATUS = { ' ': 'open', '~': 'doing', x: 'done', X: 'done' };
const BOX = { open: ' ', doing: '~', done: 'x' };
const TASK = /^- \[([ ~xX])\][ \t]*(?:(T-\d+)\b[ \t]*)?(.*?)\s*$/;
const HEADING = /^#{1,6}\s+(.*?)\s*#*\s*$/;
const SKELETON = [
  '# Tasks',
  '',
  'One line per task under its priority: `- [ ] T-001 Title`. Add with `aca task add`. `[~]` means in progress, `[x]` done.',
  '',
  '## High',
  '',
  '## Medium',
  '',
  '## Low',
];

const digits = (id) => Number(/\d+/.exec(id ?? '')?.[0] ?? 0);
const line = (t) => `- [${BOX[t.status]}] ${t.id} ${t.title}`.trimEnd();
const publicTask = ({ id, title, priority, status }) => ({ id, title, priority, status });

/** Check a priority name. Throws a usage error that names the choices. */
export function levelOf(value) {
  const level = String(value ?? '').trim().toLowerCase();
  if (!LEVELS.includes(level)) throw new UsageError(`Priority must be high, medium or low (got "${value}").`);
  return level;
}

/** Tasks in a list of lines: where each one sits (its line and any indented notes below it) and its priority. */
function scanTasks(lines) {
  const tasks = [];
  let level = null;
  lines.forEach((text, i) => {
    const heading = HEADING.exec(text);
    if (heading) {
      const name = heading[1].toLowerCase();
      level = text.startsWith('## ') && LEVELS.includes(name) ? name : null;
      return;
    }
    const m = level ? TASK.exec(text) : null;
    if (m) tasks.push({ at: i, end: i + 1, id: m[2] ?? null, status: STATUS[m[1]], priority: level, title: m[3] });
    else if (level && tasks.length && tasks.at(-1).end === i && /^\s+\S/.test(text)) tasks.at(-1).end = i + 1;
  });
  return tasks;
}

const nextId = (tasks) => `T-${String(Math.max(0, ...tasks.map((t) => digits(t.id))) + 1).padStart(3, '0')}`;

/** Give hand-written lines an id, so every task can be named. */
function numberTasks(lines, tasks) {
  for (const t of tasks.filter((x) => !x.id)) {
    t.id = nextId(tasks);
    lines[t.at] = line(t);
  }
}

function sectionRange(lines, level) {
  const head = lines.findIndex((text) => text.startsWith('## ') && HEADING.exec(text)?.[1].toLowerCase() === level);
  if (head === -1) return null;
  const next = lines.findIndex((text, i) => i > head && HEADING.test(text));
  return { head, end: next === -1 ? lines.length : next };
}

/** Put `add` at the end of a priority's section, creating the section when it is missing. */
function insertInto(lines, level, add) {
  const range = sectionRange(lines, level);
  if (!range) {
    while (lines.length && lines.at(-1) === '') lines.pop();
    lines.push('', `## ${TITLES[level]}`, '', ...add);
    return;
  }
  let last = range.head;
  for (let i = range.head + 1; i < range.end; i++) if (lines[i].trim()) last = i;
  lines.splice(last + 1, 0, ...(last === range.head ? ['', ...add] : add));
}

/** Read, edit and write the file as one step that no other process can interleave with. */
function mutateTasks(root, edit) {
  const file = path.join(root, TASKS_FILE);
  return withLock(path.join(stateDir(root), 'locks', 'tasks'), () => {
    const text = readText(file) ?? `${SKELETON.join('\n')}\n`;
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const lines = text.split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    const tasks = scanTasks(lines);
    numberTasks(lines, tasks);
    const result = edit(lines, tasks);
    writeAtomic(file, `${lines.join(eol)}${eol}`);
    return result;
  });
}

function findTask(tasks, ref) {
  const n = /^(?:t-?)?0*(\d+)$/i.exec(String(ref).trim())?.[1];
  const found = n === undefined ? undefined : tasks.find((t) => digits(t.id) === Number(n));
  if (!found) throw new UsageError(`No task "${ref}". See: aca task list`);
  return found;
}

const bodyLines = (body) => String(body ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => `  ${l}`);

/** Add a task at the end of its priority. Returns { id, title, priority, status }. */
export function addTask(root, { title, priority = 'medium', body = '' }) {
  const clean = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new UsageError('A title is required: aca task add "<title>"');
  const level = levelOf(priority);
  return mutateTasks(root, (lines, tasks) => {
    const id = nextId(tasks);
    insertInto(lines, level, [line({ status: 'open', id, title: clean }), ...bodyLines(body)]);
    return { id, title: clean, priority: level, status: 'open' };
  });
}

/** Mark tasks open, doing or done. Every name is checked first, so a typo changes nothing. */
export function setStatus(root, refs, status) {
  return mutateTasks(root, (lines, tasks) => {
    const found = refs.map((ref) => findTask(tasks, ref));
    for (const t of found) {
      t.status = status;
      lines[t.at] = line(t);
    }
    return found.map(publicTask);
  });
}

/** Move a task, with its notes, to the end of another priority. */
export function movePriority(root, ref, priority) {
  const level = levelOf(priority);
  return mutateTasks(root, (lines, tasks) => {
    const t = findTask(tasks, ref);
    if (t.priority !== level) insertInto(lines, level, lines.splice(t.at, t.end - t.at));
    return publicTask({ ...t, priority: level });
  });
}

/** Tasks in priority order, then id order. Done tasks only with `all`. Each has `body` (the notes). */
export function listTasks(root, { all = false } = {}) {
  const text = readText(path.join(root, TASKS_FILE));
  if (text === null) return [];
  const lines = text.split(/\r?\n/);
  return scanTasks(lines)
    .filter((t) => all || t.status !== 'done')
    .map((t) => ({ ...publicTask(t), body: lines.slice(t.at + 1, t.end).map((l) => l.trim()).join('\n') }))
    .sort((a, b) => LEVELS.indexOf(a.priority) - LEVELS.indexOf(b.priority) || digits(a.id) - digits(b.id));
}

/** Open task counts per priority and the one to do first. Null when nothing is open. */
export function taskSummary(root) {
  const open = listTasks(root);
  if (!open.length) return null;
  const counts = Object.fromEntries(LEVELS.map((l) => [l, open.filter((t) => t.priority === l).length]));
  const { id, title, priority } = open[0];
  return { open: open.length, counts, top: { id, title, priority } };
}

/** The priority of an unfinished task, or null: finished or unknown work has nothing to compete with. */
export function taskPriority(root, ref) {
  try {
    return findTask(listTasks(root).filter((t) => t.id), ref).priority;
  } catch {
    return null;
  }
}

const short = (text, n = 60) => (text.length > n ? `${text.slice(0, n - 3)}...` : text);

/** One line for the session brief and `aca ctx`. Empty when nothing is open. */
export function taskLine(root, session = '') {
  const summary = taskSummary(root);
  if (!summary) return '';
  const counts = LEVELS.filter((l) => summary.counts[l]).map((l) => `${summary.counts[l]} ${l}`).join(', ');
  const { id, title, priority } = summary.top;
  return `Tasks: ${counts} open. Top: ${id ?? '(no id yet)'} [${priority}] ${short(title)}${session ? `. Your session id: ${session}` : ''}`;
}
