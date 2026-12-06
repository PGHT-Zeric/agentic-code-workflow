// Shared helpers for tests: temp folders, a sandboxed HOME, and a CLI runner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const BIN = path.join(ROOT, 'bin', 'aca.mjs');

const made = [];

/** A fresh temp folder, removed when this test process exits (each test file runs in its own process). */
export function tempDir(prefix = 'aca-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}

process.on('exit', () => {
  for (const dir of made) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    } catch (e) {
      process.stderr.write(`test cleanup: could not remove ${dir} (${e.code ?? e.message})\n`);
    }
  }
});

export function write(file, text = '') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

export function read(file) {
  return fs.readFileSync(file, 'utf8');
}

/** Environment whose home folder is a throwaway directory. */
export function sandboxEnv(home) {
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    ACA_HOME: path.join(home, '.aca'),
    ACA_NO_PATH: '1', // never edit the real PATH from a test
    XDG_CONFIG_HOME: path.join(home, '.config'),
    CODEX_HOME: path.join(home, '.codex'),
    COPILOT_HOME: path.join(home, '.copilot'),
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
  };
}

/** Point this test process at a sandbox home. Returns the home path. */
export function useSandbox() {
  const home = tempDir('aca-home-');
  Object.assign(process.env, sandboxEnv(home));
  return home;
}

/** Run the aca CLI in a child process. */
export function cli(args, { cwd, env, input } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    env: env ?? process.env,
    input,
    encoding: 'utf8',
    windowsHide: true,
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

/** Like cli(), but a promise, so several aca processes can run at the same time. `ms` is how long this one took. */
export function cliAsync(args, { cwd, env, input = '' } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(process.execPath, [BIN, ...args], { cwd, env: env ?? process.env, windowsHide: true });
    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8').on('data', (d) => (out += d));
    child.stderr.setEncoding('utf8').on('data', (d) => (err += d));
    child.stdin.on('error', () => {}); // the child may be gone before it reads its input
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, out, err, ms: Date.now() - started }));
    child.stdin.end(input);
  });
}

/** Run git quietly in a folder. */
export function git(cwd, ...args) {
  const r = spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...args], { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

/** A small git repo with one commit. */
export function makeRepo(files = { 'README.md': '# demo\n' }) {
  const dir = tempDir('aca-repo-');
  git(dir, 'init', '-q');
  for (const [rel, text] of Object.entries(files)) write(path.join(dir, rel), text);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
