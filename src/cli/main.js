import path from 'node:path';
import { readJson } from '../core/fsx.js';
import { PKG_ROOT } from '../core/paths.js';
import { say, fail } from '../core/out.js';
import { UsageError } from '../core/args.js';

// name -> [group, summary, loader]. Modules load lazily so a hook pays only for what it uses.
export const COMMANDS = {
  install: ['Setup', 'Wire aca into your agents: instructions, skills, MCP, hooks', () => import('./install.js')],
  uninstall: ['Setup', 'Remove everything aca installed', () => import('./uninstall.js')],
  undo: ['Setup', 'Restore files from a backup taken before a change', () => import('./undo.js')],
  update: ['Setup', 'Refresh the installed runtime, skills and blocks', () => import('./update.js')],
  doctor: ['Setup', 'Check this machine and project; fix hints', () => import('./doctor.js')],
  add: ['Setup', 'Add a component (MCP server or add-on)', () => import('./add.js')],
  remove: ['Setup', 'Remove a component', () => import('./remove.js')],
  init: ['Project', 'Add aca to this project (plan only on existing code)', () => import('./init.js')],
  trust: ['Project', 'Let hooks run this repo\'s gate commands', () => import('./trust.js')],
  map: ['Context', 'Deterministic project map', () => import('./map.js')],
  ctx: ['Context', 'Task brief: relevant memory and likely files', () => import('./ctx.js')],
  mem: ['Context', 'Search, show, add and hand off memory', () => import('./mem.js')],
  task: ['Context', 'Task list with high, medium and low priority', () => import('./task.js')],
  lock: ['Quality', 'Several agents in one project: who edits what, release, guard mode', () => import('./lock.js')],
  gate: ['Quality', 'Run checks and record fresh evidence', () => import('./gate.js')],
  budget: ['Quality', 'Measure always-on token cost', () => import('./budget.js')],
  hook: ['Internal', 'Called by agent hooks', () => import('./hook.js')],
};

function version() {
  return readJson(path.join(PKG_ROOT, 'package.json'), {}).version ?? '0.0.0';
}

function help() {
  const groups = {};
  for (const [name, [group, summary]] of Object.entries(COMMANDS)) {
    if (group !== 'Internal') (groups[group] ??= []).push(`  ${name.padEnd(10)} ${summary}`);
  }
  const body = Object.entries(groups).map(([g, lines]) => `${g}\n${lines.join('\n')}`).join('\n\n');
  return `aca ${version()}: one layer of rules, skills, memory and quality gates for every AI coding agent\n\nUsage: aca <command> [options]\n\n${body}\n\nRun \`aca <command> --help\` for options.`;
}

/** CLI entry. Returns the process exit code. */
export async function main(argv) {
  const [name, ...rest] = argv;
  if (!name || ['help', '--help', '-h'].includes(name)) {
    say(help());
    return 0;
  }
  if (['--version', '-v'].includes(name)) {
    say(version());
    return 0;
  }
  const entry = COMMANDS[name];
  if (!entry) {
    fail(`unknown command "${name}"`);
    say(help());
    return 2;
  }
  try {
    const mod = await entry[2]();
    return (await mod.run(rest)) ?? 0;
  } catch (e) {
    if (e instanceof UsageError) {
      fail(e.message);
      return 2;
    }
    fail(e.message);
    if (process.env.ACA_DEBUG) process.stderr.write(`${e.stack}\n`);
    return 1;
  }
}
