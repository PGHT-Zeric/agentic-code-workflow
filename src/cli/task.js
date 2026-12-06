import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { addTask, listTasks, setStatus, movePriority, LEVELS } from '../tasks/store.js';
import { sessionKey, declareTask } from '../coord/session.js';

const SPEC = {
  priority: { type: 'string', short: 'p' },
  body: { type: 'string' },
  session: { type: 'string' },
  all: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca task add "<title>" [--priority high|medium|low] [--body "<text>"]
aca task list [--all] [--json]
aca task start <id> [--session <id>]
aca task done <id>...
aca task priority <id> <high|medium|low>

The list is mem/TASKS.md: one line per task under High, Medium or Low (default medium).
--session ties a task to your agent session id (the session brief shows it). When two agents
want the same file, the one whose task has the higher priority goes first.`;

const NOTE = { open: '', doing: ' [in progress]', done: ' [done]' };
const heading = (level) => level[0].toUpperCase() + level.slice(1);
const counted = (counts) => LEVELS.filter((l) => counts[l]).map((l) => `${counts[l]} ${l}`).join(', ');

function projectRoot() {
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  return root;
}

function showTasks(root, flags) {
  const all = listTasks(root, { all: true });
  const open = all.filter((t) => t.status !== 'done');
  const shown = flags.all ? all : open;
  const counts = Object.fromEntries(LEVELS.map((l) => [l, open.filter((t) => t.priority === l).length]));
  if (flags.json) {
    say(JSON.stringify({ open: open.length, counts, tasks: shown }, null, 2));
    return 0;
  }
  if (!shown.length) {
    say(`No open tasks${all.length ? ` (${all.length} done)` : ''}. Add one: aca task add "<title>" --priority high`);
    return 0;
  }
  for (const level of LEVELS) {
    const rows = shown.filter((t) => t.priority === level);
    if (rows.length) say([heading(level), ...rows.map((t) => `  ${t.id ?? '-'}  ${t.title}${NOTE[t.status]}`)].join('\n'));
  }
  const done = all.length - open.length;
  say(`${open.length} open${open.length ? ` (${counted(counts)})` : ''}${done ? ` \u00b7 ${done} done` : ''}`);
  return 0;
}

function startTask(root, args, flags) {
  if (!args[0]) throw new UsageError('Usage: aca task start <id> [--session <id>]');
  const session = flags.session === undefined ? '' : sessionKey(flags.session);
  if (flags.session !== undefined && !session) throw new UsageError('--session needs your session id (the session brief shows it).');
  const [task] = setStatus(root, [args[0]], 'doing');
  if (session) declareTask(root, session, task.id);
  say(`started ${task.id}${session ? ` for session ${session}` : ''}`);
  return 0;
}

export async function run(argv) {
  const [sub, ...rest] = argv;
  if (!sub || sub === '--help' || sub === 'help') {
    say(usage);
    return sub ? 0 : 2;
  }
  const { flags, args } = parseFlags(rest, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const root = projectRoot();
  switch (sub) {
    case 'add': {
      const task = addTask(root, { title: args.join(' '), priority: flags.priority, body: flags.body });
      say(`added ${task.id} [${task.priority}] ${task.title}`);
      return 0;
    }
    case 'list': return showTasks(root, flags);
    case 'start': return startTask(root, args, flags);
    case 'done': {
      if (!args.length) throw new UsageError('Usage: aca task done <id>...');
      say(`done ${setStatus(root, args, 'done').map((t) => t.id).join(', ')}`);
      return 0;
    }
    case 'priority': {
      if (args.length !== 2) throw new UsageError('Usage: aca task priority <id> <high|medium|low>');
      const task = movePriority(root, args[0], args[1]);
      say(`${task.id} is now ${task.priority}`);
      return 0;
    }
    default: throw new UsageError(`Unknown task command "${sub}".\n\n${usage}`);
  }
}
