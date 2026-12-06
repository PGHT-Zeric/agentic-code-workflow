// Run the gate: configured commands plus built-in checks, then record evidence.
// A check that cannot run reports "skip" with the reason. It never reports "pass".

import { runShell, failureTail } from '../core/proc.js';
import { inGit } from '../core/git.js';
import { addedLines, compareRef } from './diff.js';
import { scanSecrets, checkHygiene, checkNaming, checkSize, checkDocs } from './checks.js';
import { fingerprint, writeState } from './state.js';
import { gateCommands, commandsHash } from '../project/config.js';

const TAIL_CHARS = 3000;
const CORE = ['lint', 'typecheck', 'test'];
const CHECKS = ['secrets', 'hygiene', 'naming', 'size', 'docs'];

const result = (id, status, detail = '', extra = {}) => ({ id, kind: 'check', status, detail, ...extra });

async function runCommand(root, id, cmd, timeoutSec) {
  const r = await runShell(cmd, {
    cwd: root,
    timeoutMs: timeoutSec * 1000,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  const ok = r.code === 0 && !r.timedOut;
  const detail = r.timedOut ? `timed out after ${timeoutSec}s` : ok ? '' : `exit ${r.code}`;
  const tail = ok ? '' : failureTail(`${r.out}\n${r.err}`, { keep: 30, maxChars: TAIL_CHARS });
  return { id, kind: 'command', cmd, status: ok ? 'pass' : 'fail', detail, ms: r.ms, tail };
}

function fromFindings(id, findings, severity) {
  if (severity === 'off') return result(id, 'skip', 'disabled in config');
  if (!findings.length) return result(id, 'pass');
  return result(id, severity === 'warn' ? 'warn' : 'fail', `${findings.length} finding(s)`, { findings: findings.slice(0, 20) });
}

function builtin(root, cfg, added) {
  const g = cfg.gate;
  const sev = (v) => (v === true ? 'error' : v === false ? 'off' : v);
  return {
    secrets: () => fromFindings('secrets', scanSecrets(added), g.secrets ? 'error' : 'off'),
    hygiene: () => fromFindings('hygiene', checkHygiene(root, added), sev(g.hygiene)),
    naming: () => fromFindings('naming', checkNaming(added), sev(g.naming)),
    size: () => fromFindings('size', checkSize(root, added, g.limits.fileLines), 'warn'),
    docs: () => fromFindings('docs', checkDocs(added), 'warn'),
  };
}

/**
 * Run the gate. Options: only (ids to run), strict (an unconfigured test command fails),
 * base (check the lines changed since this ref instead of since the last commit).
 * Returns the evidence record and, unless `write` is false, saves it to .aca/state/evidence.json.
 */
export async function runGate(root, cfg, { only = null, strict = false, write = true, base = null } = {}) {
  const started = Date.now();
  const want = (id) => !only || only.includes(id);
  const results = [];
  if (base && inGit(root)) compareRef(root, base); // fail before the slow commands, not after

  for (const id of CORE) {
    if (!cfg.commands[id] && want(id)) results.push(result(id, strict && id === 'test' ? 'fail' : 'skip', 'not configured'));
  }
  for (const [id, cmd] of gateCommands(cfg)) {
    if (want(id)) results.push(await runCommand(root, id, cmd, cfg.gate.timeoutSec));
  }

  const added = addedLines(root, { base });
  const checks = added ? builtin(root, cfg, added) : null;
  for (const id of CHECKS.filter(want)) {
    results.push(checks ? checks[id]() : result(id, 'skip', 'needs a git repository'));
  }

  const count = (s) => results.filter((r) => r.status === s).length;
  const evidence = {
    at: new Date().toISOString(),
    fingerprint: fingerprint(root),
    cfgHash: commandsHash(cfg),
    ok: count('fail') === 0,
    ms: Date.now() - started,
    counts: { pass: count('pass'), fail: count('fail'), warn: count('warn'), skip: count('skip') },
    results,
  };
  if (write) writeState(root, 'evidence', evidence);
  return evidence;
}

export const GATE_IDS = [...CORE, 'build', ...CHECKS];
