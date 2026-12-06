// Who goes first when agents want the same file: the higher task priority, then whoever asked first.
// A wait cycle (each holds what the next wants) is broken the same way: the one that would go last steps back.

import { LEVELS } from '../tasks/store.js';

const rankOf = (priority) => {
  const i = LEVELS.indexOf(priority);
  return i === -1 ? LEVELS.indexOf('medium') : i;
};

/** Negative when `a` goes before `b`. Both are { priority, since, session }. */
export function compareTurn(a, b) {
  return rankOf(a.priority) - rankOf(b.priority) || a.since - b.since || String(a.session).localeCompare(String(b.session));
}

/**
 * The sessions in a wait cycle that runs through `me` (me first), or [] when there is none.
 * `waits` are the live waits; `holderOf(wait)` names the session that holds the file the wait is for.
 */
export function waitCycle(me, waits, holderOf) {
  const bySession = new Map(waits.map((w) => [w.session, w]));
  const chain = [me];
  let cur = me;
  while (chain.length <= waits.length) {
    const wait = bySession.get(cur);
    const next = wait ? holderOf(wait) : undefined;
    if (!next || next === cur || (next !== me && chain.includes(next))) return [];
    if (next === me) return chain;
    chain.push(next);
    cur = next;
  }
  return [];
}

/** The session in a cycle that goes last, and so steps back. */
export function pickVictim(chain, waits) {
  const bySession = new Map(waits.map((w) => [w.session, w]));
  return chain.map((s) => bySession.get(s)).filter(Boolean).sort(compareTurn).at(-1)?.session;
}
