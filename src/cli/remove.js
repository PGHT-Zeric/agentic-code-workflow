import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { pickAgents } from '../agents/defs.js';
import { pickComponents } from '../agents/registry.js';
import { planRemove } from '../agents/addons.js';
import { readState } from '../agents/setup.js';
import { applyOps } from './apply.js';

const SPEC = {
  agents: { type: 'string' },
  'dry-run': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca remove <component> [--agents cursor,codex] [--dry-run] [--yes]

Removes an MCP server from your agents, or uninstalls a CLI add-on that \`aca add\` installed.
Guides were never installed by aca; follow the vendor's own uninstall steps for those.`;

export async function run(argv) {
  const { flags, args } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  if (!args.length) throw new UsageError('Name a component. See `aca add` for the list.');
  const [comp] = pickComponents([args[0]]);
  if (comp.kind === 'guide') {
    say(`${comp.title}\naca never installed this. Remove it with the vendor's own uninstall steps.`);
    return 0;
  }
  const state = readState();
  const names = flags.agents ? flags.agents.split(',').map((s) => s.trim()) : state?.agents;
  const agents = pickAgents(names?.length ? names : null);
  const { ops } = planRemove(comp, { agents });
  const done = await applyOps(ops, { dryRun: flags['dry-run'], yes: flags.yes, json: flags.json, question: `Remove ${comp.id}?` });
  return done.code;
}
