import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { useSandbox, write, read } from './support.js';
import { shellTargets, nextPath, pathOps, removePathOps, readUserPath, writeUserPath } from '../src/agents/pathenv.js';
import { runPlan } from '../src/core/plan.js';
import { createBackup } from '../src/core/backup.js';

const HOME = path.join(path.sep, 'home', 'ana');
const BIN = path.join(HOME, '.aca', 'bin');

test('shellTargets picks the startup file for the login shell', () => {
  const sh = 'export PATH="$PATH:$HOME/.aca/bin"';
  assert.deepEqual(shellTargets(BIN, { shell: '/bin/zsh', home: HOME, platform: 'linux' }), [{ file: path.join(HOME, '.zshrc'), body: sh }]);
  assert.deepEqual(shellTargets(BIN, { shell: '/usr/bin/bash', home: HOME, platform: 'linux' }), [{ file: path.join(HOME, '.bashrc'), body: sh }]);
  assert.deepEqual(shellTargets(BIN, { shell: '/bin/bash', home: HOME, platform: 'darwin' }).map((t) => path.basename(t.file)), ['.bash_profile', '.bashrc']);
  assert.deepEqual(shellTargets(BIN, { shell: '', home: HOME, platform: 'linux' }), [{ file: path.join(HOME, '.profile'), body: sh }]);
});

test('shellTargets writes fish syntax into conf.d', () => {
  const [target] = shellTargets(BIN, { shell: '/usr/bin/fish', home: HOME, platform: 'linux', config: path.join(HOME, '.config') });
  assert.equal(target.file, path.join(HOME, '.config', 'fish', 'conf.d', 'aca.fish'));
  assert.match(target.body, /^contains -- "\$HOME\/\.aca\/bin" \$PATH; or set -gx PATH \$PATH "\$HOME\/\.aca\/bin"$/);
});

test('shellTargets keeps a folder outside home as an absolute path', () => {
  const [target] = shellTargets('/opt/aca/bin', { shell: '/bin/zsh', home: HOME, platform: 'linux' });
  assert.equal(target.body, 'export PATH="$PATH:/opt/aca/bin"');
});

test('nextPath adds once, ignores case and trailing slashes, and removes cleanly', () => {
  const dir = 'C:\\Users\\Ana\\.aca\\bin';
  assert.equal(nextPath('', dir), dir);
  assert.equal(nextPath('C:\\a;C:\\b', dir), `C:\\a;C:\\b;${dir}`);
  assert.equal(nextPath(`C:\\a;c:\\users\\ana\\.ACA\\bin\\;C:\\b`, dir), null);
  assert.equal(nextPath(`C:\\a;${dir};C:\\b`, dir, true), 'C:\\a;C:\\b');
  assert.equal(nextPath('C:\\a', dir, true), null);
  assert.equal(nextPath('%SystemRoot%\\system32;C:\\a', dir), `%SystemRoot%\\system32;C:\\a;${dir}`, 'unexpanded entries survive');
});

test('pathOps does nothing when ACA_NO_PATH is set', () => {
  assert.deepEqual(pathOps(BIN, { platform: 'linux', env: { ACA_NO_PATH: '1' } }), []);
  assert.deepEqual(removePathOps(BIN, { platform: 'win32', env: { ACA_NO_PATH: '1' } }), []);
});

