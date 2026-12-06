import fs from 'node:fs';
import path from 'node:path';
import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { restoreRun } from '../core/backup.js';
import { tildify } from '../core/paths.js';
import { confirm } from '../core/ask.js';
import { backupRoot } from './apply.js';

const SPEC = { list: { type: 'boolean' }, yes: { type: 'boolean', short: 'y' }, help: { type: 'boolean' } };

export const usage = `aca undo [<run-id>] [--list] [--yes]

Restores the files saved before an aca install/uninstall/add/remove run (the latest run by
default). Files that did not exist before are deleted again. Folders aca copied (runtime,
skills) are not part of a backup; re-run \`aca install\` to restore them.`;

function runs() {
  const root = backupRoot();
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((d) => fs.existsSync(path.join(root, d, 'manifest.json'))).sort();
}

export async function run(argv) {
  const { flags, args } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const all = runs();
  if (flags.list) {
    say(all.length ? all.reverse().join('\n') : 'No backups yet.');
    return 0;
  }
  const id = args[0] ?? all[all.length - 1];
  if (!id) throw new UsageError('No backups to restore.');
  if (!all.includes(id)) throw new UsageError(`Unknown run "${id}". Try \`aca undo --list\`.`);
  const dir = path.join(backupRoot(), id);
  if (!(await confirm(`Restore the files saved in ${tildify(dir)}?`, { yes: flags.yes }))) {
    say('Nothing restored.');
    return 0;
  }
  say(`Restored ${restoreRun(dir)} file(s) from ${id}.`);
  say('Folders aca copies (runtime, skills) are not in backups. If they are missing, run `aca install`.');
  return 0;
}
