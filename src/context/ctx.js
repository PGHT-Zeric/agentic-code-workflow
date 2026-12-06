// `aca ctx`: the smallest useful brief for a task. Memory hits as an index (ids and
// snippets, not bodies), likely files with reasons, and the verify commands.

import { clipTokens, countTokens } from '../core/tokens.js';
import { branchName } from '../core/git.js';
import { loadConfig } from '../project/config.js';
import { loadSections, searchMem, readActive } from '../memory/store.js';
import { taskLine, taskSummary } from '../tasks/store.js';
import { likelyFiles } from './likely.js';

const short = (text, n = 140) => (text.length > n ? `${text.slice(0, n - 3)}...` : text);

function verifyLine(cfg) {
  const cmds = Object.entries(cfg.commands).filter(([k, v]) => v && ['test', 'lint', 'typecheck', 'build'].includes(k));
  return cmds.length ? `Verify: ${cmds.map(([, v]) => `\`${v}\``).join(' · ')}` : 'Verify: no commands configured (.aca/config.json)';
}

function memoryRows(hits) {
  return hits.map((h) => `  ${h.section.id}  [${h.section.type}] ~${h.section.tokens}t  ${h.snippet}`);
}

/** Build the brief. Returns { text, data } so callers can print or serialize it. */
export function buildCtx(root, task, { maxTokens = null } = {}) {
  const cfg = loadConfig(root);
  if (!cfg) throw new Error('This folder has no .aca/config.json. Run `aca init` first.');
  const cap = maxTokens ?? cfg.context.maxTokens;
  const active = readActive(root);
  const hits = task ? searchMem(root, cfg, task, { limit: 5 }) : [];
  const files = task ? likelyFiles(root, task, { limit: 8 }) : [];
  const branch = branchName(root);

  const out = [`ctx${task ? ` · "${short(task, 80)}"` : ''} · ${cfg.project.name} (${cfg.project.kind})${branch ? ` · ${branch}` : ''}`];
  if (active?.task) out.push(`Active: ${short(active.task)}${active.next ? ` | Next: ${short(active.next)}` : ''}`);
  if (active?.blockers) out.push(`Blocked: ${short(active.blockers)}`);
  const tasks = taskLine(root);
  if (tasks) out.push(tasks);
  if (task) {
    out.push(hits.length ? `Memory (${hits.length}), read with \`aca mem show <id>\`:` : 'Memory: no matching sections.');
    out.push(...memoryRows(hits));
    out.push(files.length ? `Likely files (${files.length}):` : 'Likely files: none matched.');
    out.push(...files.map((f) => `  ${f.file}  ${f.why}`));
  } else {
    const sections = loadSections(root, cfg);
    out.push(`Memory: ${sections.length} sections. Search with \`aca mem search "<words>"\`.`);
  }
  out.push(verifyLine(cfg));

  const text = clipTokens(out.join('\n'), cap);
  return {
    text,
    data: { task, project: cfg.project, active, tasks: taskSummary(root), memory: hits.map((h) => ({ id: h.section.id, type: h.section.type, tokens: h.section.tokens, snippet: h.snippet })), files, tokens: countTokens(text) },
  };
}
