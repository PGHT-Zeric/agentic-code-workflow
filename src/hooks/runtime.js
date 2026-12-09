// The hooks. `start` hands the agent a short brief. `stop` runs the gate when files changed during
// the turn and sends the agent back to work (up to gate.maxRetries times) while it fails; when the turn
// really ends it also frees the files the session claimed. `edit` (edit.js) keeps two agents off one file.
// `compact` runs before the agent summarizes a long chat: it saves a checkpoint that the start brief after
// the compaction shows, and the start that follows keeps the gate baseline, so earlier edits are still gated.
// Whenever something is unclear the agent is let through: a broken hook must never trap a session.

import { loadConfig, commandsHash } from '../project/config.js';
import { trustState } from '../gate/trust.js';
import { runGate } from '../gate/run.js';
import { formatPacket } from '../gate/packet.js';
import { fingerprint, readState, writeState } from '../gate/state.js';
import { appendJournal } from '../memory/journal.js';
import { changedFiles } from '../core/git.js';
import { standardsText } from '../agents/standards.js';
import { AGENTS } from '../agents/defs.js';
import { hookRoot } from './payload.js';
import { startOutput, blockOutput, allowOutput, allowEdit, isBlock } from './shapes.js';
import { buildBrief, trustNotice } from './brief.js';
import { readSession, writeSession, usedAttempts } from './session.js';
import { editHook } from './edit.js';
import { payloadSession } from '../coord/session.js';
import { releaseSession } from '../coord/claims.js';

const FILE_LIMIT = 20;
const CHECKPOINT_MS = 6 * 60 * 60_000; // a checkpoint older than this belongs to an earlier piece of work
const nowIso = () => new Date().toISOString();

/** Agents without a global rules file (Cursor) get the standards in the session brief instead. */
const needsStandards = (agent) => AGENTS.find((a) => a.id === agent)?.instructions() === null;

/** The checkpoint the compact hook saved for this chat, or null when it is another chat's or too old. */
function ownCheckpoint(root, session, now = Date.now()) {
  const cp = readState(root, 'checkpoint');
  if (!cp || (cp.session || '') !== (session || '')) return null;
  return now - Date.parse(cp.at) <= CHECKPOINT_MS ? cp : null;
}

function startHook({ agent, root, cfg, trust, payload }) {
  if (trust !== 'trusted') return startOutput(agent, trustNotice(trust));
  const session = payloadSession(payload);
  const compacted = payload.source === 'compact';
  // After a compaction the same chat goes on: keep the baseline, so edits made before it are still gated.
  if (!compacted || readSession(root).lastStop === undefined) {
    writeSession(root, { agent, startedAt: nowIso(), lastStop: fingerprint(root), attempts: 0 });
  }
  appendJournal(root, { kind: 'start', agent, ...(payload.source ? { source: payload.source } : {}) });
  const standards = needsStandards(agent) ? standardsText() : '';
  const checkpoint = compacted ? ownCheckpoint(root, session) : null;
  return startOutput(agent, buildBrief(root, cfg, { standards, session, checkpoint }));
}

/** Before a compaction: note what this chat has changed, for the brief that follows it. Never blocks it. */
function compactHook({ agent, root, trust, payload }) {
  if (trust !== 'trusted') return {};
  const trigger = typeof payload.trigger === 'string' ? payload.trigger : '';
  const files = (changedFiles(root) ?? []).filter((f) => !f.startsWith('.aca/state/')).slice(0, FILE_LIMIT);
  writeState(root, 'checkpoint', { at: nowIso(), agent, trigger, session: payloadSession(payload), files });
  appendJournal(root, { kind: 'compact', agent, trigger, files });
  return {};
}

/** Evidence for exactly this tree and these commands, running the gate only when none exists. */
async function freshEvidence(root, cfg, current) {
  const saved = readState(root, 'evidence');
  if (saved && saved.fingerprint === current && saved.cfgHash === commandsHash(cfg)) return saved;
  return runGate(root, cfg);
}

function journalStop(root, agent, evidence, extra = {}) {
  const failed = evidence.results.filter((r) => r.status === 'fail').map((r) => r.id);
  appendJournal(root, { kind: 'stop', agent, ok: evidence.ok, failed, files: (changedFiles(root) ?? []).slice(0, FILE_LIMIT), ...extra });
}

async function gateStop({ agent, root, cfg, trust, payload }) {
  if (trust !== 'trusted') return {};
  if (payload.status && payload.status !== 'completed') return {}; // Cursor: an aborted or failed run is not "done"

  const session = readSession(root);
  const current = fingerprint(root);
  if (session.lastStop === undefined) {
    // No session start was seen, so there is no way to tell what this turn changed. Set a baseline.
    writeSession(root, { ...session, lastStop: current, attempts: 0 });
    return {};
  }
  if (session.lastStop === current) return allowOutput(agent); // nothing changed this turn

  const evidence = await freshEvidence(root, cfg, current);
  if (evidence.ok) {
    writeSession(root, { ...session, lastStop: evidence.fingerprint, attempts: 0 });
    journalStop(root, agent, evidence);
    return allowOutput(agent);
  }

  const max = cfg.gate.maxRetries;
  const attempt = usedAttempts(session) + 1;
  if (attempt <= max && writeSession(root, { ...session, attempts: attempt, attemptAt: nowIso() })) {
    journalStop(root, agent, evidence, { blocked: true, attempt });
    return blockOutput(agent, formatPacket(evidence, attempt, max));
  }

  // Out of retries (or unable to count them): stop nagging and leave a trace for the next session.
  writeSession(root, { ...session, lastStop: evidence.fingerprint, attempts: 0 });
  journalStop(root, agent, evidence, { gaveUp: true });
  const failed = evidence.results.filter((r) => r.status === 'fail').map((r) => r.id).join(', ');
  return allowOutput(agent, `aca: the gate still fails (${failed}) after ${max} attempt(s). Run \`aca gate\` for details.`);
}

/**
 * The turn is over unless the gate just sent the agent back to work, so its files are free for other agents.
 * A release that fails is harmless: claims also expire by themselves.
 */
async function stopHook(ctx) {
  const out = await gateStop(ctx);
  const session = payloadSession(ctx.payload);
  if (session && !isBlock(out)) {
    try {
      releaseSession(ctx.root, session);
    } catch {
      // the claims go stale on their own
    }
  }
  return out;
}

/**
 * Run one hook. Returns the JSON object to print for the agent. `trace` receives debug facts (never file text).
 * The `edit` answer is always well formed: Cursor blocks the edit when a permission hook answers badly.
 */
export async function runHook({ agent, event, payload = {}, env = process.env, cwd = process.cwd(), trace = {} }) {
  const root = hookRoot(payload, env, cwd);
  const cfg = root ? loadConfig(root) : null;
  if (!cfg) return event === 'edit' ? allowEdit(agent) : {};
  const ctx = { agent, root, cfg, trust: trustState(root, cfg), payload, env, trace };
  if (event === 'start') return startHook(ctx);
  if (event === 'stop') return stopHook(ctx);
  if (event === 'edit') return editHook(ctx);
  if (event === 'compact') return compactHook(ctx);
  return {};
}
