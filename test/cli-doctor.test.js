// `aca doctor` and `aca budget`, run for real against a throwaway home and project.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, write, read, cli, sandboxEnv, makeRepo } from './support.js';

const INSTALL = ['install', '--yes', '--no-mcp', '--hooks', '--agents', 'cursor,codex'];

function machine() {
  const home = tempDir('aca-home-');
  for (const dir of ['.codex', '.cursor']) fs.mkdirSync(path.join(home, dir), { recursive: true });
  const env = sandboxEnv(home);
  return { home, at: (...parts) => path.join(home, ...parts), aca: (args, opts = {}) => cli(args, { env, ...opts }) };
}

/** A small git project with a passing test, not yet using aca. */
function project() {
  return makeRepo({
    'package.json': JSON.stringify({ name: 'demo', version: '1.0.0', type: 'module', scripts: { test: 'node --test' } }),
    'src/add.js': 'export const add = (a, b) => a + b;\n',
    'test/add.test.js': "import test from 'node:test';\nimport assert from 'node:assert';\nimport { add } from '../src/add.js';\ntest('adds', () => assert.equal(add(1, 2), 3));\n",
  });
}

test('doctor passes on a fresh install and runs each hook command like an agent would', () => {
  const m = machine();
  m.aca(INSTALL);
  const r = m.aca(['doctor'], { cwd: m.home });
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /Cursor: start hook answers with JSON/);
  assert.match(r.out, /Cursor: stop hook answers with JSON/);
  assert.match(r.out, /Cursor: edit hook answers with JSON/);
  assert.match(r.out, /Cursor: edit guard is watch/);
  assert.match(r.out, /Codex: stop hook answers with JSON/);
  assert.doesNotMatch(r.out, /Codex: edit/);
  assert.match(r.out, /Codex: new hooks need a one-time review/);
  assert.match(r.out, / 0 fail/);
});

test('doctor shows the edit guard mode that is really in force, and a saved choice wins over the default', () => {
  const m = machine();
  m.aca(INSTALL);
  assert.equal(m.aca(['lock', 'mode', 'enforce']).code, 0);
  assert.match(m.aca(['doctor'], { cwd: m.home }).out, /Cursor: edit guard is enforce/);
  assert.equal(m.aca(['lock', 'mode', 'off']).code, 0);
  assert.match(m.aca(['doctor'], { cwd: m.home }).out, /Cursor: edit guard is off/);
});

test('doctor asks for aca update when an older install has no edit hook', () => {
  const m = machine();
  m.aca(INSTALL);
  const file = m.at('.cursor', 'hooks.json');
  const config = JSON.parse(read(file));
  delete config.hooks.preToolUse; // what an install from before the edit guard looks like
  write(file, JSON.stringify(config));
  const r = m.aca(['doctor'], { cwd: m.home });
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL Cursor: hooks missing or incomplete .*\(edit\)/);
  assert.match(r.out, /run `aca update`/);
  assert.equal(m.aca(['update', '--yes']).code, 0, 'update re-applies the recorded install');
  assert.equal(m.aca(['doctor'], { cwd: m.home }).code, 0, 'and that adds the missing hook');
});

test('doctor --json is parseable and has no project outside one', () => {
  const m = machine();
  m.aca(INSTALL);
  const data = JSON.parse(m.aca(['doctor', '--json'], { cwd: m.home }).out);
  assert.equal(data.project, null);
  assert.ok(data.machine.every((c) => ['ok', 'note', 'warn', 'fail'].includes(c.status)));
});

test('doctor without an install says so but is not a failure', () => {
  const m = machine();
  const r = m.aca(['doctor'], { cwd: m.home });
  assert.equal(r.code, 0);
  assert.match(r.out, /aca is not installed/);
});

test('doctor fails and names the fix when the runtime copy is gone', () => {
  const m = machine();
  m.aca(INSTALL);
  fs.rmSync(m.at('.aca', 'runtime'), { recursive: true, force: true });
  const r = m.aca(['doctor'], { cwd: m.home });
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL runtime copy missing/);
  assert.match(r.out, /FAIL Cursor: start hook exited 1: Error: Cannot find module/);
  assert.match(r.out, /run `aca install`/);
  assert.equal(m.aca(INSTALL).code, 0);
  assert.equal(m.aca(['doctor'], { cwd: m.home }).code, 0, 'install repairs it');
});

test('doctor catches a skills folder that was emptied', () => {
  const m = machine();
  m.aca(INSTALL);
  fs.rmSync(m.at('.agents', 'skills', 'aca-plan'), { recursive: true, force: true });
  const r = m.aca(['doctor'], { cwd: m.home });
  assert.equal(r.code, 1);
  assert.match(r.out, /skills missing \(aca-plan\)/);
});

