import path from 'node:path';
import { parseFlags, UsageError } from '../core/args.js';
import { say, paint } from '../core/out.js';
import { createBackup } from '../core/backup.js';
import { runPlan, formatResult, hasErrors } from '../core/plan.js';
import { acaHome, homeDir } from '../core/paths.js';
import { findProject } from '../core/root.js';
import { planInit, WILL_NOT } from '../project/init.js';
import { loadConfig } from '../project/config.js';
import { trustProject } from '../gate/trust.js';

const SPEC = {
  apply: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  kind: { type: 'string' },
  shims: { type: 'string' },
  docs: { type: 'boolean' },
  ci: { type: 'boolean' },
  release: { type: 'boolean' },
  trust: { type: 'boolean' },
  json: { type: 'boolean' },
  dir: { type: 'string' },
  help: { type: 'boolean' },
};

export const usage = `aca init [--apply|--dry-run] [--kind greenfield|brownfield] [--shims claude,gemini]
         [--docs] [--ci] [--release] [--trust] [--dir <path>] [--json]

Analyzes the project first. New projects are set up at once; existing code gets a plan
only until you pass --apply. Existing files are never overwritten.`;

function checkFlags(flags) {
  if (flags.kind && !['greenfield', 'brownfield'].includes(flags.kind)) throw new UsageError('--kind must be greenfield or brownfield');
  const shims = flags.shims ? flags.shims.split(',').map((s) => s.trim()) : undefined;
  if (shims?.some((s) => !['claude', 'gemini'].includes(s))) throw new UsageError('--shims accepts claude, gemini');
  return shims;
}

function guardRoot(root) {
  if (root === homeDir() || path.parse(root).root === root) {
    throw new UsageError(`Refusing to init ${root}. Run this inside a project folder (or pass --dir).`);
  }
}

function describe(plan) {
  const d = plan.detected;
  const langs = d.languages.map((l) => `${l.lang} ${l.pct}%`).join(' ') || 'no source yet';
  const cmds = Object.entries(plan.config.commands).filter(([, v]) => v).map(([k, v]) => `${k}=\`${v}\``).join(' ') || 'none detected';
  return [
    `Project   ${d.name} (${plan.kind}) · ${d.stacks.join('+') || 'no stack'}${d.pm ? `/${d.pm}` : ''} · ${d.totalFiles} files · ${langs}`,
    `Commands  ${cmds}`,
    ...plan.notes.map((n) => `Note      ${n}`),
  ];
}

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const shims = checkFlags(flags);
  const root = path.resolve(flags.dir ?? findProject(process.cwd()));
  guardRoot(root);

  const plan = planInit(root, { kind: flags.kind, shims, docs: flags.docs, ci: flags.ci || flags.release, release: flags.release });
  const dry = Boolean(flags['dry-run']) || (!flags.apply && plan.kind === 'brownfield');
  const backup = dry ? null : createBackup(path.join(acaHome(), 'backups'));
  const results = await runPlan(plan.ops, { dryRun: dry, backup });

  if (flags.json) {
    say(JSON.stringify({ root, kind: plan.kind, dryRun: dry, notes: plan.notes, results }, null, 2));
    return hasErrors(results) ? 1 : 0;
  }
  describe(plan).forEach((l) => say(l));
  say(`\n${dry ? 'Plan (nothing written)' : 'Applied'}`);
  results.forEach((r) => say(`  ${formatResult(r, root)}`));
  say(`\n${paint.dim(WILL_NOT)}`);
  if (dry) {
    say(`\nNext: review the plan, then run \`aca init --apply\`.`);
    return hasErrors(results) ? 1 : 0;
  }
  if (flags.trust) {
    trustProject(root, loadConfig(root));
    say('Trusted: hooks may run the gate commands in .aca/config.json.');
  } else {
    say('\nNext: review the files, then `aca trust` (lets hooks run the gate here) and `aca gate`.');
  }
  return hasErrors(results) ? 1 : 0;
}
