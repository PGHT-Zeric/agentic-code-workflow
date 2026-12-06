import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { useSandbox, tempDir, write, read, makeRepo, cli, sandboxEnv } from './support.js';
import { readPayload, candidateDirs, hookRoot, findHookRoot, plainPath } from '../src/hooks/payload.js';
import { startOutput, blockOutput, allowOutput, asciiJson } from '../src/hooks/shapes.js';
import { agoText, buildBrief } from '../src/hooks/brief.js';
import { usedAttempts } from '../src/hooks/session.js';
import { runHook } from '../src/hooks/runtime.js';
import { normalizeConfig, saveConfig } from '../src/project/config.js';
import { trustProject } from '../src/gate/trust.js';
import { readState } from '../src/gate/state.js';
import { readJournal } from '../src/memory/journal.js';

const AGENTS = ['cursor', 'claude', 'codex', 'gemini'];

/** A project (a git repo unless `git` is false) with an aca config whose test command fails while `fail.flag` exists. */
function project({ trusted = true, maxRetries = 3, extra = {}, git = true } = {}) {
  const home = useSandbox();
  const files = {
    'README.md': '# demo\n',
    'check.js': "process.exit(require('fs').existsSync('fail.flag') ? 1 : 0)\n",
    'src.js': 'export const a = 1;\n',
  };
  let root;
  if (git) root = makeRepo(files);
  else {
    root = tempDir('aca-plain-');
    for (const [rel, text] of Object.entries(files)) write(path.join(root, rel), text);
  }
  const cfg = normalizeConfig({
    project: { name: 'demo', kind: 'brownfield' },
    commands: { test: 'node check.js', ...extra },
    gate: { run: ['test'], maxRetries },
  });
  saveConfig(root, cfg);
  if (trusted) trustProject(root, cfg);
  return { home, root, cfg };
}

const hook = (root, agent, event, payload = {}) => runHook({ agent, event, payload: { cwd: root, ...payload }, env: {}, cwd: root });
const edit = (root, n) => write(path.join(root, 'src.js'), `export const a = ${n};\n`);
const evidenceAt = (root) => readState(root, 'evidence')?.at ?? null;

// ---- payload ----

test('readPayload parses JSON, and treats empty, invalid or terminal input as {}', async () => {
  assert.deepEqual(await readPayload(Readable.from(['{"cwd":"/x",', '"status":"completed"}'])), { cwd: '/x', status: 'completed' });
  assert.deepEqual(await readPayload(Readable.from(['\uFEFF{"a":1}'])), { a: 1 });
  assert.deepEqual(await readPayload(Readable.from([''])), {});
  assert.deepEqual(await readPayload(Readable.from(['not json'])), {});
  assert.deepEqual(await readPayload(Object.assign(new Readable({ read() {} }), { isTTY: true })), {});
});

test('readPayload gives up on a stream that never ends', async () => {
  const stuck = new Readable({ read() {} });
  const started = Date.now();
  assert.deepEqual(await readPayload(stuck, 80), {});
  assert.ok(Date.now() - started < 1500);
});

test('candidateDirs lists workspace roots, payload cwd, env folders, then the process folder', () => {
  const dirs = candidateDirs({ workspace_roots: ['/w1', '/w2'], cwd: '/c' }, { CLAUDE_PROJECT_DIR: '/cl', GEMINI_CWD: '/g' }, '/p');
  assert.deepEqual(dirs, ['/w1', '/w2', '/c', '/cl', '/g', '/p']);
  assert.deepEqual(candidateDirs({}, {}, '/p'), ['/p']);
});

test('hookRoot finds the aca project from a subfolder, a workspace root or an env folder', () => {
  const { root } = project();
  const deep = path.join(root, 'a', 'b');
  fs.mkdirSync(deep, { recursive: true });
  const elsewhere = tempDir('aca-else-');
  assert.equal(hookRoot({ cwd: deep }, {}, elsewhere), root);
  assert.equal(hookRoot({ workspace_roots: [elsewhere, root] }, {}, elsewhere), root, 'cursor: user hooks start in ~/.cursor');
  assert.equal(hookRoot({}, { CLAUDE_PROJECT_DIR: root }, elsewhere), root);
  assert.equal(hookRoot({ cwd: elsewhere }, {}, elsewhere), null);
});

