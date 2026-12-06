// How the edit guard behaves on this machine: off, watch (log conflicts, hold nothing) or enforce (hold edits).
// It is a user setting, not a repo one: a repo you opened must not be able to make your agent wait.
// `ACA_COORD` overrides the saved choice; without either the guard watches.

import path from 'node:path';
import { readText, writeAtomic } from '../core/fsx.js';
import { acaHome } from '../core/paths.js';

export const MODES = ['off', 'watch', 'enforce'];
export const DEFAULT_MODE = 'watch';

const modeFile = () => path.join(acaHome(), 'coord-mode');
const clean = (text) => String(text ?? '').trim().toLowerCase();

function savedMode() {
  try {
    return clean(readText(modeFile()));
  } catch {
    return '';
  }
}

/** The mode in force, and where it came from: 'env', 'file' or 'default'. */
export function modeInfo(env = process.env) {
  if (MODES.includes(clean(env.ACA_COORD))) return { mode: clean(env.ACA_COORD), source: 'env' };
  const saved = savedMode();
  return MODES.includes(saved) ? { mode: saved, source: 'file' } : { mode: DEFAULT_MODE, source: 'default' };
}

export const coordMode = (env = process.env) => modeInfo(env).mode;

/** Remember a mode for every project on this machine. */
export function saveMode(mode) {
  writeAtomic(modeFile(), `${mode}\n`);
}
