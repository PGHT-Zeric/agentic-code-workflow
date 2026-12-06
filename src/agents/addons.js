// Plans for `aca add` and `aca remove`: MCP servers (wired through add-mcp), CLI add-ons
// (installed with npm) and guides (printed, never run).

import { jsonOp, callOp } from '../core/plan.js';
import { run, which, tailLines } from '../core/proc.js';
import { addMcpOp, removeMcpOp, hasServer } from './mcp.js';
import { stateFile, readState } from './setup.js';

const unique = (items) => [...new Set(items)];

/** Package name without its version: `@scope/pkg@1.2.3` -> `@scope/pkg`. */
const bareName = (spec) => spec.replace(/(?<=.)@[^@/]+$/, '');

/** Record the server in the install state (only when an install exists), so uninstall can remove it. */
function stateOp(name, add) {
  const edit = (s) => ({ ...s, mcp: add ? unique([...(s.mcp ?? []), name]) : (s.mcp ?? []).filter((n) => n !== name) });
  return jsonOp(stateFile(), edit);
}

/** Binaries a component needs that are missing, as a readable list. */
export function missingTools(comp) {
  return (comp.needs ?? []).filter((bin) => !which(bin));
}

/** One-line status for `aca add` with no arguments. */
export function componentStatus(comp, agents) {
  if (comp.kind === 'mcp') {
    const have = agents.filter((a) => a.mcp && hasServer(a, comp.server.name)).map((a) => a.id);
    return have.length ? `installed in ${have.join(', ')}` : 'not installed';
  }
  if (comp.kind === 'cli') return which(comp.bin) ? 'installed' : 'not installed';
  return 'guide only';
}

/** Run one npm command for an add-on; `done` is the past tense reported on success. */
async function npmStep(comp, args, runner, done) {
  const r = await runner(comp.install.command, args, { timeoutMs: 300_000 });
  if (r.code !== 0) throw new Error(`${comp.install.command} ${args[0]} failed (exit ${r.code}): ${tailLines(r.err || r.out, 6)}`);
  return `${done} ${bareName(comp.install.args.at(-1))}`;
}

/** Plan to add one component. `guide` components have no operations. */
export function planAdd(comp, { agents, runner = run } = {}) {
  if (comp.kind === 'mcp') {
    const ops = [addMcpOp(comp.server, agents, { runner })];
    if (readState()) ops.push(stateOp(comp.server.name, true));
    return { ops };
  }
  if (comp.kind === 'cli') {
    const label = `${comp.install.command} ${comp.install.args.join(' ')}`;
    return { ops: [callOp(comp.id, label, () => npmStep(comp, comp.install.args, runner, 'installed'))] };
  }
  return { ops: [] };
}

/** Plan to remove one component that aca can remove. */
export function planRemove(comp, { agents, runner = run } = {}) {
  if (comp.kind === 'mcp') {
    const ops = [removeMcpOp(comp.server.name, agents, { runner })];
    if (readState()) ops.push(stateOp(comp.server.name, false));
    return { ops };
  }
  if (comp.kind === 'cli') {
    const pkg = bareName(comp.install.args.at(-1));
    return { ops: [callOp(comp.id, `${comp.install.command} uninstall -g ${pkg}`, () => npmStep(comp, ['uninstall', '-g', pkg], runner, 'removed'))] };
  }
  return { ops: [] };
}
