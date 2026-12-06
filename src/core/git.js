import { spawnSync } from 'node:child_process';

const MAX_BUFFER = 64 * 1024 * 1024;

/** Run git synchronously. Returns stdout, or null when git fails or is missing. */
export function gitOut(cwd, args) {
  const r = spawnSync('git', ['-c', 'core.quotepath=off', ...args], {
    cwd,
    encoding: 'utf8',
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
  });
  return r.error || r.status !== 0 ? null : r.stdout;
}

export function inGit(cwd) {
  return gitOut(cwd, ['rev-parse', '--is-inside-work-tree'])?.trim() === 'true';
}

export function gitRoot(cwd) {
  return gitOut(cwd, ['rev-parse', '--show-toplevel'])?.trim() || null;
}

function lines(text) {
  return (text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
}

/**
 * Files that differ from the last commit plus untracked files, relative to `cwd`.
 * Works before the first commit and outside git (returns null).
 */
export function changedFiles(cwd) {
  if (!inGit(cwd)) return null;
  const hasHead = gitOut(cwd, ['rev-parse', '--verify', 'HEAD']) !== null;
  const tracked = hasHead
    ? gitOut(cwd, ['diff', '--name-only', '--relative', 'HEAD'])
    : gitOut(cwd, ['ls-files']);
  const fresh = gitOut(cwd, ['ls-files', '--others', '--exclude-standard']);
  return [...new Set([...lines(tracked), ...lines(fresh)])].sort();
}

export function headSha(cwd) {
  return gitOut(cwd, ['rev-parse', '--short', 'HEAD'])?.trim() || null;
}

export function branchName(cwd) {
  return gitOut(cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])?.trim() || null;
}
