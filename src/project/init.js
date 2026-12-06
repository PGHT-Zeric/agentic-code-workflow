// Plan the files `aca init` adds to a project. Planning is read-only; the caller
// decides whether to apply. Existing files are never overwritten or restructured.

import path from 'node:path';
import { readText, isFile, fileHash } from '../core/fsx.js';
import { upsertBlock } from '../core/blocks.js';
import { writeFileOp, blockOp } from '../core/plan.js';
import { readTemplate } from '../core/template.js';
import { detectProject } from './detect.js';
import { defaultConfig, configPath, loadConfig } from './config.js';
import { planCi } from './ci.js';

const SHIM_FILES = { claude: 'CLAUDE.md', gemini: 'GEMINI.md' };
const CODEX_LIMIT = 24 * 1024;

const template = readTemplate;
const fill = (text, vars) => text.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
const today = () => new Date().toISOString().slice(0, 10);

/** The managed block that goes into AGENTS.md. */
export function renderBlock(cfg) {
  const lines = Object.entries(cfg.commands).filter(([, v]) => v).map(([k, v]) => `- ${k}: \`${v}\``);
  const commands = lines.length ? lines.join('\n') : '- None detected. Set them in `.aca/config.json`.';
  return fill(template('project', 'project-block.md'), { commands }).trimEnd();
}

function findings(d, config, root) {
  const notes = [];
  if (d.needsInstall) notes.push('Dependencies are not installed; install them so the gate can run.');
  if (!config.commands.test) notes.push('No test command detected. The gate will report "not configured" for tests.');
  if (!d.git) notes.push('Not a git repository: the built-in gate checks need git. Edits are still noticed by file size and time.');
  if (d.agentFiles.cursorRules || d.agentFiles.cursorrulesFile || d.agentFiles.skills) notes.push('Existing Cursor rules/skills found: left untouched.');
  if (d.ci.length) notes.push(`CI already present (${d.ci[0]}): left untouched.`);
  const agents = readText(path.join(root, 'AGENTS.md'));
  if (agents && Buffer.byteLength(agents) > CODEX_LIMIT) notes.push('AGENTS.md is large; Codex stops reading it at 32 KiB.');
  return notes;
}

/**
 * Build the init plan.
 * Options: kind, shims (['claude'] by default), docs (force doc skeletons), ci.
 */
export function planInit(root, opts = {}) {
  const detected = detectProject(root);
  const kind = opts.kind ?? detected.kind;
  const config = loadConfig(root) ?? defaultConfig({ ...detected, kind });
  const at = (...p) => path.join(root, ...p);
  const ops = [writeFileOp(configPath(root), `${JSON.stringify(config, null, 2)}\n`), writeFileOp(at('.aca', '.gitignore'), 'state/\n')];

  const block = renderBlock(config);
  ops.push(isFile(at('AGENTS.md'))
    ? blockOp(at('AGENTS.md'), 'project', block)
    : writeFileOp(at('AGENTS.md'), upsertBlock(`# ${config.project.name}\n`, 'project', block)));

  for (const shim of opts.shims ?? ['claude']) ops.push(blockOp(at(SHIM_FILES[shim]), 'import', '@AGENTS.md'));

  const vars = { date: today() };
  for (const f of ['ACTIVE_CONTEXT.md', 'KEY_DECISIONS.md', 'GOTCHAS.md']) {
    ops.push(writeFileOp(at('mem', f), fill(template('project', f), vars)));
  }
  if (kind === 'greenfield' || opts.docs) {
    for (const f of ['PLAN.md', 'ARCHITECTURE.md', 'ROADMAP.md']) ops.push(writeFileOp(at('docs', f), template('project', 'docs', f)));
  }
  if (opts.ci && !detected.ci.length) ops.push(...planCi(root, detected, config, { release: opts.release }));

  return { detected, config, kind, ops, notes: findings(detected, config, root), configHash: fileHash(JSON.stringify(config)) };
}

export const WILL_NOT = 'Will not touch: source code, lockfiles, existing CI, .gitignore, existing docs or mem files, installed dependencies.';
