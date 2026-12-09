// The compact hook (Claude Code PreCompact) and the start that follows a compaction.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useSandbox, write, makeRepo, cli, sandboxEnv, tempDir } from './support.js';
import { runHook } from '../src/hooks/runtime.js';
import { buildBrief } from '../src/hooks/brief.js';
import { normalizeConfig, saveConfig } from '../src/project/config.js';
import { trustProject } from '../src/gate/trust.js';
import { readState, writeState } from '../src/gate/state.js';
import { readJournal } from '../src/memory/journal.js';

/** A git project whose test command fails while `fail.flag` exists. */
function project({ trusted = true } = {}) {
  useSandbox();
  const root = makeRepo({
    'README.md': '# demo\n',
    'check.js': "process.exit(require('fs').existsSync('fail.flag') ? 1 : 0)\n",
    'src.js': 'export const a = 1;\n',
  });
  const cfg = normalizeConfig({ project: { name: 'demo', kind: 'brownfield' }, commands: { test: 'node check.js' }, gate: { run: ['test'], maxRetries: 3 } });
  saveConfig(root, cfg);
  if (trusted) trustProject(root, cfg);
  return { root, cfg };
}

const hook = (root, event, payload = {}) => runHook({ agent: 'claude', event, payload: { cwd: root, session_id: 'chat-1', ...payload }, env: {}, cwd: root });
const edit = (root, n) => write(path.join(root, 'src.js'), `export const a = ${n};\n`);
const context = (out) => out.hookSpecificOutput?.additionalContext ?? '';

test('compact saves a checkpoint of the changed files and never blocks', async () => {
  const { root } = project();
  await hook(root, 'start', { source: 'startup' });
  edit(root, 2);
  assert.deepEqual(await hook(root, 'compact', { trigger: 'auto' }), {});
  const cp = readState(root, 'checkpoint');
  assert.equal(cp.trigger, 'auto');
  assert.ok(cp.files.includes('src.js'));
  assert.ok(!cp.files.some((f) => f.startsWith('.aca/state/')), 'aca\'s own state is not listed');
  assert.equal(readJournal(root, 5).at(-1).kind, 'compact');
});

test('the start after a compaction shows the checkpoint and keeps the gate baseline', async () => {
  const { root } = project();
  await hook(root, 'start', { source: 'startup' });
  const baseline = readState(root, 'session').lastStop;
  edit(root, 2);
  await hook(root, 'compact', { trigger: 'auto' });
  const brief = context(await hook(root, 'start', { source: 'compact' }));
  assert.match(brief, /Chat compacted \(auto, just now\)\. Uncommitted changes then: [^\n]*src\.js/);
  assert.equal(readState(root, 'session').lastStop, baseline, 'an edit made before the compaction is still unchecked');

  write(path.join(root, 'fail.flag'), '1');
  const out = await hook(root, 'stop');
  assert.equal(out.decision, 'block', 'the pre-compaction edit is gated');
});

test('a fresh start resets the baseline and shows no checkpoint', async () => {
  const { root } = project();
  await hook(root, 'start', { source: 'startup' });
  edit(root, 2);
  await hook(root, 'compact', { trigger: 'manual' });
  const brief = context(await hook(root, 'start', { source: 'startup' }));
  assert.doesNotMatch(brief, /compacted/);
  assert.equal(await hook(root, 'stop').decision, undefined, 'nothing changed since this start');
});

test('another chat\'s checkpoint, or an old one, is not shown', async () => {
  const { root, cfg } = project();
  writeState(root, 'checkpoint', { at: new Date().toISOString(), agent: 'claude', trigger: 'auto', session: 'other-chat', files: ['x.js'] });
  assert.doesNotMatch(context(await hook(root, 'start', { source: 'compact' })), /compacted/);
  writeState(root, 'checkpoint', { at: '2020-01-01T00:00:00Z', agent: 'claude', trigger: 'auto', session: 'chat-1', files: ['x.js'] });
  assert.doesNotMatch(context(await hook(root, 'start', { source: 'compact' })), /compacted/);
  assert.match(buildBrief(root, cfg, { checkpoint: { at: new Date().toISOString(), trigger: '', files: [] } }), /no uncommitted changes then/);
});

test('compact in an untrusted repo writes nothing', async () => {
  const { root } = project({ trusted: false });
  assert.deepEqual(await hook(root, 'compact', { trigger: 'auto' }), {});
  assert.equal(readState(root, 'checkpoint'), null);
});

test('aca hook claude compact prints one JSON object and exits 0, even outside a project', () => {
  const env = sandboxEnv(tempDir('aca-home-'));
  const r = cli(['hook', 'claude', 'compact'], { cwd: tempDir('aca-else-'), env, input: '{"hook_event_name":"PreCompact","trigger":"auto"}' });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out), {});
});
