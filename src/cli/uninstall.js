import { parseFlags } from '../core/args.js';
import { say, warn } from '../core/out.js';
import { which } from '../core/proc.js';
import { planUninstall, readState } from '../agents/setup.js';
import { applyOps } from './apply.js';

const SPEC = {
  'dry-run': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  json: { type: 'boolean' },
  help: { type: 'boolean' },
};

export const usage = `aca uninstall [--dry-run] [--yes]

Removes what \`aca install\` added: instruction blocks, skills, hook entries, MCP servers, the
\`aca\` command, the PATH entry and the runtime copy. Your own content in those files is kept.
Left in place: ~/.aca/backups, ~/.aca/trust.json, an edited ~/.aca/standards.md, and the
.aca/ and mem/ folders of your projects.`;

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  if (!readState()) warn('No install record found; cleaning every known agent location anyway.');
  const mcpNeedsNpx = (readState()?.mcp ?? []).length > 0 && !which('npx');
  if (mcpNeedsNpx) warn('npx not found: MCP servers cannot be removed automatically and will be left in place.');
  const { ops } = planUninstall();
  const done = await applyOps(ops, { dryRun: flags['dry-run'], yes: flags.yes, json: flags.json, question: 'Uninstall aca?' });
  return done.code;
}