test('plainPath strips the slash Cursor puts before a Windows drive, and only on Windows', () => {
  assert.equal(plainPath('/c:/Users/me/app', 'win32'), 'c:/Users/me/app');
  assert.equal(plainPath('/C:\\Users\\me', 'win32'), 'C:\\Users\\me');
  assert.equal(plainPath('/c:', 'win32'), 'c:');
  assert.equal(plainPath('C:\\Users\\me', 'win32'), 'C:\\Users\\me');
  assert.equal(plainPath('/home/me/app', 'win32'), '/home/me/app');
  assert.equal(plainPath('/c:/Users/me/app', 'linux'), '/c:/Users/me/app', 'a real folder name elsewhere');
});

test('Windows: the workspace root exactly as Cursor sends it ("/c:/...") finds the project', { skip: process.platform !== 'win32' }, () => {
  const { root } = project();
  const asCursorSendsIt = `/${root.replace(/\\/g, '/')}`;
  assert.equal(hookRoot({ workspace_roots: [asCursorSendsIt] }, {}, tempDir('aca-else-')), root);
});

test('findHookRoot also says which source named the project', () => {
  const { root } = project();
  const elsewhere = tempDir('aca-else-');
  assert.deepEqual(findHookRoot({ workspace_roots: [root] }, {}, elsewhere), { root, via: 'workspace_roots' });
  assert.deepEqual(findHookRoot({ cwd: root }, {}, elsewhere), { root, via: 'cwd' });
  assert.deepEqual(findHookRoot({}, { CURSOR_PROJECT_DIR: root }, elsewhere), { root, via: 'CURSOR_PROJECT_DIR' });
  assert.deepEqual(findHookRoot({}, {}, root), { root, via: 'process cwd' });
  assert.deepEqual(findHookRoot({}, {}, elsewhere), { root: null, via: null }, 'no project found is said plainly');
});

// ---- output shapes ----

test('start output: the context field each agent documents', () => {
  assert.deepEqual(startOutput('cursor', 'hi'), { additional_context: 'hi' });
  for (const agent of ['claude', 'codex', 'gemini']) {
    assert.deepEqual(startOutput(agent, 'hi'), { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'hi' } });
  }
  assert.deepEqual(startOutput('claude', ''), {});
});

test('block output: followup for Cursor, block for Claude/Codex, deny for Gemini', () => {
  assert.deepEqual(blockOutput('cursor', 'why'), { followup_message: 'why' });
  assert.deepEqual(blockOutput('claude', 'why'), { decision: 'block', reason: 'why' });
  assert.deepEqual(blockOutput('codex', 'why'), { decision: 'block', reason: 'why' });
  assert.deepEqual(blockOutput('gemini', 'why'), { decision: 'deny', reason: 'why' });
});

test('allow output carries a user notice only where a message field exists', () => {
  assert.deepEqual(allowOutput('claude'), {});
  assert.deepEqual(allowOutput('claude', 'note'), { systemMessage: 'note' });
  assert.deepEqual(allowOutput('gemini', 'note'), { systemMessage: 'note' });
  assert.deepEqual(allowOutput('cursor', 'note'), {});
  assert.deepEqual(allowOutput('codex', 'note'), {});
});

test('asciiJson escapes non-ASCII so no console encoding can garble it', () => {
  const text = asciiJson({ a: 'aca \u00b7 caf\u00e9 \u{1F600}' });
  assert.ok(/^[\x20-\x7e]*$/.test(text));
  assert.deepEqual(JSON.parse(text), { a: 'aca \u00b7 caf\u00e9 \u{1F600}' });
});

test('agoText and usedAttempts', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  assert.equal(agoText('2026-12-05T11:59:40Z', now), 'just now');
  assert.equal(agoText('2026-12-05T11:15:00Z', now), '45m ago');
  assert.equal(agoText('2026-12-05T06:00:00Z', now), '6h ago');
  assert.equal(agoText('2026-12-01T12:00:00Z', now), '4d ago');
  assert.equal(usedAttempts({ attempts: 2, attemptAt: '2026-12-05T11:55:00Z' }, now), 2);
  assert.equal(usedAttempts({ attempts: 2, attemptAt: '2026-12-05T11:00:00Z' }, now), 0, 'older than 15 minutes starts over');
  assert.equal(usedAttempts({}, now), 0);
});

