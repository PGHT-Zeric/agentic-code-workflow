import fs from 'node:fs';
import path from 'node:path';
import { parseFlags, UsageError } from '../core/args.js';
import { say, paint } from '../core/out.js';
import { createBackup } from '../core/backup.js';
import { runPlan, formatResult, hasErrors } from '../core/plan.js';
import { acaHome } from '../core/paths.js';
import { clipTokens } from '../core/tokens.js';
import { changedFiles } from '../core/git.js';
import { findAcaRoot } from '../core/root.js';
import { loadConfig } from '../project/config.js';
import { loadSections, searchMem, findSection, addEntry, writeHandoff } from '../memory/store.js';
import { planCompact, KEEP_STATUS } from '../memory/compact.js';

const SPEC = {
  type: { type: 'string' },
  limit: { type: 'string' },
  json: { type: 'boolean' },
  full: { type: 'boolean' },
  all: { type: 'boolean' },
  body: { type: 'string' },
  tags: { type: 'string' },
  force: { type: 'boolean' },
  task: { type: 'string' },
  status: { type: 'string' },
  next: { type: 'string' },
  blockers: { type: 'string' },
  files: { type: 'boolean' },
  keep: { type: 'string' },
  apply: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca mem search "<query>" [--type t] [--limit n] [--json]
aca mem show <id> [--full]
aca mem list [--type t] [--all]
aca mem add decision|gotcha|note "<title>" --body "<text>" | --body -   [--tags a,b] [--force]
aca mem handoff [--task t] [--status s] [--next n] [--blockers b] [--files]
aca mem compact [--keep n] [--apply] [--json]

Memory is Markdown under mem/ and docs/. Search returns an index; show returns one section.
compact moves the oldest Status items of mem/ACTIVE_CONTEXT.md (all but the last --keep, default
${KEEP_STATUS}) and the done tasks of mem/TASKS.md, word for word, to mem/archive/<month>.md. Search
still finds them. It shows the plan; --apply backs the files up (undo with \`aca undo\`) and writes.`;

const SHOW_CAP = 800;
const row = (s, extra = '') => `${s.id}  [${s.type}] ~${s.tokens}t${extra}`;

function projectRoot() {
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  return root;
}

function readBody(flag) {
  if (flag !== '-') return flag;
  if (process.stdin.isTTY) throw new UsageError('--body - reads stdin; pipe the text in.');
  return fs.readFileSync(0, 'utf8');
}

function search(root, cfg, args, flags) {
  const query = args.join(' ');
  if (!query.trim()) throw new UsageError('Usage: aca mem search "<query>"');
  const hits = searchMem(root, cfg, query, { limit: Number(flags.limit) || 5, type: flags.type ?? null });
  if (flags.json) {
    say(JSON.stringify(hits.map((h) => ({ id: h.section.id, heading: h.section.heading, type: h.section.type, tokens: h.section.tokens, updated: h.section.updated, score: Number(h.score.toFixed(2)), snippet: h.snippet })), null, 2));
    return 0;
  }
  if (!hits.length) {
    say(`No matches for "${query}".`);
    return 0;
  }
  say(`${hits.length} match${hits.length > 1 ? 'es' : ''} for "${query}" (index only; \`aca mem show <id>\` for the text)`);
  hits.forEach((h) => say(`${row(h.section)}  ${h.snippet}`));
  return 0;
}

function show(root, cfg, args, flags) {
  if (!args[0]) throw new UsageError('Usage: aca mem show <id>');
  const s = findSection(loadSections(root, cfg), args[0]);
  const text = `${s.id} · ${s.type} · ${s.updated} · ~${s.tokens}t\n${'#'.repeat(Math.max(1, s.level))} ${s.heading}\n\n${s.body}`;
  say(flags.full ? text : clipTokens(text, SHOW_CAP));
  return 0;
}

function list(root, cfg, flags) {
  const all = loadSections(root, cfg).filter((s) => (flags.type ? s.type === flags.type : flags.all || s.type !== 'doc'));
  all.forEach((s) => say(`${row(s)}  ${s.heading}`));
  if (!all.length) say('No sections. Add one with `aca mem add`.');
  return 0;
}

function add(root, args, flags) {
  const [type, ...rest] = args;
  const tags = flags.tags ? flags.tags.split(',').map((t) => t.trim()).filter(Boolean) : [];
  const res = addEntry(root, { type, title: rest.join(' '), body: readBody(flags.body ?? ''), tags, force: flags.force });
  say(`${res.replaced ? 'replaced' : 'added'} ${res.id}`);
  return 0;
}

function handoff(root, flags) {
  const fields = { task: flags.task, status: flags.status, next: flags.next, blockers: flags.blockers };
  if (flags.files) {
    const files = changedFiles(root) ?? [];
    const list2 = files.length ? `Files changed: ${files.slice(0, 15).join(', ')}${files.length > 15 ? ` (+${files.length - 15})` : ''}` : 'Files changed: none';
    fields.status = fields.status ? `${fields.status}\n${list2}` : list2;
  }
  if (Object.values(fields).every((v) => v == null)) throw new UsageError('Give at least one of --task, --status, --next, --blockers, --files.');
  say(`updated ${writeHandoff(root, fields)}`);
  return 0;
}

async function compact(root, flags) {
  const keep = flags.keep === undefined ? KEEP_STATUS : Number(flags.keep);
  if (!Number.isInteger(keep) || keep < 0) throw new UsageError('--keep must be a whole number, 0 or more');
  const plan = planCompact(root, { keep });
  const dry = !flags.apply;
  const backup = dry || !plan.ops.length ? null : createBackup(path.join(acaHome(), 'backups'));
  const results = await runPlan(plan.ops, { dryRun: dry, backup });
  if (flags.json) {
    say(JSON.stringify({ dryRun: dry, keep, archive: plan.archive, changes: plan.changes, results }, null, 2));
    return hasErrors(results) ? 1 : 0;
  }
  if (!plan.changes.length) {
    say(`Nothing to compact: Status has ${keep} items or fewer and no task is done.`);
    return 0;
  }
  say(`Compact memory ${dry ? '(nothing written)' : '(applied)'}`);
  plan.changes.forEach((c) => say(`  ${c.file.padEnd(24)} ${String(c.count).padStart(3)} ${c.what.padEnd(17)} ~${c.before}t -> ~${c.after}t`));
  say(`  moved to ${plan.archive} ${paint.dim('(word for word; aca mem search finds it)')}`);
  results.forEach((r) => say(`  ${formatResult(r, root)}`));
  if (dry) say('\nNext: review the plan, then run `aca mem compact --apply`.');
  else if (backup?.count()) say(`\nBackup: ${backup.runId}  (undo: aca undo ${backup.runId})`);
  return hasErrors(results) ? 1 : 0;
}

export async function run(argv) {
  const [sub, ...rest] = argv;
  if (!sub || sub === '--help' || sub === 'help') {
    say(usage);
    return sub ? 0 : 2;
  }
  const { flags, args } = parseFlags(rest, SPEC);
  const root = projectRoot();
  const cfg = loadConfig(root);
  switch (sub) {
    case 'search': return search(root, cfg, args, flags);
    case 'show': return show(root, cfg, args, flags);
    case 'list': return list(root, cfg, flags);
    case 'add': return add(root, args, flags);
    case 'handoff': return handoff(root, flags);
    case 'compact': return compact(root, flags);
    default: throw new UsageError(`Unknown mem command "${sub}".\n\n${usage}`);
  }
}
