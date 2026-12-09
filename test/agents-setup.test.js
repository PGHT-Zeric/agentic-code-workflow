import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { useSandbox, tempDir, write, read } from './support.js';
import { detectAgents, pickAgents } from '../src/agents/defs.js';
import { planInstall, planUninstall, readState, skillNames, standardsText } from '../src/agents/setup.js';
import { findHooks } from '../src/agents/hookcfg.js';
import { addMcpOp, removeMcpOp, hasServer } from '../src/agents/mcp.js';
import { launcherOps } from '../src/agents/runtime.js';
import { runPlan, hasErrors } from '../src/core/plan.js';
import { createBackup } from '../src/core/backup.js';
import { listFiles, readJson } from '../src/core/fsx.js';

/** A sandbox home plus a small skills folder to install from. */
function setup(agentDirs = []) {
  const home = useSandbox();
  for (const d of agentDirs) fs.mkdirSync(path.join(home, d), { recursive: true });
  const skills = tempDir('aca-skills-');
  write(path.join(skills, 'aca-one', 'SKILL.md'), '---\nname: aca-one\ndescription: first\n---\nbody one\n');
  write(path.join(skills, 'aca-two', 'SKILL.md'), '---\nname: aca-two\ndescription: second\n---\nbody two\n');
  write(path.join(skills, 'not-ours', 'SKILL.md'), 'ignored');
  return { home, skills };
}

const ALL_DIRS = ['.cursor', '.claude', '.codex', '.gemini/antigravity', '.config/opencode', '.copilot'];
const asHome = (home, ...p) => path.join(home, ...p);

async function apply(plan) {
  return runPlan(plan.ops, { backup: createBackup(path.join(process.env.ACA_HOME, 'backups')) });
}

function snapshot(home) {
  const files = listFiles(home, { skip: new Set(['backups']) });
  return Object.fromEntries(files.map((rel) => [rel, read(path.join(home, rel))]));
}

test('detectAgents finds agents by their folders and marks the rest absent', () => {
  const { home } = setup(['.cursor', '.codex', '.config/opencode', '.gemini/antigravity']);
  const saved = process.env.PATH;
  process.env.PATH = '';
  try {
    const found = Object.fromEntries(detectAgents().map((a) => [a.id, a.present]));
    assert.deepEqual(found, { cursor: true, claude: false, codex: true, gemini: false, antigravity: true, opencode: true, copilot: false });
    assert.equal(detectAgents().find((a) => a.id === 'codex').why, asHome(home, '.codex'));
  } finally {
    process.env.PATH = saved;
  }
});

test('gemini is detected from settings.json, not from the shared ~/.gemini folder', () => {
  const { home } = setup(['.gemini/antigravity']);
  write(asHome(home, '.gemini', 'settings.json'), '{}');
  const saved = process.env.PATH;
  process.env.PATH = '';
  try {
    assert.equal(detectAgents().find((a) => a.id === 'gemini').present, true);
  } finally {
    process.env.PATH = saved;
  }
});

test('pickAgents: explicit ids, all, and unknown names', () => {
  setup();
  assert.deepEqual(pickAgents(['codex', 'cursor']).map((a) => a.id), ['cursor', 'codex']);
  assert.equal(pickAgents(['all']).length, 7);
  assert.throws(() => pickAgents(['nope']), /Unknown agent: nope/);
});

test('launchers: POSIX gets one executable shim, Windows gets the .cmd as well', () => {
  setup();
  const names = (platform) => launcherOps(platform).map((op) => path.basename(op.target));
  assert.deepEqual(names('linux'), ['aca']);
  assert.deepEqual(names('darwin'), ['aca']);
  assert.deepEqual(names('win32'), ['aca.cmd', 'aca']);
});