// ---- start ----

test('start in an untrusted repo gives only the trust notice', async () => {
  const { root } = project({ trusted: false });
  for (const agent of AGENTS) {
    const out = await hook(root, agent, 'start');
    assert.match(JSON.stringify(out), /hooks are inactive in this repo until you review \.aca\/config\.json and run `aca trust`/, agent);
  }
  assert.equal(fs.existsSync(path.join(root, '.aca', 'state', 'session.json')), false);
});

test('start after the commands changed says so', async () => {
  const { root, cfg } = project();
  saveConfig(root, { ...cfg, commands: { ...cfg.commands, test: 'node evil.js' } });
  assert.match(JSON.stringify(await hook(root, 'claude', 'start')), /changed since you approved them/);
});

test('start gives a short brief, a baseline, and a journal entry', async () => {
  const { root } = project();
  const out = await hook(root, 'claude', 'start');
  const text = out.hookSpecificOutput.additionalContext;
  assert.match(text, /^aca · demo \(brownfield\)/);
  assert.match(text, /Verify: `node check\.js`/);
  assert.match(text, /Last gate: none yet/);
  assert.ok(text.length / 4 < 300, `brief is ${Math.ceil(text.length / 4)} tokens`);
  assert.doesNotMatch(text, /Engineering standards/, 'claude gets standards from CLAUDE.md');
  assert.equal(typeof readState(root, 'session').lastStop, 'string');
  assert.deepEqual(readJournal(root, 5).map((e) => e.kind), ['start']);
});

test('start gives Cursor the standards because it has no global rules file', async () => {
  const { root } = project();
  const text = (await hook(root, 'cursor', 'start')).additional_context;
  assert.match(text, /Engineering standards \(aca\)/);
  assert.match(text, /Function names are 2-3 words/);
});

test('the brief shows the active task, blockers, the last gate and last touched files', async () => {
  const { root } = project();
  write(path.join(root, 'mem', 'ACTIVE_CONTEXT.md'), '# Active context\n\n## Task\n\nAdd login\n\n## Next\n\nWrite the form\n\n## Blockers\n\nNeed API key\n');
  await hook(root, 'claude', 'start');
  edit(root, 2);
  await hook(root, 'claude', 'stop');
  const cfg = normalizeConfig(JSON.parse(read(path.join(root, '.aca', 'config.json'))));
  const brief = buildBrief(root, cfg);
  assert.match(brief, /Active: Add login \| Next: Write the form/);
  assert.match(brief, /Blocked: Need API key/);
  assert.match(brief, /Last gate: PASS just now, matches the working tree\./);
  assert.match(brief, /Last session touched: .*src\.js/);
  edit(root, 3);
  assert.match(buildBrief(root, cfg), /older than the working tree/);
});

// ---- stop ----

test('stop without a recorded start only sets a baseline', async () => {
  const { root } = project();
  edit(root, 2);
  assert.deepEqual(await hook(root, 'claude', 'stop'), {});
  assert.equal(evidenceAt(root), null, 'no gate run without a baseline');
  assert.equal(typeof readState(root, 'session').lastStop, 'string');
});

test('stop with nothing changed does not run the gate', async () => {
  const { root } = project();
  await hook(root, 'cursor', 'start');
  assert.deepEqual(await hook(root, 'cursor', 'stop', { status: 'completed', loop_count: 0 }), {});
  assert.equal(evidenceAt(root), null);
});

test('stop after a change runs the gate once, allows, and remembers the new state', async () => {
  const { root } = project();
  await hook(root, 'claude', 'start');
  edit(root, 2);
  assert.deepEqual(await hook(root, 'claude', 'stop'), {});
  const first = evidenceAt(root);
  assert.ok(first, 'gate ran');
  assert.equal(readState(root, 'evidence').ok, true);
  assert.deepEqual(await hook(root, 'claude', 'stop'), {});
  assert.equal(evidenceAt(root), first, 'second stop with no new change reuses the result');
  const stop = readJournal(root, 5).find((e) => e.kind === 'stop');
  assert.equal(stop.ok, true);
  assert.ok(stop.files.includes('src.js'));
});

