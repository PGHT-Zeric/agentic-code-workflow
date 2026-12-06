// Claims and waits. A claim says "this session is editing this file". It ends when the session's turn ends
// (the stop hook calls releaseSession) or, if that never happens, when nobody has touched it for `staleMs`.
// A wait says "this session is held back by someone's claim"; it counts only while it keeps being renewed.

import path from 'node:path';
import { withLock } from '../core/lockdir.js';
import { coordDir, entryPath, readEntry, saveEntry, dropEntry, listEntries } from './state.js';
import { compareTurn } from './rank.js';

export const STALE_MS = 5 * 60_000;
export const ACTIVE_MS = 6000;
const REFRESH_MS = 3000;
const WAIT_KEEP_MS = 60_000;
const SESSION_KEEP_MS = 24 * 3_600_000;

const lockPath = (root, key) => path.join(coordDir(root), 'locks', key);
const validClaim = (c) => Boolean(c) && typeof c.session === 'string' && c.session !== '' && Number.isFinite(c.seen);
const keepsPlace = (prev, key, now, activeMs) => prev?.key === key && !prev.watch && now - prev.seen <= activeMs;

/** Sessions that are held back right now (renewed within `activeMs`). A watching session never counts. */
export function activeWaits(root, { now = Date.now(), activeMs = ACTIVE_MS } = {}) {
  return listEntries(root, 'waits').filter((w) => !w.watch && now - w.seen <= activeMs);
}

/** The waiter that goes before `who` for this file, if any. */
function waiterAhead(root, who, target, { now, activeMs }) {
  const mine = readEntry(entryPath(root, 'waits', who.session));
  const since = keepsPlace(mine, target.key, now, activeMs) ? mine.since : now;
  const turn = { priority: who.priority, since, session: who.session };
  const ahead = activeWaits(root, { now, activeMs }).filter((w) => w.key === target.key && w.session !== who.session && compareTurn(w, turn) < 0);
  return ahead.sort(compareTurn)[0] ?? null;
}

/**
 * Try to take a file for `who` ({ session, agent, task, priority }) without waiting. One of:
 *   { state: 'granted' }              yours now, or already yours
 *   { state: 'held', holder }         another session is editing it
 *   { state: 'queued', ahead }        free, but a waiter that goes before you is next in line
 */
export function tryClaim(root, who, target, { now = Date.now(), staleMs = STALE_MS, activeMs = ACTIVE_MS } = {}) {
  const file = entryPath(root, 'claims', target.key);
  return withLock(lockPath(root, target.key), () => {
    let claim = readEntry(file);
    if (claim && (!validClaim(claim) || now - claim.seen > staleMs)) {
      dropEntry(file);
      claim = null;
    }
    if (claim?.session === who.session) {
      if (now - claim.seen > REFRESH_MS) saveEntry(file, { ...claim, seen: now });
      return { state: 'granted' };
    }
    if (claim) return { state: 'held', holder: claim };
    const ahead = waiterAhead(root, who, target, { now, activeMs });
    if (ahead) return { state: 'queued', ahead };
    saveEntry(file, { file: target.rel, key: target.key, session: who.session, agent: who.agent, task: who.task, priority: who.priority, since: now, seen: now });
    return { state: 'granted' };
  });
}

/** Record (or renew) that a session is held back. It keeps its first time while it keeps asking for the same file. */
export function putWait(root, who, target, now, { activeMs = ACTIVE_MS } = {}) {
  const file = entryPath(root, 'waits', who.session);
  const prev = readEntry(file);
  const since = keepsPlace(prev, target.key, now, activeMs) ? prev.since : now;
  const entry = { session: who.session, agent: who.agent, task: who.task, priority: who.priority, file: target.rel, key: target.key, since, seen: now };
  saveEntry(file, entry);
  return entry;
}

export const clearWait = (root, session) => dropEntry(entryPath(root, 'waits', session));

/** Every claim as { file, key, session, agent, task, priority, since, seen, stale }. */
export function listClaims(root, { now = Date.now(), staleMs = STALE_MS } = {}) {
  return listEntries(root, 'claims').filter(validClaim).map(({ source, ...claim }) => ({ ...claim, stale: now - claim.seen > staleMs }));
}

function dropClaim(root, claim, session) {
  return withLock(lockPath(root, claim.key), () => {
    if (readEntry(claim.source)?.session !== session) return false;
    dropEntry(claim.source);
    return true;
  });
}

/** Give up the claims of `session` whose keys are in `keys`. Returns the file names. */
export function yieldClaims(root, session, keys) {
  return listEntries(root, 'claims').filter((c) => c.session === session && keys.has(c.key) && dropClaim(root, c, session)).map((c) => c.file);
}

/** The person overrides: drop the claim on one file whoever holds it. Returns that claim, or null when there was none. */
export function freeClaim(root, key) {
  const file = entryPath(root, 'claims', key);
  return withLock(lockPath(root, key), () => {
    const claim = readEntry(file);
    if (claim) dropEntry(file);
    return claim;
  });
}

/** The person starts over: drop every claim and every wait. Returns how many claims there were. */
export function releaseAll(root) {
  const claims = listEntries(root, 'claims');
  for (const c of claims) freeClaim(root, path.basename(c.source, '.json'));
  for (const w of listEntries(root, 'waits')) dropEntry(w.source);
  return claims.length;
}

/** Clear out what nobody renews: stale claims, old waits, and sessions untouched for a day. */
export function pruneStale(root, { now = Date.now(), staleMs = STALE_MS } = {}) {
  for (const c of listEntries(root, 'claims')) if (!validClaim(c) || now - c.seen > staleMs) dropEntry(c.source);
  for (const w of listEntries(root, 'waits')) if (!(now - w.seen <= WAIT_KEEP_MS)) dropEntry(w.source);
  for (const s of listEntries(root, 'sessions')) if (!(now - Date.parse(s.at) <= SESSION_KEEP_MS)) dropEntry(s.source);
}

/** A session's turn is over: drop its claims and its wait. Returns how many files it had claimed. */
export function releaseSession(root, session, { now = Date.now(), staleMs = STALE_MS } = {}) {
  const mine = listEntries(root, 'claims').filter((c) => c.session === session);
  const released = mine.filter((c) => dropClaim(root, c, session)).length;
  clearWait(root, session);
  pruneStale(root, { now, staleMs });
  return released;
}
