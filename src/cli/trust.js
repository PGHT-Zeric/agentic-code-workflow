import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { confirm } from '../core/ask.js';
import { findAcaRoot } from '../core/root.js';
import { loadConfig, gateCommands } from '../project/config.js';
import { trustProject, trustState, revokeProject } from '../gate/trust.js';

const SPEC = { yes: { type: 'boolean' }, revoke: { type: 'boolean' }, status: { type: 'boolean' }, help: { type: 'boolean' } };

export const usage = `aca trust [--yes] [--revoke] [--status]

Lets agent hooks run this repo's gate commands (the list below) when an agent stops.
Approval is tied to those exact commands; changing them revokes it.`;

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const root = findAcaRoot(process.cwd());
  if (!root) throw new UsageError('No .aca/config.json found here or above. Run `aca init` first.');
  if (flags.revoke) {
    say(revokeProject(root) ? 'Trust revoked. Hooks will no longer run commands here.' : 'This project was not trusted.');
    return 0;
  }
  const cfg = loadConfig(root);
  const state = trustState(root, cfg);
  const commands = gateCommands(cfg);
  if (flags.status) {
    say(`${state}${state === 'changed' ? ' (commands differ from the approved set; run `aca trust`)' : ''}`);
    return state === 'trusted' ? 0 : 1;
  }
  say(`Hooks would run these commands in ${root}:`);
  say(commands.length ? commands.map(([k, c]) => `  ${k}: ${c}`).join('\n') : '  (none configured)');
  if (state === 'trusted') {
    say('Already trusted.');
    return 0;
  }
  if (!(await confirm('Allow hooks to run them?', { yes: flags.yes }))) {
    say(process.stdin.isTTY ? 'Not trusted.' : 'Not trusted. Re-run with --yes to approve without a prompt.');
    return 2;
  }
  trustProject(root, cfg);
  say('Trusted. Edit .aca/config.json commands and you will be asked again.');
  return 0;
}