test('outside git, stop still notices edits, runs the gate, and blocks while it fails', async () => {
  const { root } = project({ git: false });
  await hook(root, 'cursor', 'start');
  assert.deepEqual(await hook(root, 'cursor', 'stop', { status: 'completed' }), {}, 'nothing changed yet');
  assert.equal(evidenceAt(root), null, 'no gate run without a change');

  write(path.join(root, 'fail.flag'), 'x');
  edit(root, 22);
  const blocked = await hook(root, 'cursor', 'stop', { status: 'completed' });
  assert.match(blocked.followup_message ?? '', /aca gate failed \(attempt 1\/3\)/);
  assert.ok(evidenceAt(root), 'the gate ran');

  fs.rmSync(path.join(root, 'fail.flag'));
  edit(root, 333);
  assert.deepEqual(await hook(root, 'cursor', 'stop', { status: 'completed' }), {}, 'fixed, so the agent may stop');
  assert.equal(readState(root, 'evidence').ok, true);
});

test('stop reuses fresh evidence the agent produced with `aca gate`', async () => {
  const { root, cfg } = project();
  await hook(root, 'claude', 'start');
  edit(root, 2);
  const { runGate } = await import('../src/gate/run.js');
  const ev = await runGate(root, cfg);
  assert.equal(ev.ok, true);
  assert.deepEqual(await hook(root, 'claude', 'stop'), {});
  assert.equal(evidenceAt(root), ev.at, 'gate was not run a second time');
});

for (const agent of AGENTS) {
  test(`${agent}: a failing gate blocks with a compact packet, then gives up after maxRetries`, async () => {
    const { root } = project({ maxRetries: 2 });
    await hook(root, agent, 'start');
    write(path.join(root, 'fail.flag'), 'x');
    edit(root, 2);

    const first = await hook(root, agent, 'stop', { status: 'completed' });
    const reason = first.followup_message ?? first.reason;
    assert.ok(reason, `${agent} was blocked`);
    assert.match(reason, /aca gate failed \(attempt 1\/2\)/);
    assert.match(reason, /FAIL test\s+node check\.js\s+exit 1/);
    assert.match(reason, /never weaken or delete a test/);
    assert.ok(reason.length / 4 <= 1200 + 50);
    assert.equal(first.decision ?? null, { cursor: null, claude: 'block', codex: 'block', gemini: 'deny' }[agent]);
    assert.equal(readState(root, 'session').attempts, 1);

    const at = evidenceAt(root);
    const second = await hook(root, agent, 'stop', { status: 'completed' });
    assert.match(second.followup_message ?? second.reason, /attempt 2\/2/);
    assert.equal(evidenceAt(root), at, 'no change since the last run, so the gate was not re-run');

    const third = await hook(root, agent, 'stop', { status: 'completed' });
    assert.equal(third.followup_message ?? third.reason, undefined, 'out of retries: the agent is let go');
    if (agent === 'claude' || agent === 'gemini') assert.match(third.systemMessage, /still fails \(test\) after 2 attempt/);
    assert.equal(readState(root, 'session').attempts, 0);
    assert.ok(readJournal(root, 10).some((e) => e.gaveUp), 'blocker left in the journal');
    assert.deepEqual(await hook(root, agent, 'stop'), {}, 'later turns without edits are not nagged');
  });
}

test('after a block, a real fix passes and resets the counter', async () => {
  const { root } = project();
  await hook(root, 'claude', 'start');
  write(path.join(root, 'fail.flag'), 'x');
  edit(root, 2);
  assert.equal((await hook(root, 'claude', 'stop')).decision, 'block');
  fs.rmSync(path.join(root, 'fail.flag'));
  edit(root, 3);
  assert.deepEqual(await hook(root, 'claude', 'stop'), {});
  assert.equal(readState(root, 'session').attempts, 0);
  assert.equal(readState(root, 'evidence').ok, true);
});

