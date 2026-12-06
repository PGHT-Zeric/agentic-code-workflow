// Always-on token cost: the text that enters every session before the first prompt.
// Estimates use ~4 characters per token. The goal is to notice growth, not to bill anyone.

import fs from 'node:fs';
import path from 'node:path';
import { readText, isDir } from '../core/fsx.js';
import { countTokens } from '../core/tokens.js';
import { findBlock, removeBlock } from '../core/blocks.js';
import { PKG_ROOT } from '../core/paths.js';
import { loadConfig } from '../project/config.js';
import { buildBrief } from '../hooks/brief.js';
import { standardsText } from './standards.js';
import { listComponents } from './registry.js';

export const TARGET_TOKENS = 1500;
const BLOCK_MARKERS = 12; // the begin/end comment lines around a managed block

function frontmatter(text) {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? '';
  const field = (key) => new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(head)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? '';
  return { name: field('name'), description: field('description') };
}

/** Agents load each skill's name and description up front; the body is read only on demand. */
export function skillRows(root = path.join(PKG_ROOT, 'skills')) {
  if (!isDir(root)) return [];
  return fs.readdirSync(root).filter((n) => n.startsWith('aca-') && isDir(path.join(root, n))).sort().map((n) => {
    const { name, description } = frontmatter(readText(path.join(root, n, 'SKILL.md')) ?? '');
    return { name: n, tokens: countTokens(`${name}: ${description}`) };
  });
}

const sum = (rows) => rows.reduce((total, r) => total + (r.tokens ?? 0), 0);

function projectRows(root) {
  const cfg = loadConfig(root);
  if (!cfg) return [];
  const rows = [];
  const body = findBlock(readText(path.join(root, 'AGENTS.md')) ?? '', 'project')?.body;
  if (body) rows.push({ label: 'project block in AGENTS.md', tokens: countTokens(body) + BLOCK_MARKERS });
  rows.push({ label: 'session brief (when hooks are on)', tokens: countTokens(buildBrief(root, cfg)) });
  return rows;
}

/** AGENTS.md text outside the aca block: yours, but agents load it every session too. */
function ownTokens(root) {
  const text = readText(path.join(root, 'AGENTS.md'));
  return text === null ? null : countTokens(removeBlock(text, 'project').text);
}

/** Measure the always-on cost. `root` adds the current project; `mcp` is the installed server names. */
export function measureBudget({ root = null, mcp = [] } = {}) {
  const skills = skillRows();
  const rows = [
    { label: 'global standards', tokens: countTokens(standardsText()) + BLOCK_MARKERS },
    { label: `skills (${skills.length} x name+description)`, tokens: sum(skills) },
    ...(root ? projectRows(root) : []),
  ];
  const known = listComponents().filter((c) => c.kind === 'mcp' && mcp.includes(c.server.name));
  const servers = known.map((c) => ({ label: c.id, tokens: c.tokens ?? null }));
  const total = sum(rows);
  const yours = root ? ownTokens(root) : null; // reported, never counted toward the target
  return { rows, total, target: TARGET_TOKENS, servers, withServers: total + sum(servers), yours };
}
