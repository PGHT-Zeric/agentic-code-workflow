// Deterministic project map. Generated on demand, never stored as always-on context.

import { listFiles } from '../core/fsx.js';
import { clipTokens } from '../core/tokens.js';
import { detectProject } from './detect.js';

const ENTRY = /^(src\/)?(index|main|app|server|cli)\.(m?[jt]sx?|py|go|rs)$|^cmd\/[^/]+\/main\.go$|^manage\.py$|^bin\/[^/]+$/;

function treeLines(files) {
  const top = new Map();
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length < 2) continue;
    const entry = top.get(parts[0]) ?? { n: 0, sub: new Map() };
    entry.n++;
    if (parts.length > 2) entry.sub.set(parts[1], (entry.sub.get(parts[1]) ?? 0) + 1);
    top.set(parts[0], entry);
  }
  const dirs = [...top.entries()].sort((a, b) => b[1].n - a[1].n);
  return dirs.slice(0, 12).map(([name, e], i) => {
    const subs = [...e.sub.entries()].sort((a, b) => b[1] - a[1]);
    const shown = i < 6 ? subs.slice(0, 6).map(([s, n]) => `${s}/ ${n}`) : [];
    const more = i < 6 && subs.length > 6 ? [`+${subs.length - 6} more`] : [];
    return `  ${name}/ (${e.n})${shown.length ? `: ${[...shown, ...more].join(' · ')}` : ''}`;
  });
}

function list(names, limit) {
  if (!names.length) return '-';
  const rest = names.length - limit;
  return names.slice(0, limit).join(', ') + (rest > 0 ? ` (+${rest})` : '');
}

/** Build the map text. `d` may be passed to avoid re-detecting. */
export function buildMap(root, { maxTokens = 800, detected = null } = {}) {
  const files = listFiles(root);
  const d = detected ?? detectProject(root, { files });
  const langs = d.languages.map((l) => `${l.lang} ${l.pct}%`).join(' ') || 'no source yet';
  const entries = [...new Set([...d.entries, ...files.filter((f) => ENTRY.test(f))])];
  const cmds = Object.entries(d.commands).filter(([, v]) => v).map(([k, v]) => `${k}=\`${v}\``).join(' | ') || 'none detected';
  const docs = files.filter((f) => /^docs\/[^/]+\.md$/i.test(f) || /^readme/i.test(f)).map((f) => f);
  const a = d.agentFiles;
  const agent = [a.agents && 'AGENTS.md', a.claude && 'CLAUDE.md', a.gemini && 'GEMINI.md', a.copilot && 'copilot-instructions',
    a.cursorRules && `.cursor/rules(${a.cursorRules})`, a.skills && `skills(${a.skills})`, a.acaConfig && '.aca'].filter(Boolean);
  const out = [
    `${d.name} · ${d.kind} · ${d.stacks.join('+') || 'no stack'}${d.pm ? ` (${d.pm})` : ''} · ${d.totalFiles}${d.capped ? '+' : ''} files · ${langs}`,
    `entry: ${list(entries, 6)}`,
    'tree:',
    ...treeLines(files),
    `commands: ${cmds}`,
    `deps: runtime ${list(d.deps.runtime, 8)} | dev ${list(d.deps.dev, 5)}`,
    `tests: ${d.hasTests ? 'present' : 'none found'} · ci: ${list(d.ci, 3)} · monorepo: ${d.monorepo ? 'yes' : 'no'}`,
    `docs: ${list(docs, 5)}`,
    `agent files: ${list(agent, 8)}`,
  ];
  return clipTokens(out.join('\n'), maxTokens);
}