test('install writes runtime, launchers, standards, instructions, skills and state', async () => {
  const { home, skills } = setup(ALL_DIRS);
  const agents = pickAgents(['cursor', 'claude', 'codex', 'antigravity', 'opencode', 'copilot']);
  const plan = planInstall({ agents, skills, addPath: false });
  const results = await apply(plan);
  assert.ok(!hasErrors(results), JSON.stringify(results.filter((r) => r.action === 'error')));

  const aca = asHome(home, '.aca');
  assert.ok(fs.existsSync(path.join(aca, 'runtime', 'bin', 'aca.mjs')));
  assert.ok(fs.existsSync(path.join(aca, 'runtime', '.aca-managed')));
  assert.ok(fs.existsSync(path.join(aca, 'runtime', 'registry', 'components.json')));
  assert.equal(fs.existsSync(path.join(aca, 'bin', 'aca.cmd')), process.platform === 'win32', 'the .cmd launcher is for Windows only');
  assert.match(read(path.join(aca, 'bin', 'aca')), /^#!\/bin\/sh/);
  assert.equal(read(path.join(aca, 'standards.md')).trim(), standardsText());

  for (const file of [['.codex', 'AGENTS.md'], ['.claude', 'CLAUDE.md'], ['.config', 'opencode', 'AGENTS.md'], ['.copilot', 'copilot-instructions.md'], ['.gemini', 'GEMINI.md']]) {
    const text = read(asHome(home, ...file));
    assert.match(text, /<!-- aca:begin global -->/, file.join('/'));
    assert.match(text, /Engineering standards \(aca\)/);
  }
  assert.equal(fs.existsSync(asHome(home, '.cursor', 'AGENTS.md')), false, 'cursor has no global rules file');

  for (const dir of [['.agents', 'skills'], ['.claude', 'skills'], ['.gemini', 'config', 'skills']]) {
    assert.ok(fs.existsSync(asHome(home, ...dir, 'aca-one', 'SKILL.md')), dir.join('/'));
    assert.ok(fs.existsSync(asHome(home, ...dir, 'aca-two', '.aca-managed')));
    assert.equal(fs.existsSync(asHome(home, ...dir, 'not-ours')), false);
  }

  const state = readState();
  assert.deepEqual(state.agents, ['cursor', 'claude', 'codex', 'antigravity', 'opencode', 'copilot']);
  assert.deepEqual(state.hooks, []);
  assert.equal(state.path, false);
});

test('a second install changes nothing', async () => {
  const { skills } = setup(ALL_DIRS);
  const agents = pickAgents(['cursor', 'codex', 'claude']);
  await apply(planInstall({ agents, skills, hooks: true, addPath: false }));
  const second = await apply(planInstall({ agents, skills, hooks: true, addPath: false }));
  const moved = second.filter((r) => r.action !== 'same');
  assert.deepEqual(moved, [], JSON.stringify(moved));
});

test('install --hooks writes hook entries that point at the runtime copy', async () => {
  const { home, skills } = setup(ALL_DIRS);
  write(asHome(home, '.gemini', 'settings.json'), '{"theme":"dark"}');
  const agents = pickAgents(['cursor', 'claude', 'codex', 'gemini', 'opencode']);
  const plan = planInstall({ agents, skills, hooks: true, addPath: false });
  assert.ok(!hasErrors(await apply(plan)));

  const cursor = readJson(asHome(home, '.cursor', 'hooks.json'));
  const claude = readJson(asHome(home, '.claude', 'settings.json'));
  const codex = readJson(asHome(home, '.codex', 'hooks.json'));
  const gemini = readJson(asHome(home, '.gemini', 'settings.json'));
  assert.deepEqual(findHooks(cursor, 'cursor'), { start: true, stop: true, edit: true });
  assert.deepEqual(findHooks(claude, 'claude'), { start: true, stop: true, edit: true, compact: true });
  assert.deepEqual(findHooks(codex, 'codex'), { start: true, stop: true });
  assert.deepEqual(findHooks(gemini, 'gemini'), { start: true, stop: true });
  assert.equal(gemini.theme, 'dark');
  assert.ok(cursor.hooks.stop[0].command.includes(path.join('.aca', 'runtime', 'bin', 'aca.mjs')));
  assert.ok(cursor.hooks.preToolUse[0].command.includes(path.join('.aca', 'runtime', 'bin', 'aca.mjs')));
  assert.deepEqual(readState().hooks, ['cursor', 'claude', 'codex', 'gemini']);
  assert.ok(plan.notes.some((n) => /Codex asks you to review/.test(n)));
  assert.ok(plan.notes.some((n) => /No hook support for OpenCode/.test(n)));
});

test('install then uninstall gives the home folder back, keeping the user\'s own content', async () => {
  const { home, skills } = setup(ALL_DIRS);
  write(asHome(home, '.codex', 'AGENTS.md'), '# my codex rules\n\nBe kind.\n');
  write(asHome(home, '.cursor', 'hooks.json'), `${JSON.stringify({ version: 1, hooks: { stop: [{ command: 'my-own-stop.sh' }] } }, null, 2)}\n`);
  write(asHome(home, '.claude', 'settings.json'), `${JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo user' }] }] } }, null, 2)}\n`);
  write(asHome(home, '.gemini', 'settings.json'), `${JSON.stringify({ theme: 'dark' }, null, 2)}\n`);
  write(asHome(home, '.agents', 'skills', 'my-skill', 'SKILL.md'), 'mine');
  const before = snapshot(home);

  const agents = pickAgents(['cursor', 'claude', 'codex', 'gemini', 'antigravity', 'opencode', 'copilot']);
  const installed = await apply(planInstall({ agents, skills, hooks: true, addPath: false }));
  assert.ok(!hasErrors(installed));
  assert.notDeepEqual(snapshot(home), before);

  const removed = await apply(planUninstall());
  assert.ok(!hasErrors(removed), JSON.stringify(removed.filter((r) => r.action === 'error')));
  assert.deepEqual(snapshot(home), before);
});

test('uninstall deletes a hooks file that only held aca entries', async () => {
  const { home, skills } = setup(['.cursor', '.codex']);
  await apply(planInstall({ agents: pickAgents(['cursor', 'codex']), skills, hooks: true, addPath: false }));
  assert.ok(fs.existsSync(asHome(home, '.cursor', 'hooks.json')));
  await apply(planUninstall());
  assert.equal(fs.existsSync(asHome(home, '.cursor', 'hooks.json')), false);
  assert.equal(fs.existsSync(asHome(home, '.codex', 'hooks.json')), false);
  assert.equal(fs.existsSync(asHome(home, '.aca', 'runtime')), false);
  assert.equal(readState(), null);
});

test('uninstall keeps a standards file the user edited', async () => {
  const { home, skills } = setup(['.codex']);
  await apply(planInstall({ agents: pickAgents(['codex']), skills, addPath: false }));
  const file = asHome(home, '.aca', 'standards.md');
  fs.appendFileSync(file, '- My own rule.\n');
  const results = await apply(planUninstall());
  assert.equal(results.find((r) => r.target === file).action, 'skip');
  assert.match(read(file), /My own rule/);
});

test('a hooks file that is not valid JSON is reported and left alone', async () => {
  const { home, skills } = setup(['.claude', '.cursor']);
  write(asHome(home, '.claude', 'settings.json'), '{ // comment\n "model": "x" }\n');
  const results = await apply(planInstall({ agents: pickAgents(['claude', 'cursor']), skills, hooks: true, addPath: false }));
  const bad = results.find((r) => r.action === 'error');
  assert.ok(bad && bad.target.endsWith('settings.json'));
  assert.match(bad.note, /Invalid JSON/);
  assert.equal(read(asHome(home, '.claude', 'settings.json')), '{ // comment\n "model": "x" }\n');
  assert.ok(fs.existsSync(asHome(home, '.cursor', 'hooks.json')), 'other agents still get wired');
});

test('a runtime folder that aca did not create is never replaced', async () => {
  const { home, skills } = setup(['.codex']);
  write(asHome(home, '.aca', 'runtime', 'precious.txt'), 'mine');
  const results = await apply(planInstall({ agents: pickAgents(['codex']), skills, addPath: false }));
  const runtime = results.find((r) => r.target.endsWith('runtime'));
  assert.equal(runtime.action, 'skip');
  assert.equal(read(asHome(home, '.aca', 'runtime', 'precious.txt')), 'mine');
});

test('a stale runtime copy is refreshed and loses files that no longer ship', async () => {
  const { home, skills } = setup(['.codex']);
  const agents = pickAgents(['codex']);
  await apply(planInstall({ agents, skills, addPath: false }));
  const runtime = asHome(home, '.aca', 'runtime');
  write(path.join(runtime, 'src', 'old-file.js'), '// stale');
  const marker = path.join(runtime, '.aca-managed');
  fs.writeFileSync(marker, JSON.stringify({ version: '0.0.1', hash: 'old' }));
  const results = await apply(planInstall({ agents, skills, addPath: false }));
  assert.equal(results.find((r) => r.target === runtime).action, 'update');
  assert.equal(fs.existsSync(path.join(runtime, 'src', 'old-file.js')), false);
  assert.ok(fs.existsSync(path.join(runtime, 'src', 'cli', 'main.js')));
});

test('a skill folder that aca did not create is skipped', async () => {
  const { home, skills } = setup(['.codex']);
  write(asHome(home, '.agents', 'skills', 'aca-one', 'SKILL.md'), 'user wrote this');
  const results = await apply(planInstall({ agents: pickAgents(['codex']), skills, addPath: false }));
  const one = results.find((r) => r.target.endsWith('aca-one'));
  assert.equal(one.action, 'skip');
  assert.equal(read(asHome(home, '.agents', 'skills', 'aca-one', 'SKILL.md')), 'user wrote this');
});

test('standards: the user\'s edited copy wins over the template', () => {
  setup();
  assert.match(standardsText(), /Engineering standards/);
  write(path.join(process.env.ACA_HOME, 'standards.md'), '## My standards\n- Be brief.\n');
  assert.equal(standardsText(), '## My standards\n- Be brief.');
});

test('skillNames lists only aca-* folders, sorted', () => {
  const { skills } = setup();
  assert.deepEqual(skillNames(skills), ['aca-one', 'aca-two']);
  assert.deepEqual(skillNames(path.join(skills, 'missing')), []);
});

// ---- MCP wiring (the external tool is replaced by a fake runner) ----

function fakeRunner(code = 0, err = '') {
  const calls = [];
  const runner = async (command, args, opts) => {
    calls.push({ command, args, opts });
    return { code, out: '', err, ms: 1, timedOut: false };
  };
  return { runner, calls };
}

const SERVER = { name: 'context7', command: 'npx -y @upstash/context7-mcp@4.9.4' };

test('addMcpOp asks add-mcp for only the agents that lack the server', async () => {
  const { home } = setup(['.cursor', '.codex']);
  write(asHome(home, '.cursor', 'mcp.json'), '{"mcpServers":{"context7":{"command":"npx"}}}');
  write(asHome(home, '.codex', 'config.toml'), 'model = "x"\n');
  const agents = pickAgents(['cursor', 'codex']);
  const { runner, calls } = fakeRunner();
  const op = addMcpOp(SERVER, agents, { runner });
  assert.deepEqual(op.preview(), { action: 'run', note: 'add-mcp: codex' });

  const result = await op.apply({ backup: createBackup(path.join(process.env.ACA_HOME, 'backups')) });
  assert.equal(result.action, 'run');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, 'npx');
  assert.deepEqual(calls[0].args, ['-y', 'add-mcp@2.6.1', SERVER.command, '--name', 'context7', '-g', '-y', '-a', 'codex']);
});

