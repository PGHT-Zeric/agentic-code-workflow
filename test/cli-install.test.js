// End-to-end: the real CLI in a child process against a throwaway home folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir, write, read, cli, sandboxEnv } from './support.js';
import { findBlock } from '../src/core/blocks.js';
import { findHooks } from '../src/agents/hookcfg.js';

const INSTALL = ['install', '--yes', '--no-mcp', '--hooks', '--agents', 'cursor,codex'];
const SKILLS = ['aca-adopt', 'aca-audit', 'aca-build', 'aca-plan', 'aca-start'];

/** A fake home with Cursor and Codex folders, plus a runner bound to it. */
function machine() {
  const home = tempDir('aca-home-');
  for (const dir of ['.codex', '.cursor']) fs.mkdirSync(path.join(home, dir), { recursive: true });
  const env = sandboxEnv(home);
  return {
    home,
    at: (...parts) => path.join(home, ...parts),
    aca: (args, opts = {}) => cli(args, { env, ...opts }),
  };
}

test('install --dry-run shows the plan and writes nothing', () => {
  const m = machine();
  const r = m.aca(['install', '--dry-run', '--no-mcp', '--hooks', '--agents', 'cursor,codex']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Plan \(nothing written\)/);
  assert.ok(!fs.existsSync(m.at('.aca', 'runtime')));
  assert.ok(!fs.existsSync(m.at('.codex', 'AGENTS.md')));
  assert.ok(!fs.existsSync(m.at('.aca', 'state.json')));
});

test('install wires runtime, launchers, standards, skills and hooks, and records what it did', () => {
  const m = machine();
  const r = m.aca(INSTALL);
  assert.equal(r.code, 0, r.err);
  assert.ok(fs.existsSync(m.at('.aca', 'runtime', 'bin', 'aca.mjs')));
  assert.ok(fs.existsSync(m.at('.aca', 'bin', 'aca')));
  assert.equal(fs.existsSync(m.at('.aca', 'bin', 'aca.cmd')), process.platform === 'win32');
  assert.ok(findBlock(read(m.at('.codex', 'AGENTS.md')), 'global'));
  for (const name of SKILLS) assert.ok(fs.existsSync(m.at('.agents', 'skills', name, 'SKILL.md')), name);
  assert.deepEqual(findHooks(JSON.parse(read(m.at('.cursor', 'hooks.json'))), 'cursor'), { start: true, stop: true, edit: true });
  assert.deepEqual(findHooks(JSON.parse(read(m.at('.codex', 'hooks.json'))), 'codex'), { start: true, stop: true });
  const state = JSON.parse(read(m.at('.aca', 'state.json')));
  assert.deepEqual([state.agents, state.hooks, state.mcp], [['cursor', 'codex'], ['cursor', 'codex'], []]);
});

test('running install again changes nothing', () => {
  const m = machine();
  m.aca(INSTALL);
  const again = m.aca(INSTALL);
  assert.equal(again.code, 0, again.err);
  assert.match(again.out, /Nothing to change\./);
});

test('--json without --yes is plan-only; with --yes it applies and reports', () => {
  const m = machine();
  const plan = JSON.parse(m.aca(['install', '--no-mcp', '--agents', 'cursor', '--json']).out);
  assert.equal(plan.applied, false);
  assert.equal(plan.dryRun, true);
  assert.ok(!fs.existsSync(m.at('.aca', 'runtime')));

  const done = JSON.parse(m.aca(['install', '--no-mcp', '--agents', 'cursor', '--json', '--yes']).out);
  assert.equal(done.applied, true);
  assert.ok(fs.existsSync(m.at('.aca', 'runtime')));
});

test('without a terminal and without --yes nothing is written and the exit code says so', () => {
  const m = machine();
  const r = m.aca(['install', '--no-mcp', '--agents', 'cursor'], { input: '' });
  assert.equal(r.code, 1);
  assert.match(r.out, /Re-run with --yes/);
  assert.ok(!fs.existsSync(m.at('.aca', 'runtime')));
});

