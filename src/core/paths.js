import os from 'node:os';
import path from 'node:path';

/** Folder that holds bin/, src/, skills/, templates/ (works from a checkout or the runtime copy). */
export const PKG_ROOT = path.resolve(import.meta.dirname, '..', '..');

export const homeDir = () => os.homedir();

/** Global aca folder. `ACA_HOME` overrides it (used by tests). */
export const acaHome = () => process.env.ACA_HOME || path.join(os.homedir(), '.aca');

export const runtimeDir = () => path.join(acaHome(), 'runtime');

export const toPosix = (p) => p.split(path.sep).join('/');

/** Shorten a path under the home folder for display. */
export function tildify(p) {
  const home = os.homedir();
  return p === home || p.startsWith(home + path.sep) ? `~${p.slice(home.length)}` : p;
}
