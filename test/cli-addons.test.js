// `aca add` / `aca remove`: plans are tested with a fake runner so no real npm or add-mcp runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir, write, cli, sandboxEnv, useSandbox } from './support.js';
import { createBackup } from '../src/core/backup.js';
import { runPlan } from '../src/core/plan.js';
import { pickAgents } from '../src/agents/defs.js';
import { pickComponents, listComponents } from '../src/agents/registry.js';
import { planAdd, planRemove, componentStatus } from '../src/agents/addons.js';
import { stateFile, readState } from '../src/agents/setup.js';

function fakeRunner(code = 0, err = '') {
  const calls = [];
  const runner = async (command, args) => {
    calls.push({ command, args });
    return { code, out: '', err, ms: 1, timedOut: false };
  };
  return { runner, calls };
}

const backup = () => createBackup(path.join(process.env.ACA_HOME, 'backups'));
const [CONTEXT7] = pickComponents(['context7']);
const [OPENSPEC] = pickComponents(['openspec']);
const [SPEC_KIT] = pickComponents(['spec-kit']);

function setup() {
  const home = useSandbox();
  fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
  return home;
}

function recordInstall(mcp = []) {
  write(stateFile(), JSON.stringify({ aca: '0.1.0', agents: ['cursor'], hooks: [], mcp, path: false, source: null }));
}

test('adding an MCP server asks add-mcp once and records it for uninstall', async () => {
  setup();
  recordInstall();
  const { runner, calls } = fakeRunner();
  const { ops } = planAdd(CONTEXT7, { agents: pickAgents(['cursor']), runner });
  const results = await runPlan(ops, { backup: backup() });

  assert.ok(results.every((r) => r.action !== 'error'), JSON.stringify(results));
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args.slice(0, 2), ['-y', 'add-mcp@2.6.1']);
  assert.ok(calls[0].args.includes('context7') && calls[0].args.includes('cursor'));
  assert.deepEqual(readState().mcp, ['context7']);
});

test('without an install record an MCP server is still added, just not recorded', async () => {
  setup();
  const { runner, calls } = fakeRunner();
  const { ops } = planAdd(CONTEXT7, { agents: pickAgents(['cursor']), runner });
  assert.equal(ops.length, 1);
  await runPlan(ops, { backup: backup() });
  assert.equal(calls.length, 1);
  assert.equal(readState(), null);
});

test('removing an MCP server asks add-mcp to remove it and updates the record', async () => {
  const home = setup();
  recordInstall(['context7']);
  write(path.join(home, '.cursor', 'mcp.json'), '{"mcpServers":{"context7":{"command":"npx"}}}');
  const { runner, calls } = fakeRunner();
  const { ops } = planRemove(CONTEXT7, { agents: pickAgents(['cursor']), runner });
  await runPlan(ops, { backup: backup() });

  assert.deepEqual(calls[0].args, ['-y', 'add-mcp@2.6.1', 'remove', 'context7', '-g', '-y', '-a', 'cursor']);
  assert.deepEqual(readState().mcp, []);
});

test('a CLI add-on installs the pinned package with npm and uninstalls the bare name', async () => {
  setup();
  const add = fakeRunner();
  await runPlan(planAdd(OPENSPEC, { runner: add.runner }).ops, { backup: backup() });
  assert.equal(add.calls[0].command, 'npm');
  assert.deepEqual(add.calls[0].args, OPENSPEC.install.args);
  assert.match(OPENSPEC.install.args.at(-1), /^@fission-ai\/openspec@\d+\.\d+\.\d+$/);

  const rm = fakeRunner();
  await runPlan(planRemove(OPENSPEC, { runner: rm.runner }).ops, { backup: backup() });
  assert.deepEqual(rm.calls[0].args, ['uninstall', '-g', '@fission-ai/openspec']);
});

test('a failing npm run is reported with the end of its output', async () => {
  setup();
  const { runner } = fakeRunner(1, 'npm ERR! 404 not found\n');
  const [result] = await runPlan(planAdd(OPENSPEC, { runner }).ops, { backup: backup() });
  assert.equal(result.action, 'error');
  assert.match(result.note, /npm install failed \(exit 1\): npm ERR! 404 not found/);
});

test('guides have no operations: aca never runs them', () => {
  assert.deepEqual(planAdd(SPEC_KIT).ops, []);
  assert.deepEqual(planRemove(SPEC_KIT).ops, []);
});

