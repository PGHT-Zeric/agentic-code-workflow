import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { addTask, listTasks, setStatus, movePriority, editTask, removeTask, getTask, statusOf, STATUSES, LEVELS } from '../tasks/store.js';
import { startServer } from '../tasks/serve.js';
import { sessionKey, declareTask } from '../coord/session.js';

const SPEC = {
  priority: { type: 'string', short: 'p' },
  title: { type: 'string' },
  status: { type: 'string' },
  body: { type: 'string' },
  session: { type: 'string' },
  port: { type: 'string' },
  all: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca task add "<title>" [--priority high|medium|low] [--body "<text>"]
aca task list [--all] [--status pending|in-progress|done|stopped] [--json]
aca task show <id> [--json]
aca task edit <id> [--title "<text>"] [--body "<text>"]
aca task start <id> [--session <id>]
aca task done <id>...
aca task stop <id>...
aca task status <id> <pending|in-progress|done|stopped>
aca task priority <id> <high|medium|low>
aca task rm <id>...
aca task serve [--port 4173]      open a local web page to manage tasks (Ctrl+C stops it)

The list is mem/TASKS.md: one line per task under High, Medium or Low (default medium).
--session ties a task to your agent session id (the session brief shows it). When two agents
want the same file, the one whose task has the higher priority goes first.`;

const NOTE = { open: '', doing: ' [in progress]', done: ' [done]', stopped: ' [stopped]' };
const heading = (level) => level[0].toUpperCase() + level.slice(1);
const counted = (counts) => LEVELS.filter((l) => counts[l]).map((l) => `${counts[l]} ${l}`).join(', ');

function projectRoot() {
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  return root;
}

function showTasks(root, flags) {
  const all = listTasks(root, { all: true });
  const open = all.filter((t) => t.status === 'open' || t.status === 'doing');
  const want = flags.status === undefined ? null : statusOf(flags.status);
  const shown = want ? all.filter((t) => t.status === want) : flags.all ? all : open;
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
  const done = all.filter((t) => t.status === 'done').length;
  const stopped = all.filter((t) => t.status === 'stopped').length;
  say(`${open.length} open${open.length ? ` (${counted(counts)})` : ''}${done ? ` \u00b7 ${done} done` : ''}${stopped ? ` \u00b7 ${stopped} stopped` : ''}`);
  return 0;
}

function showTask(root, args, flags) {
  if (!args[0]) throw new UsageError('Usage: aca task show <id> [--json]');
  const t = getTask(root, args[0]);
  say(flags.json ? JSON.stringify(t, null, 2) : [`${t.id} [${t.priority}] ${t.title} (${t.status})`, t.body].filter(Boolean).join('\n'));
  return 0;
}

async function serveTasks(root, flags) {
  const port = flags.port === undefined ? 4173 : Number(flags.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port must be a number from 0 to 65535.');
  const { server, url } = await startServer(root, { port });
  say(`Task board: ${url}\nPress Ctrl+C to stop.`);
  await new Promise((resolve) => {
    process.once('SIGINT', resolve);
    process.once('SIGTERM', resolve);
    server.once('close', resolve);
  });
  server.close();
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
    case 'show': return showTask(root, args, flags);
    case 'edit': {
      if (!args[0]) throw new UsageError('Usage: aca task edit <id> [--title "<text>"] [--body "<text>"]');
      const task = editTask(root, args[0], { title: flags.title, body: flags.body });
      say(`edited ${task.id} [${task.priority}] ${task.title}`);
      return 0;
    }
    case 'start': return startTask(root, args, flags);
    case 'done': {
      if (!args.length) throw new UsageError('Usage: aca task done <id>...');
      say(`done ${setStatus(root, args, 'done').map((t) => t.id).join(', ')}`);
      return 0;
    }
    case 'stop': {
      if (!args.length) throw new UsageError('Usage: aca task stop <id>...');
      say(`stopped ${setStatus(root, args, 'stopped').map((t) => t.id).join(', ')}`);
      return 0;
    }
    case 'status': {
      if (args.length !== 2) throw new UsageError(`Usage: aca task status <id> <${STATUSES.join('|')}>`);
      const [task] = setStatus(root, [args[0]], statusOf(args[1]));
      say(`${task.id} is now ${task.status}`);
      return 0;
    }
    case 'rm': {
      if (!args.length) throw new UsageError('Usage: aca task rm <id>...');
      say(`removed ${removeTask(root, args).map((t) => t.id).join(', ')}`);
      return 0;
    }
    case 'serve': return serveTasks(root, flags);
    case 'priority': {
      if (args.length !== 2) throw new UsageError('Usage: aca task priority <id> <high|medium|low>');
      const task = movePriority(root, args[0], args[1]);
      say(`${task.id} is now ${task.priority}`);
      return 0;
    }
    default: throw new UsageError(`Unknown task command "${sub}".\n\n${usage}`);
  }
}
