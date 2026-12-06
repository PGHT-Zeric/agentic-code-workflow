import { parseFlags, UsageError } from '../core/args.js';
import { say, paint } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { measureBudget, TARGET_TOKENS } from '../agents/budget.js';
import { readState } from '../agents/setup.js';

const SPEC = { max: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' } };

export const usage = `aca budget [--max <tokens>] [--json]

Estimates the text aca adds to every session (standards, skill descriptions and, inside a
project, its AGENTS.md block and the session brief). Exits 1 when it is over --max
(default ${TARGET_TOKENS}, MCP servers excluded). The rest of your AGENTS.md is shown too
but not counted. Estimates use ~4 characters per token.`;

const pad = (n) => `~${n}`.padStart(7);

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const max = flags.max === undefined ? TARGET_TOKENS : Number(flags.max);
  if (!Number.isFinite(max) || max <= 0) throw new UsageError('--max must be a positive number of tokens');

  const result = measureBudget({ root: findAcaRoot(process.cwd()), mcp: readState()?.mcp ?? [] });
  const over = result.total > max;
  if (flags.json) {
    say(JSON.stringify({ ...result, max, ok: !over }, null, 2));
    return over ? 1 : 0;
  }
  say('Always-on tokens (estimated)');
  result.rows.forEach((r) => say(`  ${r.label.padEnd(38)} ${pad(r.tokens)}`));
  say(`  ${'total'.padEnd(38)} ${pad(result.total)}  of ${max}  ${over ? paint.red('OVER') : paint.green('ok')}`);
  if (result.yours) say(`  + your own AGENTS.md text${' '.repeat(12)} ${pad(result.yours)}  ${paint.dim('(loaded every session, not counted above)')}`);
  if (result.servers.length) {
    result.servers.forEach((s) => say(`  + MCP ${s.label.padEnd(32)} ${s.tokens ? pad(s.tokens) : '    n/a'}`));
    say(`  ${'with MCP servers'.padEnd(38)} ${pad(result.withServers)}  ${paint.dim('(servers without a figure are not counted)')}`);
  }
  return over ? 1 : 0;
}
