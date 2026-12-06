import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseFlags, UsageError } from '../core/args.js';
import { say } from '../core/out.js';
import { PKG_ROOT } from '../core/paths.js';
import { isFile } from '../core/fsx.js';
import { readState } from '../agents/setup.js';

const SPEC = {
  from: { type: 'string' },
  'dry-run': { type: 'boolean' },
  yes: { type: 'boolean', short: 'y' },
  help: { type: 'boolean' },
};

export const usage = `aca update [--from <folder>] [--dry-run] [--yes]

Re-applies your last install (same agents, hooks and MCP servers) from the aca source folder it
was installed from, or from --from. Pull the newest source first (git pull), then run this.`;

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

function sameDir(a, b) {
  const [x, y] = [real(a), real(b)];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
}

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const state = readState();
  if (!state) throw new UsageError('Nothing is installed yet. Run `aca install` first.');
  const source = flags.from ? path.resolve(flags.from) : state.source;
  if (!source || !isFile(path.join(source, 'bin', 'aca.mjs')) || !isFile(path.join(source, 'package.json'))) {
    throw new UsageError(`Cannot find the aca source folder${source ? ` (${source})` : ''}. Pass --from <folder>.`);
  }

  const args = ['--reuse', ...(flags['dry-run'] ? ['--dry-run'] : []), ...(flags.yes ? ['--yes'] : [])];
  if (sameDir(source, PKG_ROOT)) {
    const { run: install } = await import('./install.js');
    return install(args);
  }
  say(`Updating from ${source}`);
  const r = spawnSync(process.execPath, [path.join(source, 'bin', 'aca.mjs'), 'install', ...args], { stdio: 'inherit' });
  return r.status ?? 1;
}
