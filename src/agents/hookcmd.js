// The command line an agent runs for each hook: `node <runtime>/bin/aca.mjs hook <agent> <event>`.
// Blocking is signalled with JSON on stdout and exit code 0, so no shell can rewrite it.

import path from 'node:path';
import { which } from '../core/proc.js';
import { runtimeDir } from '../core/paths.js';

export const START_SEC = 20;
export const STOP_SEC = 900;
export const EDIT_SEC = 30; // longer than the longest hold (20 s) plus process start-up, so a hold is never cut short

const sameFile = (a, b, platform) => {
  const [x, y] = [path.resolve(a), path.resolve(b)];
  return platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** `node` when the one on PATH is the running one; otherwise the full path. */
export function pickNode({ platform = process.platform, exec = process.execPath, onPath = which('node') } = {}) {
  if (onPath && sameFile(onPath, exec, platform)) return 'node';
  return platform === 'win32' && /\s/.test(exec) ? 'node' : exec;
}

const quote = (text) => `'${text.replace(/'/g, `'\\''`)}'`;

/** What every hook entry is built from: the platform, the node to run and the script. */
export function hookSpec(overrides = {}) {
  const platform = overrides.platform ?? process.platform;
  return {
    platform,
    node: overrides.node ?? pickNode({ platform }),
    script: overrides.script ?? path.join(runtimeDir(), 'bin', 'aca.mjs'),
  };
}

/** One shell line that works in cmd, PowerShell and POSIX shells. */
export function hookLine({ platform, node, script }, agent, event) {
  const tail = `hook ${agent} ${event}`;
  if (platform === 'win32') return `${node} "${script}" ${tail}`;
  return `${node === 'node' ? node : quote(node)} ${quote(script)} ${tail}`;
}
