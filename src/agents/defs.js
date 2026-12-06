// Where each supported agent reads its global instructions, skills, MCP servers and hooks.
// Paths are functions so tests (and users) can move the home folder with environment variables.

import path from 'node:path';
import { homeDir } from '../core/paths.js';
import { UsageError } from '../core/args.js';
import { isDir, isFile } from '../core/fsx.js';
import { which } from '../core/proc.js';

const home = (...parts) => path.join(homeDir(), ...parts);
const codexHome = () => process.env.CODEX_HOME || home('.codex');
const copilotHome = () => process.env.COPILOT_HOME || home('.copilot');
const claudeHome = () => process.env.CLAUDE_CONFIG_DIR || home('.claude');
const configHome = () => process.env.XDG_CONFIG_HOME || home('.config');

/** Skills folder read by Codex, Cursor, Gemini CLI, Copilot CLI and OpenCode. */
export const sharedSkills = () => home('.agents', 'skills');

const opencodeFile = () => {
  const dir = path.join(configHome(), 'opencode');
  return isFile(path.join(dir, 'opencode.json')) && !isFile(path.join(dir, 'opencode.jsonc'))
    ? path.join(dir, 'opencode.json')
    : path.join(dir, 'opencode.jsonc');
};

// `mcp.id` is the agent name used by `add-mcp`; `hooks.id` selects the hook writer.
export const AGENTS = [
  {
    id: 'cursor',
    name: 'Cursor',
    probe: { dirs: () => [home('.cursor')], bin: 'cursor' },
    instructions: () => null, // Cursor keeps global rules in its settings, not in a file
    skills: sharedSkills,
    mcp: { id: 'cursor', file: () => home('.cursor', 'mcp.json') },
    hooks: { id: 'cursor', file: () => home('.cursor', 'hooks.json') },
  },
  {
    id: 'claude',
    name: 'Claude Code',
    probe: { dirs: () => [claudeHome()], bin: 'claude' },
    instructions: () => path.join(claudeHome(), 'CLAUDE.md'),
    skills: () => path.join(claudeHome(), 'skills'),
    mcp: { id: 'claude-code', file: () => home('.claude.json') },
    hooks: { id: 'claude', file: () => path.join(claudeHome(), 'settings.json') },
  },
  {
    id: 'codex',
    name: 'Codex',
    probe: { dirs: () => [codexHome()], bin: 'codex' },
    instructions: () => path.join(codexHome(), 'AGENTS.md'),
    skills: sharedSkills,
    mcp: { id: 'codex', file: () => path.join(codexHome(), 'config.toml') },
    hooks: { id: 'codex', file: () => path.join(codexHome(), 'hooks.json') },
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    probe: { files: () => [home('.gemini', 'settings.json')], bin: 'gemini' },
    instructions: () => home('.gemini', 'GEMINI.md'),
    skills: sharedSkills,
    mcp: { id: 'gemini-cli', file: () => home('.gemini', 'settings.json') },
    hooks: { id: 'gemini', file: () => home('.gemini', 'settings.json') },
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    probe: { dirs: () => [home('.gemini', 'antigravity'), home('.gemini', 'config')], bin: 'agy' },
    instructions: () => home('.gemini', 'GEMINI.md'),
    skills: () => home('.gemini', 'config', 'skills'),
    mcp: { id: 'antigravity', file: () => home('.gemini', 'config', 'mcp_config.json') },
    hooks: null,
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    probe: { dirs: () => [path.join(configHome(), 'opencode')], bin: 'opencode' },
    instructions: () => path.join(configHome(), 'opencode', 'AGENTS.md'),
    skills: sharedSkills,
    mcp: { id: 'opencode', file: opencodeFile },
    hooks: null,
  },
  {
    id: 'copilot',
    name: 'Copilot CLI',
    probe: { dirs: () => [copilotHome()], bin: 'copilot' },
    instructions: () => path.join(copilotHome(), 'copilot-instructions.md'),
    skills: sharedSkills,
    mcp: { id: 'github-copilot-cli', file: () => path.join(copilotHome(), 'mcp-config.json') },
    hooks: null,
  },
];

export const AGENT_IDS = AGENTS.map((a) => a.id);

/** Why an agent counts as installed on this machine, or null when it does not. */
function seenReason(agent) {
  const { dirs = () => [], files = () => [], bin } = agent.probe;
  const dir = dirs().find(isDir);
  if (dir) return dir;
  const file = files().find(isFile);
  if (file) return file;
  return bin && which(bin) ? `\`${bin}\` on PATH` : null;
}

/** Every known agent with `present` and `why`. */
export function detectAgents() {
  return AGENTS.map((agent) => {
    const why = seenReason(agent);
    return { ...agent, present: Boolean(why), why };
  });
}

/** Agents named by the user (ids, or "all"), or the ones found on this machine. */
export function pickAgents(names) {
  if (!names) return detectAgents().filter((a) => a.present);
  const wanted = names.includes('all') ? AGENT_IDS : names;
  const unknown = wanted.filter((id) => !AGENT_IDS.includes(id));
  if (unknown.length) throw new UsageError(`Unknown agent: ${unknown.join(', ')}. Known: ${AGENT_IDS.join(', ')}, all`);
  return AGENTS.filter((a) => wanted.includes(a.id));
}
