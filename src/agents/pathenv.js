// Puts ~/.aca/bin on the user's PATH so `aca` works in new terminals.
// POSIX: a managed block in the shell's startup file. Windows: the user-level PATH in the registry.
// `ACA_NO_PATH=1` turns this off (tests and locked-down machines).

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { blockOp, removeBlockOp } from '../core/plan.js';
import { homeDir } from '../core/paths.js';

const BLOCK = 'path';
const SAME_DIR = (a, b) => a.replace(/[\\/]+$/, '').toLowerCase() === b.replace(/[\\/]+$/, '').toLowerCase();

const inHome = (dir, home) => (dir.startsWith(home + path.sep) ? `$HOME${dir.slice(home.length).split(path.sep).join('/')}` : dir);

/** Shell startup files to edit and the text each one gets. */
export function shellTargets(dir, { shell = process.env.SHELL ?? '', home = homeDir(), platform = process.platform, config = process.env.XDG_CONFIG_HOME } = {}) {
  const shown = inHome(dir, home);
  const sh = `export PATH="$PATH:${shown}"`;
  const name = path.basename(shell);
  if (name === 'zsh') return [{ file: path.join(home, '.zshrc'), body: sh }];
  if (name === 'bash') {
    const files = platform === 'darwin' ? ['.bash_profile', '.bashrc'] : ['.bashrc'];
    return files.map((f) => ({ file: path.join(home, f), body: sh }));
  }
  if (name === 'fish') {
    const body = `contains -- "${shown}" $PATH; or set -gx PATH $PATH "${shown}"`;
    return [{ file: path.join(config || path.join(home, '.config'), 'fish', 'conf.d', 'aca.fish'), body }];
  }
  return [{ file: path.join(home, '.profile'), body: sh }];
}

// ---- Windows user PATH (HKCU\Environment) ----

const PS_FLAGS = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command'];

const READ_SCRIPT = [
  '$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey($env:ACA_ENV_KEY)',
  "if ($null -eq $k) { Write-Output 'NOKEY'; exit 0 }",
  "$v = $k.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "if ($null -eq $v) { Write-Output 'NOVALUE'; exit 0 }",
  "Write-Output $k.GetValueKind('Path').ToString()",
  'Write-Output $v',
].join('\n');

const WRITE_SCRIPT = [
  '$k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($env:ACA_ENV_KEY)',
  "$k.SetValue('Path', $env:ACA_NEW_PATH, [Microsoft.Win32.RegistryValueKind]$env:ACA_PATH_KIND)",
  "if ($env:ACA_ENV_KEY -eq 'Environment') { [Environment]::SetEnvironmentVariable('ACA_BROADCAST', '1', 'User'); [Environment]::SetEnvironmentVariable('ACA_BROADCAST', $null, 'User') }",
].join('\n');

function powershell(script, env) {
  const r = spawnSync('powershell.exe', [...PS_FLAGS, script], { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: { ...process.env, ...env } });
  if (r.error || r.status !== 0) {
    const why = r.error?.message || (r.stderr || '').trim().split(/\r?\n/).slice(-2).join(' ');
    throw new Error(`PowerShell failed while editing the user PATH: ${why}`);
  }
  return r.stdout.replace(/\r/g, '');
}

/** The user PATH as stored (unexpanded): `{ exists, value, kind }`. */
export function readUserPath({ key = 'Environment' } = {}) {
  const lines = powershell(READ_SCRIPT, { ACA_ENV_KEY: key }).split('\n');
  const head = lines[0].trim();
  if (head === 'NOKEY') return { exists: false, value: '', kind: 'ExpandString' };
  if (head === 'NOVALUE') return { exists: true, value: '', kind: 'ExpandString' };
  return { exists: true, kind: head, value: lines.slice(1).join('\n').trim() };
}

export function writeUserPath(value, kind, { key = 'Environment' } = {}) {
  powershell(WRITE_SCRIPT, { ACA_ENV_KEY: key, ACA_NEW_PATH: value, ACA_PATH_KIND: kind });
}

/** The PATH text after adding (or removing) `dir`; null when nothing changes. */
export function nextPath(raw, dir, remove = false) {
  const parts = raw.split(';').filter(Boolean);
  const has = parts.some((p) => SAME_DIR(p, dir));
  if (remove) return has ? parts.filter((p) => !SAME_DIR(p, dir)).join(';') : null;
  return has ? null : [...parts, dir].join(';');
}

function windowsOp(dir, { remove = false, key = 'Environment' } = {}) {
  const look = () => {
    const cur = readUserPath({ key });
    return { cur, next: nextPath(cur.value, dir, remove) };
  };
  return {
    kind: 'path',
    target: 'user PATH',
    preview() {
      const { cur, next } = look();
      if (next === null) return { action: 'same', note: remove ? 'not on PATH' : 'already on PATH' };
      return { action: remove ? 'remove' : cur.exists ? 'update' : 'create', note: dir };
    },
    apply({ backup }) {
      const { cur, next } = look();
      if (next === null) return { action: 'same', note: remove ? 'not on PATH' : 'already on PATH' };
      if (backup) {
        fs.mkdirSync(backup.dir, { recursive: true });
        fs.writeFileSync(path.join(backup.dir, 'user-path.txt'), `${cur.value}\n`);
      }
      writeUserPath(next, cur.kind, { key });
      return { action: remove ? 'remove' : 'update', note: 'open a new terminal to use it' };
    },
  };
}

/** Operations that put `dir` on the PATH (none when disabled). */
export function pathOps(dir, { platform = process.platform, env = process.env, ...rest } = {}) {
  if (env.ACA_NO_PATH) return [];
  if (platform === 'win32') return [windowsOp(dir, rest)];
  return shellTargets(dir, { platform, ...rest }).map(({ file, body }) => blockOp(file, BLOCK, body, 'hash'));
}

/** Operations that take `dir` off the PATH again. */
export function removePathOps(dir, { platform = process.platform, env = process.env, ...rest } = {}) {
  if (env.ACA_NO_PATH) return [];
  if (platform === 'win32') return [windowsOp(dir, { ...rest, remove: true })];
  return shellTargets(dir, { platform, ...rest }).map(({ file }) => removeBlockOp(file, BLOCK, 'hash'));
}