test('doctor catches a hook entry that points nowhere', () => {
  const m = machine();
  m.aca(INSTALL);
  const file = m.at('.cursor', 'hooks.json');
  const config = JSON.parse(read(file));
  // Point the script at a runtime folder that does not exist (quote style differs per platform).
  for (const entry of Object.values(config.hooks).flat()) entry.command = entry.command.replace('runtime', 'no-such-runtime');
  write(file, JSON.stringify(config));
  assert.ok(read(file).includes('no-such-runtime'), 'the test really broke the command');

  const r = m.aca(['doctor'], { cwd: m.home });
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL Cursor: start hook exited/);
});

test('doctor follows a project from untrusted to gated', () => {
  const m = machine();
  const dir = project();
  assert.equal(m.aca(['init', '--apply'], { cwd: dir }).code, 0);

  const untrusted = m.aca(['doctor'], { cwd: dir });
  assert.equal(untrusted.code, 0, untrusted.out);
  assert.match(untrusted.out, /hooks are inactive here/);
  assert.match(untrusted.out, /the gate has not run here yet/);

  assert.equal(m.aca(['trust', '--yes'], { cwd: dir }).code, 0);
  assert.equal(m.aca(['gate'], { cwd: dir }).code, 0);
  const gated = m.aca(['doctor'], { cwd: dir });
  assert.match(gated.out, /commands trusted for hooks/);
  assert.match(gated.out, /last gate passed on the current tree/);

  write(path.join(dir, 'src', 'extra.js'), 'export const x = 1;\n');
  assert.match(m.aca(['doctor'], { cwd: dir }).out, /last gate result is older than the working tree/);
});

test('doctor reports a project whose gate fails as broken', () => {
  const m = machine();
  const dir = project();
  m.aca(['init', '--apply', '--trust'], { cwd: dir });
  const key = `AKIA${'IOSFODNN7EXAMPLE'}`; // assembled here so this file holds no live-looking secret
  write(path.join(dir, 'src', 'leak.js'), `export const key = '${key}';\n`);
  assert.equal(m.aca(['gate'], { cwd: dir }).code, 1);
  const r = m.aca(['doctor'], { cwd: dir });
  assert.equal(r.code, 1);
  assert.match(r.out, /FAIL last gate failed on the current tree/);
});

test('budget reports the always-on cost and exits 1 over --max', () => {
  const m = machine();
  const ok = m.aca(['budget'], { cwd: m.home });
  assert.equal(ok.code, 0, ok.err);
  assert.match(ok.out, /global standards/);
  assert.match(ok.out, /skills \(5 x name\+description\)/);

  const over = m.aca(['budget', '--max', '10'], { cwd: m.home });
  assert.equal(over.code, 1);
  assert.match(over.out, /OVER/);
  assert.equal(m.aca(['budget', '--max', 'abc'], { cwd: m.home }).code, 2);
});

test('budget stays far below the 1500-token target without MCP servers', () => {
  const data = JSON.parse(machine().aca(['budget', '--json'], { cwd: tempDir('aca-nowhere-') }).out);
  assert.equal(data.ok, true);
  assert.ok(data.total > 100 && data.total < 800, `total ${data.total}`);
});

test('budget inside a project adds the project block and the session brief', () => {
  const m = machine();
  const dir = project();
  m.aca(['init', '--apply'], { cwd: dir });
  const data = JSON.parse(m.aca(['budget', '--json'], { cwd: dir }).out);
  const labels = data.rows.map((r) => r.label);
  assert.ok(labels.includes('project block in AGENTS.md'));
  assert.ok(labels.some((l) => l.startsWith('session brief')));
  assert.ok(data.total < data.target);
});

test('budget shows your own AGENTS.md text but never counts it toward the target', () => {
  const m = machine();
  const dir = project();
  m.aca(['init', '--apply'], { cwd: dir });
  const before = JSON.parse(m.aca(['budget', '--json'], { cwd: dir }).out);

  const file = path.join(dir, 'AGENTS.md');
  fs.writeFileSync(file, `${'Always run the linter before committing, no exceptions at all.\n'.repeat(40)}\n${fs.readFileSync(file, 'utf8')}`);
  const after = JSON.parse(m.aca(['budget', '--json'], { cwd: dir }).out);

  assert.ok(after.yours > before.yours + 400, `yours ${before.yours} -> ${after.yours}`);
  assert.equal(after.total, before.total, 'your text is reported, not counted');
  const text = m.aca(['budget'], { cwd: dir });
  assert.match(text.out, /your own AGENTS\.md text\s+~\d+/);
  assert.equal(text.code, 0);
});
