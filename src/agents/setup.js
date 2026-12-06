// Builds the install and uninstall plans from what the user chose.
// Building a plan has no side effects; running it (core/plan.js) is what writes files.

import fs from 'node:fs';
import path from 'node:path';
import { readText, readJson, isDir, isFile } from '../core/fsx.js';
import { writeFileOp, blockOp, removeBlockOp, jsonOp, copyDirOp, removeDirOp, removeFilesOp } from '../core/plan.js';
import { PKG_ROOT, acaHome, runtimeDir } from '../core/paths.js';
import { standardsFile, standardsText, standardsTemplate } from './standards.js';
import { AGENTS, AGENT_IDS } from './defs.js';
import { addHooks, stripHooks, HOOK_AGENTS } from './hookcfg.js';
import { hookSpec } from './hookcmd.js';
import { addMcpOp, removeMcpOp } from './mcp.js';
import { runtimeOp, removeRuntimeOp, launcherOps, launcherFiles, binDir } from './runtime.js';
import { pathOps, removePathOps } from './pathenv.js';

const BLOCK_ID = 'global';

export { standardsFile, standardsText };

export const stateFile = () => path.join(acaHome(), 'state.json');

export const packageVersion = () => readJson(path.join(PKG_ROOT, 'package.json'), {}).version ?? '0.0.0';

/** What the last install recorded, or null. */
export function readState() {
  try {
    return readJson(stateFile(), null);
  } catch {
    return null;
  }
}

const unique = (items) => [...new Set(items)];

/** A hooks file with nothing but its schema version has nothing left worth keeping. */
const onlyVersion = (cfg) => Object.keys(cfg).every((key) => key === 'version');

const skillsRoot = () => path.join(PKG_ROOT, 'skills');

/** Names of the skills shipped in skills/ (folders starting with `aca-`). */
export function skillNames(root = skillsRoot()) {
  if (!isDir(root)) return [];
  return fs.readdirSync(root).filter((n) => n.startsWith('aca-') && isDir(path.join(root, n))).sort();
}

function describeNotes(agents, hooks) {
  const has = (id) => agents.some((a) => a.id === id);
  const notes = [];
  if (has('cursor')) notes.push(`Cursor has no global rules file. Paste ${standardsFile()} into Settings > Rules > User Rules.`);
  if (hooks && has('codex')) notes.push('Codex asks you to review new hooks once: run /hooks in Codex and trust them.');
  if (hooks && has('gemini')) notes.push('Gemini CLI: /hooks panel lists the new hooks.');
  const noHooks = agents.filter((a) => !a.hooks).map((a) => a.name);
  if (hooks && noHooks.length) notes.push(`No hook support for ${noHooks.join(', ')}: they rely on AGENTS.md, \`aca gate\` and CI.`);
  notes.push('Hooks and the gate only act in repositories that have .aca/ (run `aca init` there).');
  return notes;
}

function hookOps(agents) {
  const spec = hookSpec();
  return agents.filter((a) => a.hooks && HOOK_AGENTS.includes(a.hooks.id)).map((a) => jsonOp(a.hooks.file(), (cfg) => addHooks(cfg, a.hooks.id, spec)));
}

function skillOps(agents, root) {
  const version = packageVersion();
  const ops = [];
  for (const dir of unique(agents.map((a) => a.skills()))) {
    for (const name of skillNames(root)) ops.push(copyDirOp(path.join(root, name), path.join(dir, name), version));
  }
  return ops;
}

/**
 * The install plan.
 * Options: agents (definitions), hooks (bool), servers (registry MCP components), addPath (bool),
 * runner (process runner, for tests), skills (folder with aca-* skills).
 */
export function planInstall({ agents, hooks = false, servers = [], addPath = true, runner, skills = skillsRoot() } = {}) {
  const standards = standardsText();
  const ops = [runtimeOp(packageVersion()), ...launcherOps()];
  if (addPath) ops.push(...pathOps(binDir()));
  ops.push(writeFileOp(standardsFile(), `${standardsTemplate().trimEnd()}\n`));

  for (const file of unique(agents.map((a) => a.instructions()).filter(Boolean))) ops.push(blockOp(file, BLOCK_ID, standards));
  ops.push(...skillOps(agents, skills));
  if (hooks) ops.push(...hookOps(agents));
  for (const s of servers) ops.push(addMcpOp(s.server, agents, { runner }));

  const prev = readState();
  const fromRuntime = path.resolve(PKG_ROOT) === path.resolve(runtimeDir());
  const state = {
    aca: packageVersion(),
    agents: agents.map((a) => a.id),
    hooks: hooks ? agents.filter((a) => a.hooks).map((a) => a.id) : [],
    mcp: servers.map((s) => s.server.name),
    path: addPath && !process.env.ACA_NO_PATH,
    source: fromRuntime ? (prev?.source ?? null) : PKG_ROOT,
  };
  ops.push(jsonOp(stateFile(), () => state));
  return { ops, notes: describeNotes(agents, hooks), state };
}

/**
 * Remove ~/.aca/standards.md only while it still equals the template (the user may have edited it).
 * The template is read now: when aca runs from its installed copy, that copy is deleted before this op applies.
 */
function removeStandardsOp() {
  const file = standardsFile();
  const original = standardsTemplate().trimEnd();
  const preview = () => {
    const cur = readText(file);
    if (cur === null) return { action: 'same', note: 'absent' };
    return cur.trimEnd() === original ? { action: 'remove' } : { action: 'skip', note: 'edited by you, kept' };
  };
  return {
    kind: 'file',
    target: file,
    preview,
    apply({ backup }) {
      const p = preview();
      if (p.action === 'remove') {
        backup.save(file);
        fs.rmSync(file, { force: true });
      }
      return p;
    },
  };
}

/** Skill folders aca owns inside `dir` (any `aca-*` folder; removeDirOp skips foreign ones). */
function ownedSkills(dir) {
  if (!isDir(dir)) return [];
  return fs.readdirSync(dir).filter((n) => n.startsWith('aca-')).map((n) => path.join(dir, n));
}

/** The uninstall plan. Without recorded state, every known agent is cleaned (no-ops where nothing is found). */
export function planUninstall({ state = readState(), runner } = {}) {
  const ids = state?.agents?.length ? state.agents : AGENT_IDS;
  const agents = AGENTS.filter((a) => ids.includes(a.id));
  const ops = [];

  for (const file of unique(agents.map((a) => a.instructions()).filter(Boolean))) ops.push(removeBlockOp(file, BLOCK_ID));
  for (const dir of unique(agents.map((a) => a.skills()))) ownedSkills(dir).forEach((d) => ops.push(removeDirOp(d)));
  for (const a of agents.filter((x) => x.hooks && isFile(x.hooks.file()))) {
    ops.push(jsonOp(a.hooks.file(), (cfg) => stripHooks(cfg, a.hooks.id), { removeIf: onlyVersion }));
  }
  for (const name of state?.mcp ?? []) ops.push(removeMcpOp(name, agents, { runner }));

  ops.push(...removePathOps(binDir()), removeFilesOp(launcherFiles()), removeRuntimeOp(), removeStandardsOp(), removeFilesOp([stateFile()]));
  return { ops, agents };
}