test('addMcpOp previews "same" when every agent already has the server, and never runs the tool', async () => {
  const { home } = setup(['.cursor', '.codex']);
  write(asHome(home, '.cursor', 'mcp.json'), '{"mcpServers":{"context7":{}}}');
  write(asHome(home, '.codex', 'config.toml'), '[mcp_servers.context7]\ncommand = "npx"\n');
  const { runner, calls } = fakeRunner();
  const op = addMcpOp(SERVER, pickAgents(['cursor', 'codex']), { runner });
  assert.equal(op.preview().action, 'same');
  assert.equal((await op.apply({ backup: createBackup(path.join(process.env.ACA_HOME, 'backups')) })).action, 'same');
  assert.equal(calls.length, 0);
});

test('addMcpOp backs up each config before the tool runs and reports tool failures', async () => {
  const { home } = setup(['.cursor']);
  write(asHome(home, '.cursor', 'mcp.json'), '{"mcpServers":{}}');
  const { runner } = fakeRunner(1, 'network unreachable\n');
  const backup = createBackup(path.join(process.env.ACA_HOME, 'backups'));
  const op = addMcpOp(SERVER, pickAgents(['cursor']), { runner });
  await assert.rejects(() => op.apply({ backup }), /add-mcp add failed \(exit 1\): network unreachable/);
  assert.equal(backup.count(), 1, 'config saved before the attempt');
});

