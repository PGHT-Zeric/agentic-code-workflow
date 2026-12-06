import { parseFlags, UsageError } from '../core/args.js';
import { say, paint } from '../core/out.js';
import { detectAgents, pickAgents } from '../agents/defs.js';
import { listComponents, pickComponents } from '../agents/registry.js';
import { planAdd, componentStatus, missingTools } from '../agents/addons.js';
import { readState } from '../agents/setup.js';
import { applyOps } from './apply.js';

const SPEC = {
  agents: { type: 'string' },
  'dry-run': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca add [<component>] [--agents cursor,codex] [--dry-run] [--yes]

With no component: lists what is available and its status.
MCP servers are wired into your agents through add-mcp (pinned). CLI add-ons are installed with
npm. Guides only print the vendor's own steps. Run \`aca remove <component>\` to undo.`;

function list(json) {
  const present = detectAgents().filter((a) => a.present);
  const comps = listComponents();
  if (json) {
    say(JSON.stringify(comps.map((c) => ({ id: c.id, kind: c.kind, status: componentStatus(c, present), title: c.title, license: c.license })), null, 2));
    return;
  }
  const rows = comps.map((c) => {
    const tokens = c.tokens ? ` ~${c.tokens}t always-on` : '';
    return `  ${c.id.padEnd(13)} ${c.kind.padEnd(6)} ${componentStatus(c, present).padEnd(26)} ${c.title}${tokens} [${c.license}]`;
  });
  say(`Components\n${rows.join('\n')}\n\nAdd one with \`aca add <id>\`.`);
}

/** Agents to wire a component into: --agents, else the last install's agents, else the detected ones. */
function targetAgents(flags) {
  if (flags.agents) return pickAgents(flags.agents.split(',').map((s) => s.trim()));
  const state = readState();
  return state?.agents?.length ? pickAgents(state.agents) : pickAgents(null);
}

export async function run(argv) {
  const { flags, args } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  if (!args.length) {
    list(flags.json);
    return 0;
  }
  const [comp] = pickComponents([args[0]]);
  if (!flags.json) {
    say(`${comp.title} [${comp.license}]`);
    if (comp.caution) say(`${paint.yellow('caution')} ${comp.caution}`);
  }

  if (comp.kind === 'guide') {
    if (flags.json) {
      say(JSON.stringify({ id: comp.id, kind: 'guide', caution: comp.caution ?? null, steps: comp.steps }, null, 2));
      return 0;
    }
    say('\nSteps (aca does not run these for you):');
    comp.steps.forEach((s, i) => say(`  ${i + 1}. ${s}`));
    return 0;
  }
  const missing = missingTools(comp);
  if (missing.length) throw new UsageError(`${comp.id} needs ${missing.map((m) => `\`${m}\``).join(', ')} on your PATH.`);

  const agents = comp.kind === 'mcp' ? targetAgents(flags) : [];
  if (comp.kind === 'mcp' && !agents.length) throw new UsageError('No agent found to wire it into. Name them with --agents.');
  const { ops } = planAdd(comp, { agents });
  const done = await applyOps(ops, { dryRun: flags['dry-run'], yes: flags.yes, json: flags.json, question: `Add ${comp.id}?` });
  if (done.applied && !flags.json) {
    if (comp.then) say(`\n${comp.then}`);
    if (comp.kind === 'mcp') say('\nRestart your agents so they pick up the new MCP server.');
  }
  return done.code;
}
