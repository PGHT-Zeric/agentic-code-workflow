import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { buildCtx } from '../context/ctx.js';

const SPEC = { max: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' } };

export const usage = `aca ctx "<task>" [--max <tokens>] [--json]

Smallest useful brief for a task: matching memory (ids and snippets), likely files
with reasons, and the verify commands. Read what it lists, then ask for more.`;

export async function run(argv) {
  const { flags, args } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  const { text, data } = buildCtx(root, args.join(' ').trim(), { maxTokens: Number(flags.max) || null });
  say(flags.json ? JSON.stringify(data, null, 2) : text);
  return 0;
}
