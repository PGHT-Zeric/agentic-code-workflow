import { parseFlags, UsageError } from '../core/args.js';
import { say, warn, paint } from '../core/out.js';
import { tildify } from '../core/paths.js';
import { which } from '../core/proc.js';
import { detectAgents, pickAgents } from '../agents/defs.js';
import { defaultMcp, pickComponents } from '../agents/registry.js';
import { planInstall, readState } from '../agents/setup.js';
import { applyOps } from './apply.js';

const SPEC = {
  agents: { type: 'string' },
  hooks: { type: 'boolean' },
  mcp: { type: 'string' },
  'no-mcp': { type: 'boolean' },
  'no-path': { type: 'boolean' },
  reuse: { type: 'boolean' },
  'dry-run': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca install [--agents cursor,codex|all] [--hooks] [--mcp <ids>|--no-mcp] [--no-path]
            [--dry-run] [--yes] [--json]

Wires aca into the agents found on this machine: a private runtime copy (~/.aca/runtime), the
\`aca\` command, global engineering standards, the aca skills, and the default MCP server
(Context7). Shows the plan first and backs up every file it changes.
  --hooks     also add session-start and stop hooks (Cursor, Claude Code, Codex, Gemini CLI)
  --mcp ids   choose MCP servers (see \`aca add\`); --no-mcp installs none
  --no-path   do not put ~/.aca/bin on your PATH
  --json      print the plan as JSON (with --yes: apply, then print the result)
Agents: cursor, claude, codex, gemini, antigravity, opencode, copilot`;

function chooseServers(flags) {
  if (flags['no-mcp'] || flags.mcp === 'none') return [];
  if (!flags.mcp) return defaultMcp();
  const picked = pickComponents(flags.mcp.split(',').map((s) => s.trim()).filter(Boolean));
  const bad = picked.filter((c) => c.kind !== 'mcp');
  if (bad.length) throw new UsageError(`${bad.map((c) => c.id).join(', ')} is not an MCP server. Use \`aca add <id>\` for add-ons.`);
  return picked;
}

function describeAgents(found, chosen) {
  const ids = new Set(chosen.map((a) => a.id));
  return found.map((a) => `  ${ids.has(a.id) ? paint.green('[x]') : '[ ]'} ${a.name.padEnd(12)} ${a.present ? tildify(a.why) : paint.dim('not found')}`);
}

/** Options from the previous install, for `aca update`. */
function reuseOptions(flags) {
  const state = readState();
  if (!state) throw new UsageError('Nothing is installed yet. Run `aca install` first.');
  return {
    agents: pickAgents(state.agents),
    hooks: state.hooks.length > 0 || Boolean(flags.hooks),
    servers: state.mcp.length ? pickComponents(state.mcp) : [],
    addPath: state.path !== false,
  };
}

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const names = flags.agents ? flags.agents.split(',').map((s) => s.trim()).filter(Boolean) : null;
  const found = detectAgents();
  const options = flags.reuse
    ? reuseOptions(flags)
    : { agents: pickAgents(names), hooks: Boolean(flags.hooks), servers: chooseServers(flags), addPath: !flags['no-path'] };

  if (!flags.json) {
    say('Agents');
    describeAgents(found, options.agents).forEach((l) => say(l));
    if (!options.agents.length) say('\nNo supported agent found. Name them with --agents (for example --agents cursor,codex).');
  }
  if (options.servers.length && !which('npx')) {
    warn('npx not found: skipping MCP servers (install Node.js with npm to add them).');
    options.servers = [];
  }

  const { ops, notes } = planInstall(options);
  const done = await applyOps(ops, { dryRun: flags['dry-run'], yes: flags.yes, json: flags.json, question: 'Install these changes?' });
  if (!flags.json) {
    say('');
    notes.forEach((n) => say(`Note: ${n}`));
    if (done.applied) say(`\nNext: open a new terminal so \`aca\` is on your PATH, then run \`aca init\` inside a project.`);
  }
  return done.code;
}
