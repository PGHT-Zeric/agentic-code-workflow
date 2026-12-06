// An agent session as the edit guard knows it: a short name, and the task it declared.

import { entryPath, readEntry, saveEntry } from './state.js';
import { taskPriority } from '../tasks/store.js';

/** The short, filename-safe name of a session: the first 8 letters and digits of its id. */
export function sessionKey(raw) {
  return typeof raw === 'string' ? raw.replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toLowerCase() : '';
}

/** The session named in a hook payload (Cursor: conversation_id; Claude Code, Codex, Gemini: session_id). */
export const payloadSession = (payload) => sessionKey(payload?.conversation_id ?? payload?.session_id);

/** Remember which task a session works on. It outlives the turn: priorities apply for the whole chat. */
export function declareTask(root, session, task) {
  saveEntry(entryPath(root, 'sessions', session), { session, task, at: new Date().toISOString() });
}

/** The task id a session declared, or null. */
export const declaredTask = (root, session) => readEntry(entryPath(root, 'sessions', session))?.task ?? null;

/** { session, agent, task, priority } for a session. No declared (or no longer open) task means medium. */
export function whoIs(root, agent, session) {
  const declared = declaredTask(root, session);
  const priority = declared ? taskPriority(root, declared) : null;
  return { session, agent, task: priority ? declared : null, priority: priority ?? 'medium' };
}