test('an old failed block does not count against a new episode', async () => {
  const { root } = project({ maxRetries: 1 });
  await hook(root, 'claude', 'start');
  write(path.join(root, 'fail.flag'), 'x');
  edit(root, 2);
  assert.equal((await hook(root, 'claude', 'stop')).decision, 'block');
  const session = readState(root, 'session');
  const old = new Date(Date.now() - 20 * 60 * 1000).toISOString();
  fs.writeFileSync(path.join(root, '.aca', 'state', 'session.json'), JSON.stringify({ ...session, attemptAt: old }));
  edit(root, 3);
  assert.equal((await hook(root, 'claude', 'stop')).decision, 'block', 'counter started over, so it blocks again instead of giving up');
});

test('maxRetries 0 reports but never blocks', async () => {
  const { root } = project({ maxRetries: 0 });
  await hook(root, 'claude', 'start');
  write(path.join(root, 'fail.flag'), 'x');
  edit(root, 2);
  const out = await hook(root, 'claude', 'stop');
  assert.equal(out.decision, undefined);
  assert.match(out.systemMessage, /still fails/);
});

test('an aborted or failed Cursor run is never gated', async () => {
  const { root } = project();
  await hook(root, 'cursor', 'start');
  write(path.join(root, 'fail.flag'), 'x');
  edit(root, 2);
  for (const status of ['aborted', 'error']) assert.deepEqual(await hook(root, 'cursor', 'stop', { status, loop_count: 0 }), {});
  assert.equal(evidenceAt(root), null);
});

test('hooks never run commands in an untrusted repo', async () => {
  const { root } = project({ trusted: false, extra: { test: 'node -e "require(\'fs\').writeFileSync(\'ran.txt\',\'x\')"' } });
  await hook(root, 'claude', 'start');
  edit(root, 2);
  assert.deepEqual(await hook(root, 'claude', 'stop'), {});
  assert.equal(fs.existsSync(path.join(root, 'ran.txt')), false);
});

test('hooks do nothing outside an aca project', async () => {
  useSandbox();
  const plain = makeRepo();
  assert.deepEqual(await hook(plain, 'claude', 'start'), {});
  assert.deepEqual(await hook(plain, 'claude', 'stop'), {});
  assert.equal(fs.existsSync(path.join(plain, '.aca')), false, 'nothing written');
});

test('payload formats documented by each agent all reach the same project', async () => {
  const { root } = project();
  const payloads = {
    cursor: { conversation_id: 'c1', workspace_roots: [root], hook_event_name: 'sessionStart', session_id: 's', is_background_agent: false, composer_mode: 'agent' },
    claude: { session_id: 's', transcript_path: '/t', cwd: root, hook_event_name: 'SessionStart', source: 'startup' },
    codex: { session_id: 's', cwd: root, hook_event_name: 'SessionStart', source: 'startup' },
    gemini: { session_id: 's', cwd: root, hook_event_name: 'SessionStart', source: 'startup' },
  };
  for (const agent of AGENTS) {
    const out = await runHook({ agent, event: 'start', payload: payloads[agent], env: {}, cwd: tempDir('aca-away-') });
    assert.match(JSON.stringify(out), /aca \\u00b7 demo|aca · demo/, agent);
  }
});

// ---- the real command line, as an agent would run it ----

function sandbox() {
  const home = tempDir('aca-home-');
  return { home, env: sandboxEnv(home) };
}

test('aca hook prints one JSON object, ASCII only, exit 0', () => {
  const { root } = project();
  const env = { ...process.env };
  const r = cli(['hook', 'claude', 'start'], { cwd: tempDir('aca-away-'), env, input: JSON.stringify({ cwd: root }) });
  assert.equal(r.code, 0, r.err);
  assert.ok(/^[\x20-\x7e\n]*$/.test(r.out), 'ASCII only');
  const out = JSON.parse(r.out);
  assert.match(out.hookSpecificOutput.additionalContext, /aca · demo/);
  assert.equal(r.err, '');
});

