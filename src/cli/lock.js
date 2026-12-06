import { parseFlags, UsageError } from '../core/args.js';
import { say, warn, table } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { readJournal } from '../memory/journal.js';
import { listClaims, activeWaits, freeClaim, releaseAll, releaseSession } from '../coord/claims.js';
import { MODES, modeInfo, saveMode } from '../coord/mode.js';
import { sessionKey } from '../coord/session.js';
import { claimName } from '../coord/target.js';

const SPEC = {
  session: { type: 'string' },
  all: { type: 'boolean' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca lock status [--json]
aca lock release <file> | --session <id> | --all
aca lock mode [off|watch|enforce]

When several agents work in one project, the first one to edit a file owns it until its turn ends.
  status    who owns what, who is waiting, and the latest conflicts
  release   free a file (or one session's files, or all) right now; the owner is not stopped
  mode      watch (default) only writes conflicts down; enforce holds the second agent's edit until
            the first one finishes, the higher task priority first; off does nothing.
            The choice is for this machine, not the repo. ACA_COORD=<mode> overrides it in one shell.`;

const SOURCE = { env: 'from ACA_COORD', file: 'saved', default: 'default' };
const SHOWN_EVENTS = 5;
const EVENT_LABEL = { conflict: 'overlaps', held: 'refused', waited: 'waits', yield: 'deadlocks' };

function projectRoot() {
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  return root;
}

function ageText(ms) {
  if (!(ms >= 0)) return '-';
  if (ms < 1000) return '<1s';
  if (ms < 60_000) return `${Math.round(ms / 1000)}s`;
  return ms < 3_600_000 ? `${Math.round(ms / 60_000)}m` : `${Math.round(ms / 3_600_000)}h`;
}

const agentText = (e) => `${e.agent ?? 'agent'} ${e.session ?? '?'}`;
const taskText = (e) => (e.task ? `${e.task} [${e.priority}]` : `[${e.priority ?? 'medium'}]`);

/** Every coordination event the journal still holds (overlaps seen, waits, refusals, deadlock step-backs). */
const loadEvents = (root) => readJournal(root, 500).filter((e) => e.kind === 'coord');

const countEvents = (events) => Object.fromEntries(Object.keys(EVENT_LABEL).map((name) => [name, events.filter((e) => e.event === name).length]));

const totalsText = (counts) => Object.entries(EVENT_LABEL).map(([name, label]) => `${label} ${counts[name]}`).join(', ');

function eventText(e) {
  const when = new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const vs = e.holder ? ` vs ${agentText(e.holder)}` : '';
  const file = e.file ?? (Array.isArray(e.dropped) ? e.dropped.join(', ') : '');
  const detail = { conflict: 'overlap (not held)', waited: `waited ${ageText(e.ms)}`, held: `refused after ${ageText(e.ms)}`, yield: 'stepped back (deadlock)' }[e.event] ?? e.event;
  return `${when}  ${detail}  ${file}  ${e.who ? agentText(e.who) : ''}${vs}`.trimEnd();
}

function showStatus(root, flags) {
  const now = Date.now();
  const info = modeInfo();
  const claims = listClaims(root, { now });
  const waits = activeWaits(root, { now }).map(({ source, ...wait }) => wait);
  const all = loadEvents(root);
  const events = all.slice(-SHOWN_EVENTS);
  const counts = countEvents(all);
  if (flags.json) {
    say(JSON.stringify({ mode: info.mode, source: info.source, claims, waits, counts, events }, null, 2));
    return 0;
  }
  const lines = [`Edit guard: ${info.mode} (${SOURCE[info.source]})`];
  if (claims.length) {
    lines.push('', 'Editing now', table(claims.map((c) => [`  ${c.file}`, agentText(c), taskText(c), `${ageText(now - c.since)}${c.stale ? ' (stale)' : ''}`])));
  }
  if (waits.length) lines.push('', 'Waiting', table(waits.map((w) => [`  ${w.file}`, agentText(w), taskText(w), ageText(now - w.since)])));
  if (events.length) lines.push('', `Logged: ${totalsText(counts)}`, 'Latest', ...events.map((e) => `  ${eventText(e)}`));
  if (!claims.length && !waits.length && !events.length) lines.push('Nothing is claimed and nothing has overlapped.');
  say(lines.join('\n'));
  return 0;
}

/** Free one file. The name may be given from the current folder or from the project root. */
function releaseFile(root, name) {
  const candidates = [claimName(root, name, { cwd: process.cwd() }), claimName(root, name, { cwd: root })].filter(Boolean);
  for (const target of candidates) {
    const claim = freeClaim(root, target.key);
    if (claim) {
      say(`released ${target.rel} (it was held by ${agentText(claim)})`);
      return 0;
    }
  }
  say(`nothing to release: ${candidates[0]?.rel ?? name} is not claimed`);
  return 0;
}

function releaseCommand(root, args, flags) {
  const modes = [args.length > 0, flags.session !== undefined, Boolean(flags.all)].filter(Boolean).length;
  if (modes !== 1) throw new UsageError('Usage: aca lock release <file> | --session <id> | --all');
  if (flags.all) {
    say(`released ${releaseAll(root)} claim(s)`);
    return 0;
  }
  if (flags.session !== undefined) {
    const session = sessionKey(flags.session);
    if (!session) throw new UsageError('--session needs a session id (see: aca lock status).');
    say(`released ${releaseSession(root, session)} claim(s) of session ${session}`);
    return 0;
  }
  if (args.length > 1) throw new UsageError('Release one file at a time, or use --session or --all.');
  return releaseFile(root, args[0]);
}

function modeCommand(args) {
  const info = modeInfo();
  if (!args.length) {
    say(`${info.mode} (${SOURCE[info.source]})`);
    return 0;
  }
  const mode = args[0].toLowerCase();
  if (args.length > 1 || !MODES.includes(mode)) throw new UsageError(`Usage: aca lock mode [${MODES.join('|')}]`);
  saveMode(mode);
  say(`edit guard: ${mode}`);
  if (modeInfo().mode !== mode) warn(`ACA_COORD=${process.env.ACA_COORD} is set in this shell and wins over the saved mode.`);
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
  switch (sub) {
    case 'status': return showStatus(projectRoot(), flags);
    case 'release': return releaseCommand(projectRoot(), args, flags);
    case 'mode': return modeCommand(args);
    default: throw new UsageError(`Unknown lock command "${sub}".\n\n${usage}`);
  }
}
