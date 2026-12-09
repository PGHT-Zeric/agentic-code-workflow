// The short brief injected when a session starts. Facts the agent cannot cheaply see for itself:
// how to verify, what was in flight, how the last gate went. No advice it can read in AGENTS.md.

import { clipTokens } from '../core/tokens.js';
import { branchName } from '../core/git.js';
import { readActive } from '../memory/store.js';
import { readJournal } from '../memory/journal.js';
import { taskLine } from '../tasks/store.js';
import { readState, fingerprint } from '../gate/state.js';

const BRIEF_TOKENS = 300;
const VERIFY_KEYS = ['test', 'lint', 'typecheck', 'build'];
const MINUTE = 60_000;

const short = (text, n = 120) => (text.length > n ? `${text.slice(0, n - 3)}...` : text);

/** "5m ago", "3h ago", "2d ago". */
export function agoText(iso, now = Date.now()) {
  const minutes = Math.round((now - Date.parse(iso)) / MINUTE);
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.round(hours / 24)}d ago`;
}

function gateLine(root, now) {
  const evidence = readState(root, 'evidence');
  if (!evidence) return 'Last gate: none yet. Run `aca gate` before calling work done.';
  const failed = evidence.results.filter((r) => r.status === 'fail').map((r) => r.id);
  const verdict = evidence.ok ? 'PASS' : `FAIL (${failed.join(', ')})`;
  const match = evidence.fingerprint === fingerprint(root) ? 'matches the working tree' : 'older than the working tree';
  return `Last gate: ${verdict} ${agoText(evidence.at, now)}, ${match}.`;
}

function filesLine(root) {
  const last = readJournal(root, 30).reverse().find((e) => Array.isArray(e.files) && e.files.length);
  if (!last) return '';
  const extra = last.files.length > 6 ? ` (+${last.files.length - 6})` : '';
  return `Last session touched: ${last.files.slice(0, 6).join(', ')}${extra}`;
}

/** After a compaction: what this chat had changed, since the summary may have dropped it. */
function checkpointLine(cp, now) {
  const when = `${cp.trigger ? `${cp.trigger}, ` : ''}${agoText(cp.at, now)}`;
  if (!cp.files?.length) return `Chat compacted (${when}); no uncommitted changes then. Run \`aca ctx "<task>"\` to reload context.`;
  const extra = cp.files.length > 8 ? ` (+${cp.files.length - 8})` : '';
  return `Chat compacted (${when}). Uncommitted changes then: ${cp.files.slice(0, 8).join(', ')}${extra}. Re-read them before editing.`;
}

/**
 * The brief for a trusted project. `standards` is appended for agents with no global rules file. `session` is this
 * chat's id. `checkpoint` is what the compact hook saved, shown first after a compaction.
 */
export function buildBrief(root, cfg, { now = Date.now(), standards = '', session = '', checkpoint = null } = {}) {
  const active = readActive(root);
  const branch = branchName(root);
  const verify = Object.entries(cfg.commands).filter(([k, v]) => v && VERIFY_KEYS.includes(k)).map(([, v]) => `\`${v}\``);

  const lines = [`aca · ${cfg.project.name} (${cfg.project.kind})${branch ? ` · ${branch}` : ''}`];
  lines.push(verify.length ? `Verify: ${verify.join(' · ')}` : 'Verify: no commands configured (.aca/config.json)');
  if (checkpoint) lines.push(checkpointLine(checkpoint, now));
  if (active?.task) lines.push(`Active: ${short(active.task)}${active.next ? ` | Next: ${short(active.next)}` : ''}`);
  if (active?.blockers) lines.push(`Blocked: ${short(active.blockers)}`);
  const tasks = taskLine(root, session);
  if (tasks) lines.push(tasks);
  lines.push(gateLine(root, now));
  const touched = filesLine(root);
  if (touched) lines.push(touched);

  const brief = clipTokens(lines.join('\n'), BRIEF_TOKENS);
  return standards ? `${brief}\n\n${standards}` : brief;
}

/** The only text an untrusted or changed project gets: no repo-authored content, just the next step. */
export function trustNotice(state) {
  return state === 'changed'
    ? 'aca: the gate commands in .aca/config.json changed since you approved them, so hooks are paused here. Review them, then run `aca trust`.'
    : 'aca: hooks are inactive in this repo until you review .aca/config.json and run `aca trust`.';
}
