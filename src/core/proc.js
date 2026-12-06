import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const WIN = process.platform === 'win32';
const KEEP_BYTES = 1_000_000;
const live = new Set();

process.on('exit', () => live.forEach(killTree));

function isExec(file) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    if (!WIN) fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** Find an executable on PATH (honours PATHEXT on Windows). */
export function which(name, env = process.env) {
  if (path.isAbsolute(name)) return isExec(name) ? name : null;
  const hasExt = WIN && path.extname(name) !== '';
  const exts = WIN && !hasExt ? (env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      if (isExec(file)) return file;
    }
  }
  return null;
}

function quoteCmd(arg) {
  if (/["%\r\n]/.test(arg)) throw new Error(`Unsafe argument for a Windows command shim: ${arg}`);
  return arg === '' || /[\s&|<>()^,;=!]/.test(arg) ? `"${arg}"` : arg;
}

/** Windows cannot spawn .cmd/.bat directly; route them through cmd.exe safely. */
function specFor(command, args) {
  const file = which(command) || command;
  if (WIN && /\.(cmd|bat)$/i.test(file)) {
    const line = [file, ...args].map(quoteCmd).join(' ');
    return { file: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `"${line}"`], verbatim: true };
  }
  return { file, args, verbatim: false };
}

/** Kill a process and its children. */
export function killTree(child) {
  if (!child.pid) return;
  if (WIN) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    child.kill('SIGKILL');
  }
}

function collect(child, { timeoutMs = 0, input = null, keep = KEEP_BYTES }) {
  return new Promise((resolve) => {
    const started = Date.now();
    let out = '';
    let err = '';
    let timedOut = false;
    let done = false;
    let timer = null;

    const finish = (code, error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      live.delete(child);
      resolve({ code: code ?? (timedOut ? 124 : 1), out, err, ms: Date.now() - started, timedOut, error });
    };

    live.add(child);
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d) => (out = (out + d).slice(-keep)));
    child.stderr?.on('data', (d) => (err = (err + d).slice(-keep)));
    child.stdin?.on('error', () => undefined);
    child.on('error', (e) => finish(127, e));
    child.on('close', (code) => finish(code));
    if (input !== null) child.stdin?.end(input);
    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killTree(child);
      }, timeoutMs);
    }
  });
}

function stdioFor(input) {
  return [input === null || input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'];
}

/**
 * Run a program with arguments (no shell). Resolves with
 * `{ code, out, err, ms, timedOut, error }`; never rejects.
 */
export function run(command, args = [], opts = {}) {
  const spec = specFor(command, args);
  const child = spawn(spec.file, spec.args, {
    cwd: opts.cwd,
    env: opts.env,
    windowsHide: true,
    windowsVerbatimArguments: spec.verbatim,
    detached: !WIN,
    stdio: stdioFor(opts.input),
  });
  return collect(child, opts);
}

/** Run a command line through the platform shell (for user-configured commands). */
export function runShell(line, opts = {}) {
  const child = spawn(line, {
    shell: true,
    cwd: opts.cwd,
    env: opts.env,
    windowsHide: true,
    detached: !WIN,
    stdio: stdioFor(opts.input),
  });
  return collect(child, opts);
}

const ANSI = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

export function stripAnsi(text) {
  return text.replace(ANSI, '');
}

/** Last `n` non-empty lines of text, ANSI removed. */
export function tailLines(text, n = 20) {
  return stripAnsi(text).split(/\r?\n/).filter((l) => l.trim()).slice(-n).join('\n');
}

/** Output tail for a failed command: the first failing subtest when present, otherwise `tailLines`. */
export function failureTail(text, { keep = 30, maxChars = 3000 } = {}) {
  const lines = stripAnsi(text).split(/\r?\n/);
  const failAt = lines.findIndex((l) => /^not ok\b/.test(l.trim()));
  const body = failAt >= 0
    ? lines.slice(failAt, failAt + keep).filter((l) => l.trim()).join('\n')
    : tailLines(text, keep);
  return body.length <= maxChars ? body : body.slice(body.length - maxChars);
}
