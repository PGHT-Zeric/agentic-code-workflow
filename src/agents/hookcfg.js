// Adds and removes aca hook entries in each agent's config file.
// Pure functions over the parsed JSON, so they plug into `jsonOp` and are easy to test.
// Our entries are recognised by their command (`...aca.mjs hook ...`); user hooks stay untouched.

import { START_SEC, STOP_SEC, EDIT_SEC, hookLine } from './hookcmd.js';

export const HOOK_AGENTS = ['cursor', 'claude', 'codex', 'gemini'];

// `edit` (before a file is changed) exists only where the agent documents a pre-tool hook that can refuse a call
// and whose edit-tool input we have a shape for. Codex and Gemini CLI get start and stop only. `compact` (before
// the agent summarizes a long chat) saves a checkpoint the next start brief shows; only Claude Code has it.
export const HOOK_EVENTS = {
  cursor: { start: 'sessionStart', stop: 'stop', edit: 'preToolUse' },
  claude: { start: 'SessionStart', stop: 'Stop', edit: 'PreToolUse', compact: 'PreCompact' },
  codex: { start: 'SessionStart', stop: 'Stop' },
  gemini: { start: 'SessionStart', stop: 'AfterAgent' },
};

// The tools that change files, by each agent's own names (a matcher is a regular expression). Cursor documents
// only Write and Delete and reports a StrReplace as Write; the rest are named in case an update reports raw names.
const EDIT_TOOLS = {
  cursor: 'Write|StrReplace|MultiStrReplace|MultiEdit|ApplyPatch|EditNotebook|Delete',
  claude: 'Edit|Write|MultiEdit|NotebookEdit',
};

const OURS = /aca\.mjs["']?\s+hook\s/;

const SECONDS = { start: START_SEC, stop: STOP_SEC, edit: EDIT_SEC, compact: START_SEC };
const seconds = (key) => SECONDS[key];

/** True when a hook handler was written by aca. */
export function isOurs(handler) {
  const texts = [handler?.command, handler?.commandWindows, (handler?.args ?? []).join(' ')];
  return texts.some((t) => typeof t === 'string' && OURS.test(t));
}

// Cursor counts follow-ups per conversation, so its own cap (default 5) could silently end
// enforcement mid-conversation. aca caps retries itself (gate.maxRetries), hence `null`.
function cursorEntry(spec, key) {
  const entry = { command: hookLine(spec, 'cursor', key), timeout: seconds(key) };
  if (key === 'stop') return { ...entry, loop_limit: null };
  return key === 'edit' ? { ...entry, matcher: EDIT_TOOLS.cursor } : entry;
}

function claudeEntry(spec, key) {
  const handler = { type: 'command', command: spec.node, args: [spec.script, 'hook', 'claude', key], timeout: seconds(key) };
  return key === 'edit' ? { matcher: EDIT_TOOLS.claude, hooks: [handler] } : { hooks: [handler] };
}

function codexEntry(spec, key) {
  const line = hookLine(spec, 'codex', key);
  const handler = {
    type: 'command',
    command: line,
    ...(spec.platform === 'win32' ? { commandWindows: line } : {}),
    timeout: seconds(key),
    statusMessage: key === 'stop' ? 'aca: checking the work' : 'aca: loading context',
  };
  return key === 'start' ? { matcher: 'startup|resume', hooks: [handler] } : { hooks: [handler] };
}

function geminiEntry(spec, key) {
  const handler = {
    name: `aca-${key}`,
    type: 'command',
    command: hookLine(spec, 'gemini', key),
    timeout: seconds(key) * 1000,
    description: key === 'stop' ? 'aca: run the quality gate' : 'aca: load project context',
  };
  return { hooks: [handler] };
}

const BUILD = { cursor: cursorEntry, claude: claudeEntry, codex: codexEntry, gemini: geminiEntry };

/** Remove our handlers from a list of entries; keep the user's. */
function cleanList(list) {
  const kept = [];
  for (const entry of list) {
    if (!Array.isArray(entry?.hooks)) {
      if (!isOurs(entry)) kept.push(entry); // Cursor shape: the entry is the handler
      continue;
    }
    const rest = entry.hooks.filter((h) => !isOurs(h));
    if (rest.length === entry.hooks.length) kept.push(entry);
    else if (rest.length) kept.push({ ...entry, hooks: rest });
  }
  return kept;
}

/** Remove every aca hook for `agent`; tidy up what became empty. */
export function stripHooks(config, agent) {
  const table = config.hooks;
  if (!table || typeof table !== 'object') return config;
  let touched = false;
  for (const event of Object.values(HOOK_EVENTS[agent])) {
    if (!Array.isArray(table[event])) continue;
    const cleaned = cleanList(table[event]);
    if (JSON.stringify(cleaned) === JSON.stringify(table[event])) continue;
    touched = true;
    if (cleaned.length) table[event] = cleaned;
    else delete table[event];
  }
  if (touched && Object.keys(table).length === 0) delete config.hooks;
  return config;
}

/** Write (or refresh) every hook aca has for `agent`: start and stop, and edit where the agent supports it. */
export function addHooks(config, agent, spec) {
  stripHooks(config, agent);
  if (agent === 'cursor') config.version ??= 1;
  config.hooks ??= {};
  for (const [key, event] of Object.entries(HOOK_EVENTS[agent])) {
    (config.hooks[event] ??= []).push(BUILD[agent](spec, key));
  }
  return config;
}

/** Which of our hooks exist, as booleans: `{ start, stop }`, plus `edit` for agents that have it. */
export function findHooks(config, agent) {
  const found = {};
  for (const [key, event] of Object.entries(HOOK_EVENTS[agent])) {
    const list = Array.isArray(config?.hooks?.[event]) ? config.hooks[event] : [];
    found[key] = list.some((entry) => (Array.isArray(entry?.hooks) ? entry.hooks.some(isOurs) : isOurs(entry)));
  }
  return found;
}