test('addMcpOp skips cleanly when no selected agent supports MCP', () => {
  setup();
  const op = addMcpOp(SERVER, []);
  assert.equal(op.preview().action, 'skip');
});

test('removeMcpOp targets only agents that have the server', async () => {
  const { home } = setup(['.cursor', '.codex']);
  write(asHome(home, '.codex', 'config.toml'), '[mcp_servers.context7]\ncommand = "npx"\n');
  const agents = pickAgents(['cursor', 'codex']);
  const { runner, calls } = fakeRunner();
  const op = removeMcpOp('context7', agents, { runner });
  assert.deepEqual(op.preview(), { action: 'remove', note: 'codex' });
  await op.apply({ backup: createBackup(path.join(process.env.ACA_HOME, 'backups')) });
  assert.deepEqual(calls[0].args, ['-y', 'add-mcp@2.6.1', 'remove', 'context7', '-g', '-y', '-a', 'codex']);
});

test('hasServer recognises JSON and TOML layouts', () => {
  const { home } = setup(['.cursor', '.codex']);
  const [cursor, codex] = pickAgents(['cursor', 'codex']);
  assert.equal(hasServer(cursor, 'context7'), false);
  write(asHome(home, '.cursor', 'mcp.json'), '{"mcpServers":{"context7":{}}}');
  write(asHome(home, '.codex', 'config.toml'), '[mcp_servers."context7"]\n');
  assert.equal(hasServer(cursor, 'context7'), true);
  assert.equal(hasServer(codex, 'context7'), true);
  assert.equal(hasServer(codex, 'other'), false);
});

test('install state records MCP servers so uninstall can remove them', async () => {
  const { home, skills } = setup(['.codex']);
  write(asHome(home, '.codex', 'config.toml'), '');
  const { runner } = fakeRunner();
  const agents = pickAgents(['codex']);
  await apply(planInstall({ agents, skills, addPath: false, servers: [{ server: SERVER }], runner }));
  assert.deepEqual(readState().mcp, ['context7']);
  write(asHome(home, '.codex', 'config.toml'), '[mcp_servers.context7]\ncommand = "npx"\n');
  const calls = [];
  const plan = planUninstall({ runner: async (c, a) => (calls.push([c, ...a]), { code: 0, out: '', err: '' }) });
  await apply(plan);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('remove') && calls[0].includes('context7'));
});