test('posix PATH block is idempotent, keeps user content, and uninstalls cleanly', async () => {
  const home = useSandbox();
  const rc = path.join(home, '.zshrc');
  write(rc, 'export EDITOR=vim\n');
  const bin = path.join(home, '.aca', 'bin');
  const opts = { platform: 'linux', env: {}, shell: '/bin/zsh', home };
  const run = (ops) => runPlan(ops, { backup: createBackup(path.join(home, '.aca', 'backups')) });

  const first = await run(pathOps(bin, opts));
  assert.equal(first[0].action, 'update');
  assert.match(read(rc), /# aca:begin path\nexport PATH="\$PATH:\$HOME\/\.aca\/bin"\n# aca:end path/);
  assert.match(read(rc), /^export EDITOR=vim/);

  assert.equal((await run(pathOps(bin, opts)))[0].action, 'same');
  assert.equal((await run(removePathOps(bin, opts)))[0].action, 'remove');
  assert.equal(read(rc), 'export EDITOR=vim\n');
});

test('posix PATH file created by aca is deleted again on removal', async () => {
  const home = useSandbox();
  const bin = path.join(home, '.aca', 'bin');
  const opts = { platform: 'linux', env: {}, shell: '/bin/zsh', home };
  const run = (ops) => runPlan(ops, { backup: createBackup(path.join(home, '.aca', 'backups')) });
  await run(pathOps(bin, opts));
  assert.ok(fs.existsSync(path.join(home, '.zshrc')));
  await run(removePathOps(bin, opts));
  assert.equal(fs.existsSync(path.join(home, '.zshrc')), false);
});

// ---- Windows registry, exercised on a throwaway key (never the real user PATH) ----

const onWindows = process.platform === 'win32';

/** Delete the throwaway key and its parent (`Software\aca-test-...`). */
function dropKey(key) {
  const parent = key.split('\\').slice(0, 2).join('\\');
  const script = `Remove-Item -Path 'HKCU:\\${parent}' -Recurse -Force -ErrorAction SilentlyContinue`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
}

test('windows user PATH: add, keep unexpanded entries and value type, remove', { skip: !onWindows }, async () => {
  const home = useSandbox();
  const key = `Software\\aca-test-${process.pid}-${Date.now()}\\Environment`;
  try {
    assert.deepEqual(readUserPath({ key }), { exists: false, value: '', kind: 'ExpandString' });
    writeUserPath('C:\\keep;%SystemRoot%\\system32', 'ExpandString', { key });
    assert.deepEqual(readUserPath({ key }), { exists: true, value: 'C:\\keep;%SystemRoot%\\system32', kind: 'ExpandString' });

    const dir = path.join(home, '.aca', 'bin');
    const opts = { platform: 'win32', env: {}, key };
    const backupRoot = path.join(home, 'backups');
    const run = (ops) => runPlan(ops, { backup: createBackup(backupRoot) });

    assert.equal(pathOps(dir, opts)[0].preview().action, 'update');
    const added = await run(pathOps(dir, opts));
    assert.equal(added[0].action, 'update', JSON.stringify(added));
    assert.equal(readUserPath({ key }).value, `C:\\keep;%SystemRoot%\\system32;${dir}`);
    assert.equal(readUserPath({ key }).kind, 'ExpandString');

    const saved = fs.readdirSync(backupRoot).map((d) => path.join(backupRoot, d, 'user-path.txt')).find(fs.existsSync);
    assert.equal(read(saved).trim(), 'C:\\keep;%SystemRoot%\\system32', 'previous PATH saved before the change');

    assert.equal((await run(pathOps(dir, opts)))[0].action, 'same');
    const removed = await run(removePathOps(dir, opts));
    assert.equal(removed[0].action, 'remove');
    assert.equal(readUserPath({ key }).value, 'C:\\keep;%SystemRoot%\\system32');
    assert.equal((await run(removePathOps(dir, opts)))[0].action, 'same');
  } finally {
    dropKey(key);
  }
});

test('windows user PATH: a plain REG_SZ value keeps its type', { skip: !onWindows }, async () => {
  const home = useSandbox();
  const key = `Software\\aca-test-${process.pid}-${Date.now()}-sz\\Environment`;
  try {
    writeUserPath('C:\\plain', 'String', { key });
    const dir = path.join(home, '.aca', 'bin');
    await runPlan(pathOps(dir, { platform: 'win32', env: {}, key }), { backup: createBackup(path.join(home, 'b')) });
    assert.equal(readUserPath({ key }).kind, 'String');
  } finally {
    dropKey(key);
  }
});
