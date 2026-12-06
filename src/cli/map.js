import path from 'node:path';
import { parseFlags } from '../core/args.js';
import { say } from '../core/out.js';
import { findProject } from '../core/root.js';
import { buildMap } from '../project/map.js';

const SPEC = { max: { type: 'string' }, dir: { type: 'string' }, help: { type: 'boolean' } };

export const usage = 'aca map [--max <tokens>] [--dir <path>]\n\nPrints a compact, deterministic map of the project (stack, entry points, tree, commands).';

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const root = path.resolve(flags.dir ?? findProject(process.cwd()));
  say(buildMap(root, { maxTokens: Number(flags.max) || 800 }));
  return 0;
}
