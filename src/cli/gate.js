import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { loadConfig } from '../project/config.js';
import { runGate, GATE_IDS } from '../gate/run.js';
import { formatReport } from '../gate/packet.js';

const SPEC = {
  only: { type: 'string' },
  strict: { type: 'boolean' },
  base: { type: 'string' },
  json: { type: 'boolean' },
  'no-save': { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca gate [--only lint,test,secrets,...] [--strict] [--base <ref>] [--json] [--no-save]

Runs the configured commands (.aca/config.json) and the built-in checks (secrets,
hygiene, naming, size, docs) on lines changed since the last commit, then records
evidence in .aca/state/. A check that cannot run is reported as skip, never pass.
--strict also fails when no test command is configured.
--base <ref> checks the lines changed since the merge base with <ref> instead (for CI on a
pull request: --base origin/main) and records no evidence.
Ids: ${GATE_IDS.join(', ')}`;

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  const cfg = loadConfig(root);
  const only = flags.only ? flags.only.split(',').map((s) => s.trim()) : null;
  const unknown = only?.filter((id) => !GATE_IDS.includes(id) && !cfg.commands[id]);
  if (unknown?.length) throw new UsageError(`Unknown check: ${unknown.join(', ')}. Known: ${GATE_IDS.join(', ')}`);

  const evidence = await runGate(root, cfg, { only, strict: flags.strict, base: flags.base ?? null, write: !flags['no-save'] && !flags.base });
  say(flags.json ? JSON.stringify(evidence, null, 2) : formatReport(evidence, cfg.project.name));
  return evidence.ok ? 0 : 1;
}
