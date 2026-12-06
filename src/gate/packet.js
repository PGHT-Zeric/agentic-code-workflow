// Plain-text views of gate evidence: a human report and the compact failure packet
// that goes back to the agent. Packets list only what must change, to save tokens.

import { clipTokens } from '../core/tokens.js';

const LABEL = { pass: 'pass', fail: 'FAIL', warn: 'warn', skip: 'skip' };
const secs = (ms) => (ms == null ? '' : ` ${(ms / 1000).toFixed(1)}s`);

function resultLines(r, withTail) {
  const head = `${LABEL[r.status].padEnd(4)} ${r.id.padEnd(9)}${r.cmd ? ` ${r.cmd}` : ''}${r.detail ? `  ${r.detail}` : ''}${secs(r.ms)}`;
  const tail = withTail && r.tail ? r.tail.split('\n').map((l) => `       ${l}`) : [];
  const found = (r.findings ?? []).slice(0, 8).map((f) => `       ${f.file}:${f.line} ${f.msg}`);
  return [head.trimEnd(), ...tail, ...found];
}

/** Full report for `aca gate`. */
export function formatReport(evidence, name) {
  const c = evidence.counts;
  const lines = [`gate · ${name} · ${evidence.fingerprint.slice(0, 8)} · ${(evidence.ms / 1000).toFixed(1)}s`];
  evidence.results.forEach((r) => lines.push(...resultLines(r, true)));
  lines.push(`${evidence.ok ? 'PASS' : 'FAIL'} (${c.pass} pass, ${c.fail} fail, ${c.warn} warn, ${c.skip} skip)`);
  return lines.join('\n');
}

/** What the agent sees when a stop is blocked. Only failures, tails clipped. */
export function formatPacket(evidence, attempt, max) {
  const failed = evidence.results.filter((r) => r.status === 'fail');
  const lines = [`aca gate failed (attempt ${attempt}/${max}). Fix the cause, never weaken or delete a test, then finish again.`];
  failed.forEach((r) => lines.push(...resultLines(r, true)));
  return clipTokens(lines.join('\n'), 1200);
}
