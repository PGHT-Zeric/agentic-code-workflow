import { parseFlags } from '../core/args.js';
import { say, paint } from '../core/out.js';
import { findAcaRoot } from '../core/root.js';
import { tildify } from '../core/paths.js';
import { machineChecks, projectChecks } from '../agents/health.js';

const SPEC = { json: { type: 'boolean' }, help: { type: 'boolean' } };

export const usage = `aca doctor [--json]

Checks this machine (Node, git, the install record, runtime, PATH, each agent's standards, skills,
hooks and MCP servers, and runs each installed hook command like an agent would) and, inside a
project, its aca setup. Exits 1 when something is broken (warnings do not fail).`;

const MARK = { ok: paint.green('ok  '), note: paint.dim('note'), warn: paint.yellow('warn'), fail: paint.red('FAIL') };

function print(title, checks) {
  say(`${title}`);
  for (const c of checks) {
    say(`  ${MARK[c.status]} ${c.text}`);
    if (c.hint && c.status !== 'ok') say(`       ${paint.dim(`-> ${c.hint}`)}`);
  }
}

export async function run(argv) {
  const { flags } = parseFlags(argv, SPEC);
  if (flags.help) {
    say(usage);
    return 0;
  }
  const machine = await machineChecks();
  const root = findAcaRoot(process.cwd());
  const project = root ? projectChecks(root) : null;
  const all = [...machine, ...(project ?? [])];
  const count = (s) => all.filter((c) => c.status === s).length;

  if (flags.json) {
    say(JSON.stringify({ machine, project, root }, null, 2));
  } else {
    print('Machine', machine);
    if (project) print(`\nProject ${tildify(root)}`, project);
    else say('\nNot inside an aca project (run `aca init` to add one).');
    say(`\n${count('ok')} ok, ${count('warn')} warn, ${count('fail')} fail`);
  }
  return count('fail') ? 1 : 0;
}