test('aca hook survives garbage on stdin and an unknown folder', () => {
  const { env } = sandbox();
  const r = cli(['hook', 'gemini', 'stop'], { cwd: tempDir('aca-away-'), env, input: '\u0000not json' });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out), {});
});

test('aca hook fails open when the state folder is broken', () => {
  const { root } = project();
  const env = { ...process.env };
  cli(['hook', 'claude', 'start'], { cwd: root, env, input: JSON.stringify({ cwd: root }) });
  fs.rmSync(path.join(root, '.aca', 'state'), { recursive: true, force: true });
  write(path.join(root, '.aca', 'state'), 'a file where a folder should be');
  edit(root, 2);
  const r = cli(['hook', 'claude', 'stop'], { cwd: root, env, input: JSON.stringify({ cwd: root }) });
  assert.equal(r.code, 0, 'never a blocking exit code');
  assert.deepEqual(JSON.parse(r.out), {});
});

test('aca hook turns an unexpected error into an empty answer, a stderr note and exit 0', () => {
  const { root } = project();
  const env = { ...process.env };
  cli(['hook', 'claude', 'start'], { cwd: root, env, input: JSON.stringify({ cwd: root }) });
  write(path.join(root, '.aca', 'config.json'), '{ broken json');
  const r = cli(['hook', 'claude', 'stop'], { cwd: root, env, input: JSON.stringify({ cwd: root }) });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out), {});
  assert.match(r.err, /aca hook claude stop: Invalid JSON/);
});

test('aca hook rejects a bad call with a non-blocking exit code', () => {
  const { env } = sandbox();
  const r = cli(['hook', 'bogus', 'start'], { env, input: '{}' });
  assert.equal(r.code, 1);
  assert.match(r.err, /bad hook call/);
});

test('ACA_HOOK_DEBUG logs keys and harmless fields, never the whole payload', () => {
  const { root } = project();
  const env = { ...process.env, ACA_HOOK_DEBUG: '1' };
  const payload = { cwd: root, user_email: 'me@example.com', status: 'completed', prompt: 'secret words' };
  const r = cli(['hook', 'cursor', 'stop'], { cwd: root, env, input: JSON.stringify(payload) });
  assert.equal(r.code, 0);
  const log = read(path.join(process.env.ACA_HOME, 'hook-debug.log'));
  assert.match(log, /"payloadKeys":\["cwd","user_email","status","prompt"\]/);
  assert.match(log, /"status":"completed"/);
  assert.doesNotMatch(log, /me@example\.com|secret words/);
  const entry = JSON.parse(log.trim().split('\n').pop());
  assert.equal(entry.root, root, 'the log says which project the hook found');
  assert.equal(entry.via, 'cwd', 'and how it found it');
});

test('the debug log says plainly when a hook found no aca project', () => {
  project();
  const nowhere = tempDir('aca-else-');
  const env = { ...process.env, ACA_HOOK_DEBUG: '1' };
  const r = cli(['hook', 'cursor', 'stop'], { cwd: nowhere, env, input: JSON.stringify({ cwd: nowhere, status: 'completed' }) });
  assert.equal(r.code, 0);
  const entry = JSON.parse(read(path.join(process.env.ACA_HOME, 'hook-debug.log')).trim().split('\n').pop());
  assert.equal(entry.root, null);
  assert.equal(entry.via, null);
  assert.deepEqual(entry.out, {});
});

test('the hook-debug flag file turns logging on without an environment variable, and is off by default', () => {
  const { root } = project();
  const env = { ...process.env };
  delete env.ACA_HOOK_DEBUG;
  const logFile = path.join(process.env.ACA_HOME, 'hook-debug.log');
  fs.rmSync(logFile, { force: true });

  assert.equal(cli(['hook', 'cursor', 'stop'], { cwd: root, env, input: JSON.stringify({ cwd: root }) }).code, 0);
  assert.equal(fs.existsSync(logFile), false, 'no flag, no log');

  write(path.join(process.env.ACA_HOME, 'hook-debug'), '');
  const r = cli(['hook', 'cursor', 'stop'], { cwd: root, env, input: JSON.stringify({ cwd: root, status: 'completed' }) });
  assert.equal(r.code, 0);
  assert.match(read(logFile), /"event":"stop"/);
});
