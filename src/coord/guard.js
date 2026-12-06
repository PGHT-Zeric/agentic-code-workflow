// The decision for one edit. Free file: allow. Busy file: in `enforce` mode hold the edit (the hook waits)
// until the owner's turn ends, then allow; if the hold runs out, refuse with a message the agent can act on.
// In `watch` mode nothing is ever held: conflicts are only written to the journal, once each.

import { setTimeout as delay } from 'node:timers/promises';
import { appendJournal } from '../memory/journal.js';
import { tryClaim, putWait, clearWait, activeWaits, yieldClaims, STALE_MS, ACTIVE_MS } from './claims.js';
import { waitCycle, pickVictim } from './rank.js';
import { entryPath, readEntry, saveEntry } from './state.js';

export const HOLD_MS = 20_000;
export const POLL_MS = 250;

const brief = ({ session, agent, priority, task }) => ({ session, agent, priority, task });

/** Hold, poll, stale and active times. Environment overrides (milliseconds) are for tests and tuning. */
export function guardSettings(env = process.env) {
  const ms = (key, fallback, max) => {
    const raw = env[key];
    const n = raw === undefined || raw === '' ? NaN : Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : fallback;
  };
  return {
    hold: ms('ACA_COORD_HOLD_MS', HOLD_MS, 40_000),
    poll: Math.max(20, ms('ACA_COORD_POLL_MS', POLL_MS, 5000)),
    staleMs: ms('ACA_COORD_STALE_MS', STALE_MS, 24 * 3_600_000),
    activeMs: ms('ACA_COORD_ACTIVE_MS', ACTIVE_MS, 60_000),
  };
}

function note(root, event, fields) {
  try {
    appendJournal(root, { kind: 'coord', event, ...fields });
  } catch {
    // the journal is a convenience: a full disk must not stop an edit
  }
}

/** Watch mode: let the edit through and write the conflict down once per owner. */
function noteConflict(root, who, target, other, mode, now) {
  const file = entryPath(root, 'waits', who.session);
  const prev = readEntry(file);
  if (!(prev?.watch && prev.key === target.key && prev.noted === other.since)) {
    note(root, 'conflict', { mode, file: target.rel, who: brief(who), holder: brief(other) });
    saveEntry(file, { session: who.session, agent: who.agent, priority: who.priority, file: target.rel, key: target.key, watch: true, noted: other.since, since: now, seen: now });
  }
  return { allow: true, conflict: other };
}

/** If I am the one in a wait cycle that goes last, give up the files the others wait for and step back. */
function stepBack(root, who, { now, activeMs }) {
  const waits = activeWaits(root, { now, activeMs });
  const holderOf = (w) => readEntry(entryPath(root, 'claims', w.key))?.session;
  const chain = waitCycle(who.session, waits, holderOf);
  if (!chain.length || pickVictim(chain, waits) !== who.session) return null;
  const wanted = new Set(waits.filter((w) => w.session !== who.session).map((w) => w.key));
  const dropped = yieldClaims(root, who.session, wanted);
  clearWait(root, who.session);
  const winner = waits.find((w) => w.session === chain.at(-1));
  note(root, 'yield', { who: brief(who), winner: brief(winner), dropped });
  return { allow: false, why: 'deadlock', winner, dropped };
}

/**
 * Decide one edit of `target` ({ rel, key }) by `who` ({ session, agent, task, priority }).
 * Returns { allow: true, waitedMs } or { allow: false, why: 'held', holder, queued } or
 * { allow: false, why: 'deadlock', winner, dropped }; in watch mode { allow: true, conflict }.
 */
export async function guardEdit({ root, who, target, mode = 'enforce', hold = HOLD_MS, poll = POLL_MS, staleMs = STALE_MS, activeMs = ACTIVE_MS, clock = Date.now, sleep = delay }) {
  const started = clock();
  let waited = false;
  for (;;) {
    const now = clock();
    const result = tryClaim(root, who, target, { now, staleMs, activeMs });
    if (result.state === 'granted') {
      clearWait(root, who.session);
      const waitedMs = waited ? now - started : 0;
      if (waited) note(root, 'waited', { file: target.rel, who: brief(who), ms: waitedMs });
      return { allow: true, waitedMs };
    }
    const other = result.holder ?? result.ahead;
    if (mode !== 'enforce') return noteConflict(root, who, target, other, mode, now);

    putWait(root, who, target, now, { activeMs });
    waited = true;
    const lost = stepBack(root, who, { now, activeMs });
    if (lost) return lost;
    if (now - started >= hold) {
      note(root, 'held', { file: target.rel, who: brief(who), holder: brief(other), ms: now - started });
      return { allow: false, why: 'held', holder: other, queued: result.state === 'queued' };
    }
    await sleep(Math.min(poll, hold - (now - started)));
  }
}
