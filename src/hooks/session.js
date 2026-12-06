// Per-project hook bookkeeping in .aca/state/session.json: the tree as it was at the last stop,
// and how many times a failing gate has already sent the agent back to work.

import { readState, writeState } from '../gate/state.js';

const STALE_MS = 15 * 60 * 1000;

export const readSession = (root) => readState(root, 'session', {}) ?? {};

/** Save the session. Returns false when the file cannot be written, so callers can fail open. */
export function writeSession(root, session) {
  try {
    writeState(root, 'session', session);
    return true;
  } catch {
    return false;
  }
}

/** Retries already used. A block older than 15 minutes counts as a new episode. */
export function usedAttempts(session, now = Date.now()) {
  const at = Date.parse(session.attemptAt ?? '');
  return Number.isNaN(at) || now - at > STALE_MS ? 0 : session.attempts ?? 0;
}
