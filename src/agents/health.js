// `aca doctor`: is this machine (and this project) wired up the way the install record says?
// Every check returns { status: 'ok' | 'note' | 'warn' | 'fail', text, hint? }.
// A note is a reminder that cannot be checked from here; only warn and fail count as problems.

import os from 'node:os';
import path from 'node:path';
import { isFile, isDir, readJson, readText } from '../core/fsx.js';
import { run, runShell, which, tailLines } from '../core/proc.js';
import { findBlock } from '../core/blocks.js';
import { inGit } from '../core/git.js';
import { runtimeDir, tildify, PKG_ROOT } from '../core/paths.js';
import { MARKER } from '../core/plan.js';
import { loadConfig } from '../project/config.js';
import { trustState } from '../gate/trust.js';
import { readState as readGateState, fingerprint } from '../gate/state.js';
import { AGENTS } from './defs.js';
import { HOOK_EVENTS, findHooks, isOurs } from './hookcfg.js';
import { hasServer } from './mcp.js';
import { readState, skillNames, packageVersion } from './setup.js';
import { sourceHash } from './runtime.js';
import { modeInfo } from '../coord/mode.js';

const ok = (text) => ({ status: 'ok', text });
const note = (text, hint) => ({ status: 'note', text, hint });
const warn = (text, hint) => ({ status: 'warn', text, hint });
const fail = (text, hint) => ({ status: 'fail', text, hint });

const MIN_NODE = [20, 19];

function nodeCheck() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  const good = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  return good ? ok(`Node ${process.versions.node}`) : fail(`Node ${process.versions.node} is too old`, `aca needs Node.js ${MIN_NODE.join('.')} or newer`);
}

/** The first handler of ours for `key` in a parsed hook config. */
export function ourHandler(config, agentId, key) {
  const list = config?.hooks?.[HOOK_EVENTS[agentId][key]] ?? [];
  for (const entry of list) {
    const handlers = Array.isArray(entry?.hooks) ? entry.hooks : [entry];
    const found = handlers.find(isOurs);
    if (found) return found;
  }
  return null;
}

/** The line of a Node/shell failure worth showing: the error itself, not the end of its stack. */
function errorLine(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /^\w*Error\b/.test(l)) ?? lines.at(-1) ?? 'no output';
}

/** Run an installed hook command the way an agent would, with an empty payload from a neutral folder. */
export async function smokeHook(handler) {
  const opts = { cwd: os.tmpdir(), input: '{}', timeoutMs: 20_000 };
  const line = process.platform === 'win32' && handler.commandWindows ? handler.commandWindows : handler.command;
  const r = handler.args ? await run(handler.command, handler.args, opts) : await runShell(line, opts);
  if (r.code !== 0) return fail(`exited ${r.code}: ${errorLine(r.err || r.out)}`, 'run `aca install` to rewrite the hook command');
  try {
    JSON.parse(r.out.trim());
    return ok('answers with JSON');
  } catch {
    return fail(`did not print JSON: ${tailLines(r.out, 2)}`, 'something else writes to stdout; check your shell profile');
  }
}

function runtimeChecks(state) {
  const dir = runtimeDir();
  if (!isFile(path.join(dir, 'bin', 'aca.mjs'))) return [fail('runtime copy missing', 'run `aca install`')];
  const mark = readJson(path.join(dir, MARKER), null);
  const out = [ok(`runtime ${mark?.version ?? '?'} at ${tildify(dir)}`)];
  if (state.source && isFile(path.join(state.source, 'bin', 'aca.mjs')) && mark?.hash && sourceHash(state.source) !== mark.hash) {
    out.push(warn(`source folder changed since install (${tildify(state.source)})`, 'run `aca update`'));
  }
  return out;
}

function agentChecks(agent, state, skills) {
  const out = [];
  const label = agent.name;
  const file = agent.instructions();
  if (file) {
    const present = Boolean(findBlock(readText(file) ?? '', 'global'));
    out.push(present ? ok(`${label}: standards block in ${tildify(file)}`) : fail(`${label}: standards block missing in ${tildify(file)}`, 'run `aca install`'));
  }
  const missing = skills.filter((n) => !isFile(path.join(agent.skills(), n, MARKER)));
  out.push(missing.length ? fail(`${label}: skills missing (${missing.join(', ')})`, 'run `aca install`') : ok(`${label}: ${skills.length} skills in ${tildify(agent.skills())}`));
  for (const name of state.mcp ?? []) {
    if (agent.mcp) out.push(hasServer(agent, name) ? ok(`${label}: MCP ${name}`) : warn(`${label}: MCP ${name} not configured`, `run \`aca add ${name}\``));
  }
  return out;
}

