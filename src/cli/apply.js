// The flow every setup command shares: preview the plan, ask, back up, apply, report.

import path from 'node:path';
import { say, paint } from '../core/out.js';
import { confirm } from '../core/ask.js';
import { createBackup } from '../core/backup.js';
import { acaHome, tildify } from '../core/paths.js';
import { runPlan, formatResult, hasErrors } from '../core/plan.js';

export const backupRoot = () => path.join(acaHome(), 'backups');

const quiet = (r) => r.action === 'same' || r.action === 'skip';

function show(title, results) {
  say(`\n${title}`);
  results.forEach((r) => say(`  ${formatResult(r)}`));
}

/**
 * Preview `ops`, then (unless plan-only) confirm and apply them with a backup.
 * `--json` without `--yes` is plan-only, so machines never get an unanswered prompt.
 * Returns `{ code, applied, results, backup }`; `code` is the process exit code.
 */
export async function applyOps(ops, { dryRun = false, yes = false, json = false, question = 'Apply these changes?' } = {}) {
  const preview = await runPlan(ops, { dryRun: true });
  const planOnly = dryRun || (json && !yes);
  const idle = preview.every(quiet);
  const stopped = (applied = false) => ({ code: hasErrors(preview) ? 1 : 0, applied, results: preview });

  if (json && (planOnly || idle)) {
    say(JSON.stringify({ dryRun: planOnly, applied: false, results: preview }, null, 2));
    return stopped();
  }
  if (planOnly) {
    show('Plan (nothing written)', preview);
    return stopped();
  }
  if (idle) {
    show('Plan', preview);
    say('\nNothing to change.');
    return stopped();
  }
  if (!yes) show('Plan', preview);

  if (!(await confirm(question, { yes }))) {
    const asked = Boolean(process.stdin.isTTY);
    say(asked ? '\nCancelled. Nothing written.' : '\nNothing written: no terminal to ask. Re-run with --yes to apply.');
    return { code: asked ? 0 : 1, applied: false, results: preview };
  }

  const backup = createBackup(backupRoot());
  const results = await runPlan(ops, { backup });
  const kept = backup.count() ? backup.runId : null;
  if (json) {
    say(JSON.stringify({ dryRun: false, applied: true, backup: kept, results }, null, 2));
  } else {
    show('Applied', results);
    if (kept) say(`\n${paint.dim(`Backup: ${tildify(backup.dir)}  (undo: aca undo ${kept})`)}`);
  }
  return { code: hasErrors(results) ? 1 : 0, applied: true, results, backup };
}