test('status reflects what is on disk', () => {
  const home = setup();
  const agents = pickAgents(['cursor']);
  assert.equal(componentStatus(CONTEXT7, agents), 'not installed');
  write(path.join(home, '.cursor', 'mcp.json'), '{"mcpServers":{"context7":{}}}');
  assert.equal(componentStatus(CONTEXT7, agents), 'installed in cursor');
  assert.equal(componentStatus(SPEC_KIT, agents), 'guide only');
});

test('copyleft components carry a caution before anyone adds them', () => {
  const copyleft = listComponents().filter((c) => /GPL/.test(c.license));
  assert.ok(copyleft.length > 0);
  for (const comp of copyleft) assert.match(comp.caution ?? '', /\S/, `${comp.id} (${comp.license}) needs a caution`);
});

test('every MCP server states its always-on cost, or says why it cannot', () => {
  for (const comp of listComponents().filter((c) => c.kind === 'mcp')) {
    assert.ok(Number.isInteger(comp.tokens) || /\S/.test(comp.caution ?? ''), `${comp.id} hides its token cost`);
  }
});

test('every registry entry pins an exact version', () => {
  for (const comp of listComponents()) {
    const spec = comp.kind === 'mcp' ? comp.server.command : comp.kind === 'cli' ? comp.install.args.at(-1) : '';
    if (comp.kind === 'mcp') assert.match(spec, /@\d+\.\d+\.\d+(\s|$)/, `${comp.id} is not pinned: ${spec}`);
    if (comp.kind === 'cli') assert.match(spec, /@\d+\.\d+\.\d+$/, `${comp.id} is not pinned: ${spec}`);
  }
});

// ---- the CLI itself ----

function machine() {
  const home = tempDir('aca-home-');
  fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
  const env = sandboxEnv(home);
  return { home, aca: (args, opts = {}) => cli(args, { env, ...opts }) };
}

test('aca add lists components with status, as text and as JSON', () => {
  const m = machine();
  const text = m.aca(['add']);
  assert.equal(text.code, 0, text.err);
  for (const comp of listComponents()) assert.ok(text.out.includes(comp.id), comp.id);

  const rows = JSON.parse(m.aca(['add', '--json']).out);
  assert.deepEqual(rows.map((r) => r.id), listComponents().map((c) => c.id));
  assert.ok(rows.every((r) => r.status && r.license));
});

test('aca add --dry-run plans an MCP server without running anything', () => {
  const m = machine();
  const r = m.aca(['add', 'context7', '--dry-run', '--agents', 'cursor']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Plan \(nothing written\)/);
  assert.match(r.out, /run\s+mcp:context7\s+\(add-mcp: cursor\)/);
  assert.ok(!fs.existsSync(path.join(m.home, '.cursor', 'mcp.json')));
});

test('aca add on a guide prints the vendor steps, cautions included, and nothing else', () => {
  const m = machine();
  const r = m.aca(['add', 'claude-mem']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /aca does not run these for you/);
  assert.match(r.out, /paid trial/, 'sign-in disclosure shown');
  assert.match(r.out, /telemetry disable/, 'analytics opt-out shown');
  assert.match(r.out, /background worker/, 'resident process disclosed');
  const json = JSON.parse(m.aca(['add', 'claude-mem', '--json']).out);
  assert.equal(json.kind, 'guide');
  assert.ok(json.steps.length > 0);
});

test('aca add and remove reject unknown names with a usage error', () => {
  const m = machine();
  for (const verb of ['add', 'remove']) {
    const r = m.aca([verb, 'nope']);
    assert.equal(r.code, 2);
    assert.match(r.err, /Unknown component: nope/);
  }
  assert.equal(m.aca(['remove']).code, 2);
});

test('aca remove --dry-run shows the npm command for an add-on and a note for guides', () => {
  const m = machine();
  const addon = m.aca(['remove', 'openspec', '--dry-run']);
  assert.equal(addon.code, 0, addon.err);
  assert.match(addon.out, /npm uninstall -g @fission-ai\/openspec/);
  assert.match(m.aca(['remove', 'spec-kit']).out, /never installed this/);
});

test('add --json output is clean JSON with nothing before it', () => {
  const m = machine();
  const out = m.aca(['add', 'context7', '--dry-run', '--json', '--agents', 'cursor']).out;
  assert.ok(out.startsWith('{'), 'nothing is printed before the JSON');
  const data = JSON.parse(out);
  assert.equal(data.dryRun, true);
  assert.equal(data.results[0].action, 'run');
});