/** Which mode the edit guard is in, with how to change it. */
function guardNote(name) {
  const { mode } = modeInfo();
  const hint = { off: 'turn it on with `aca lock mode watch`', watch: 'it only logs conflicts; `aca lock mode enforce` makes it hold them', enforce: 'turn it off with `aca lock mode off`' }[mode];
  return note(`${name}: edit guard is ${mode}`, hint);
}

async function hookChecks(agent, state) {
  if (!agent.hooks || !state.hooks?.includes(agent.id)) return [];
  const config = readJson(agent.hooks.file(), null);
  const found = findHooks(config, agent.hooks.id);
  const keys = Object.keys(HOOK_EVENTS[agent.hooks.id]);
  const missing = keys.filter((key) => !found[key]);
  if (missing.length) return [fail(`${agent.name}: hooks missing or incomplete in ${tildify(agent.hooks.file())} (${missing.join(', ')})`, 'run `aca update`')];
  const out = [];
  for (const key of keys) {
    const smoke = await smokeHook(ourHandler(config, agent.hooks.id, key));
    out.push({ ...smoke, text: `${agent.name}: ${key} hook ${smoke.text}` });
  }
  if (keys.includes('edit')) out.push(guardNote(agent.name));
  if (agent.id === 'codex') out.push(note('Codex: new hooks need a one-time review', 'open Codex and run /hooks to trust them'));
  return out;
}

/** Checks for this machine and the recorded install. */
export async function machineChecks() {
  const out = [nodeCheck(), which('git') ? ok('git found') : warn('git not found', 'the built-in gate checks need git')];
  const state = readState();
  if (!state) return [...out, warn('aca is not installed', 'run `aca install`')];
  out.push(ok(`installed: aca ${state.aca} for ${state.agents.join(', ') || 'no agents'}`));
  if (state.aca !== packageVersion()) out.push(warn(`this aca is ${packageVersion()}, the install is ${state.aca}`, 'run `aca update`'));
  out.push(...runtimeChecks(state));
  out.push(which('aca') ? ok(`\`aca\` on PATH (${tildify(which('aca'))})`) : warn('`aca` is not on your PATH yet', 'open a new terminal, or add ~/.aca/bin to PATH'));

  // Expect the skills this version ships, even when the runtime copy that should hold them is gone.
  const skills = skillNames(path.join(isDir(path.join(runtimeDir(), 'skills')) ? runtimeDir() : PKG_ROOT, 'skills'));
  for (const agent of AGENTS.filter((a) => state.agents.includes(a.id))) {
    out.push(...agentChecks(agent, state, skills));
    out.push(...(await hookChecks(agent, state)));
  }
  return out;
}

/** Checks for one project. */
export function projectChecks(root) {
  const cfg = loadConfig(root);
  if (!cfg) return [fail('.aca/config.json is missing or empty', 'run `aca init`')];
  const out = [ok(`${cfg.project.name} (${cfg.project.kind})`)];
  const trust = trustState(root, cfg);
  if (trust === 'trusted') out.push(ok('commands trusted for hooks'));
  else out.push(warn(trust === 'changed' ? 'gate commands changed since you trusted them' : 'hooks are inactive here', 'review .aca/config.json, then run `aca trust`'));
  out.push(cfg.commands.test ? ok(`test: \`${cfg.commands.test}\``) : warn('no test command configured', 'set commands.test in .aca/config.json'));
  const agentsText = readText(path.join(root, 'AGENTS.md')) ?? '';
  out.push(findBlock(agentsText, 'project') ? ok('AGENTS.md has the aca block') : warn('AGENTS.md has no aca block', 'run `aca init --apply`'));
  out.push(isFile(path.join(root, 'mem', 'ACTIVE_CONTEXT.md')) ? ok('mem/ACTIVE_CONTEXT.md present') : warn('mem/ACTIVE_CONTEXT.md missing', 'run `aca init --apply`'));
  out.push(inGit(root) ? ok('git repository') : warn('not a git repository', 'the built-in gate checks need git (edits are still noticed by file size and time)'));

  const evidence = readGateState(root, 'evidence');
  if (!evidence) out.push(warn('the gate has not run here yet', 'run `aca gate`'));
  else if (evidence.fingerprint !== fingerprint(root)) out.push(warn('last gate result is older than the working tree', 'run `aca gate`'));
  else out.push(evidence.ok ? ok('last gate passed on the current tree') : fail('last gate failed on the current tree', 'run `aca gate` for details'));
  out.push(isDir(path.join(root, '.github', 'workflows')) ? ok('CI workflows present') : warn('no CI workflows', 'aca init --ci writes a starter (only where none exists)'));
  return out;
}