test('an unknown agent is a usage error', () => {
  const r = machine().aca(['install', '--agents', 'bogus', '--dry-run']);
  assert.equal(r.code, 2);
  assert.match(r.err, /Unknown agent: bogus/);
});

test('uninstall puts the home back and keeps what the user wrote', () => {
  const m = machine();
  write(m.at('.codex', 'AGENTS.md'), '# My rules\nBe nice.\n');
  const hooks = { version: 1, hooks: { stop: [{ command: 'echo user' }] } };
  write(m.at('.cursor', 'hooks.json'), JSON.stringify(hooks));
  m.aca(INSTALL);

  const r = m.aca(['uninstall', '--yes']);
  assert.equal(r.code, 0, r.err);
  assert.equal(read(m.at('.codex', 'AGENTS.md')).trim(), '# My rules\nBe nice.');
  assert.deepEqual(JSON.parse(read(m.at('.cursor', 'hooks.json'))), hooks);
  assert.ok(!fs.existsSync(m.at('.codex', 'hooks.json')), 'a hooks file only we wrote is removed');
  for (const gone of ['runtime', 'bin', 'state.json', 'standards.md']) assert.ok(!fs.existsSync(m.at('.aca', gone)), gone);
  assert.deepEqual(fs.readdirSync(m.at('.agents', 'skills')), []);
  assert.ok(fs.existsSync(m.at('.aca', 'backups')), 'backups stay');
});

test('uninstalling with the installed copy of aca removes that copy and everything else', () => {
  const m = machine();
  m.aca(INSTALL);
  const installed = m.at('.aca', 'runtime', 'bin', 'aca.mjs');
  const r = spawnSync(process.execPath, [installed, 'uninstall', '--yes'], { env: sandboxEnv(m.home), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /edited by you/, 'the standards file was never edited');
  for (const gone of ['runtime', 'bin', 'state.json', 'standards.md']) assert.ok(!fs.existsSync(m.at('.aca', gone)), gone);
});

test('undo restores the files an install changed and deletes the ones it created', () => {
  const m = machine();
  const rules = '# My rules\nBe nice.\n';
  const hooks = JSON.stringify({ version: 1, hooks: { stop: [{ command: 'echo user' }] } });
  write(m.at('.codex', 'AGENTS.md'), rules);
  write(m.at('.cursor', 'hooks.json'), hooks);
  m.aca(INSTALL);
  assert.notEqual(read(m.at('.codex', 'AGENTS.md')), rules);

  const listed = m.aca(['undo', '--list']);
  assert.match(listed.out.trim(), /^\d{8}-\d{6}-[0-9a-f]+$/);
  const r = m.aca(['undo', '--yes']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /not in backups/);
  assert.equal(read(m.at('.codex', 'AGENTS.md')), rules);
  assert.equal(read(m.at('.cursor', 'hooks.json')), hooks);
  assert.ok(!fs.existsSync(m.at('.codex', 'hooks.json')));
  assert.ok(!fs.existsSync(m.at('.aca', 'state.json')));
});

test('undo with nothing to restore, or a wrong id, says so', () => {
  const m = machine();
  assert.match(m.aca(['undo', '--list']).out, /No backups yet/);
  assert.equal(m.aca(['undo', '--yes']).code, 2);
  m.aca(INSTALL);
  const bad = m.aca(['undo', 'nope', '--yes']);
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Unknown run "nope"/);
});

test('update refreshes a stale runtime from the recorded source', () => {
  const m = machine();
  m.aca(INSTALL);
  const marker = m.at('.aca', 'runtime', '.aca-managed');
  write(marker, JSON.stringify({ ...JSON.parse(read(marker)), hash: 'stale' }));

  const r = m.aca(['update', '--yes']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /update\s+\S*runtime/);
  assert.notEqual(JSON.parse(read(marker)).hash, 'stale');
  assert.match(m.aca(['update', '--yes']).out, /Nothing to change\./);
});

test('update before any install explains what to do', () => {
  const r = machine().aca(['update', '--yes']);
  assert.equal(r.code, 2);
  assert.match(r.err, /Nothing is installed/);
});
