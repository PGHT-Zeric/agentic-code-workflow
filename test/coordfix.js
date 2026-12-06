// Shared setup for the edit-guard tests: a trusted aca project in a throwaway home, hook calls made in this
// process (fast) or as real processes (the way an agent makes them), and small waiting helpers.
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { useSandbox, makeRepo, sandboxEnv, cliAsync } from './support.js';
import { normalizeConfig, saveConfig } from '../src/project/config.js';
import { trustProject } from '../src/gate/trust.js';
import { runHook } from '../src/hooks/runtime.js';
import { listClaims } from '../src/coord/claims.js';
import { entryPath, readEntry } from '../src/coord/state.js';

export const A = 'aaaa1111-0000-0000-0000-000000000001';
export const B = 'bbbb2222-0000-0000-0000-000000000002';
export const FAST = { ACA_COORD: 'enforce', ACA_COORD_HOLD_MS: '120', ACA_COORD_POLL_MS: '20' };

/** A git project aca knows and (unless `trusted` is false) trusts, in a sandbox home. `env` is for child processes. */
export function guardedProject({ trusted = true } = {}) {
  const home = useSandbox();
  const root = makeRepo({ 'README.md': '# demo\n', 'check.js': "process.exit(require('fs').existsSync('fail.flag') ? 1 : 0)\n", 'src.js': 'export const a = 1;\n' });
  const cfg = normalizeConfig({ project: { name: 'demo', kind: 'brownfield' }, commands: { test: 'node check.js' }, gate: { run: ['test'], maxRetries: 3 } });
  saveConfig(root, cfg);
  if (trusted) trustProject(root, cfg);
  return { home, root, env: sandboxEnv(home) };
}

/** One edit tool call, the way Cursor sends it, answered in this process. */
export const edit = (root, session, file = 'src.js', extra = {}, env = FAST, trace = {}) => runHook({
  agent: extra.agent ?? 'cursor',
  event: 'edit',
  payload: { cwd: root, conversation_id: session, session_id: session, tool_name: 'Write', tool_input: { file_path: path.join(root, file), contents: 'x' }, ...extra.payload },
  env,
  cwd: root,
  trace,
});

/** The end of an agent's turn, answered in this process. */
export const stop = (root, session, status = 'completed') => runHook({ agent: 'cursor', event: 'stop', payload: { cwd: root, conversation_id: session, status }, env: {}, cwd: root });

export const claims = (root) => listClaims(root).map((c) => [c.file, c.session]);

/** One Cursor hook call as a real process. Resolves to { json, ms, code, err }. */
export async function hookProc(root, env, event, session, { file = 'src.js', more = {}, status = 'completed' } = {}) {
  const body = event === 'edit'
    ? { cwd: root, conversation_id: session, tool_name: 'Write', tool_input: { file_path: path.join(root, file), contents: 'x' } }
    : { cwd: root, conversation_id: session, status };
  const r = await cliAsync(['hook', 'cursor', event], { cwd: root, env: { ...env, ...more }, input: JSON.stringify(body) });
  try {
    return { ...r, json: JSON.parse(r.out) };
  } catch {
    throw new Error(`the ${event} hook did not print JSON: ${JSON.stringify(r.out)} ${r.err}`);
  }
}

/** Wait until `check()` is true, or fail with `what` after `ms`. */
export async function until(check, what, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return;
    await delay(20);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Is this session held back right now? A watching session leaves a marker too, but it never counts as waiting. */
export function isWaiting(root, session) {
  const entry = readEntry(entryPath(root, 'waits', session));
  return Boolean(entry) && !entry.watch;
}

/** True when `promise` has not finished after `ms`. */
export const pendingAfter = (promise, ms) => Promise.race([promise.then(() => false, () => false), delay(ms).then(() => true)]);
