import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { useSandbox, makeRepo, cli, sandboxEnv } from './support.js';
import { normalizeConfig, saveConfig } from '../src/project/config.js';
import { trustProject } from '../src/gate/trust.js';
import { buildBrief } from '../src/hooks/brief.js';
import { buildCtx } from '../src/context/ctx.js';
import { runHook } from '../src/hooks/runtime.js';
import { addTask } from '../src/tasks/store.js';
import { countTokens } from '../src/core/tokens.js';

function project() {
  const home = useSandbox();
  const root = makeRepo({ 'README.md': '# demo\n', 'check.js': 'process.exit(0)\n' });
  const cfg = normalizeConfig({ project: { name: 'demo', kind: 'brownfield' }, commands: { test: 'node check.js' }, gate: { run: ['test'] } });
  saveConfig(root, cfg);
  trustProject(root, cfg);
  return { home, root, cfg };
}

test('the session brief says nothing about tasks until one is open', () => {
  const { root, cfg } = project();
  assert.doesNotMatch(buildBrief(root, cfg, { session: '4f2a91c0' }), /Tasks:/);
  addTask(root, { title: 'Fix the login redirect', priority: 'high' });
  addTask(root, { title: 'Tidy the README', priority: 'low' });
  const brief = buildBrief(root, cfg, { session: '4f2a91c0' });
  assert.match(brief, /^Tasks: 1 high, 1 low open\. Top: T-001 \[high\] Fix the login redirect\. Your session id: 4f2a91c0$/m);
  assert.ok(countTokens(brief) < 300, 'the brief stays inside its budget');
});

test('without a session id (aca ctx, or an agent that sent none) the line has no id', () => {
  const { root, cfg } = project();
  addTask(root, { title: 'Only task' });
  assert.match(buildBrief(root, cfg), /^Tasks: 1 medium open\. Top: T-001 \[medium\] Only task$/m);
});

test('the start hook gives each chat its own session id in the brief', async () => {
  const { root } = project();
  addTask(root, { title: 'Ship it', priority: 'high' });
  const out = await runHook({ agent: 'cursor', event: 'start', payload: { cwd: root, conversation_id: '4f2a91c0-1111-2222-3333-444455556666', session_id: '4f2a91c0-1111-2222-3333-444455556666' }, env: {}, cwd: root });
  assert.match(out.additional_context, /Your session id: 4f2a91c0\b/);
  const claude = await runHook({ agent: 'claude', event: 'start', payload: { cwd: root, session_id: 'ABCDEF12-aaaa' }, env: {}, cwd: root });
  assert.match(claude.hookSpecificOutput.additionalContext, /Your session id: abcdef12\b/);
});

test('aca ctx lists the top task and puts the summary in --json', () => {
  const { root } = project();
  addTask(root, { title: 'Urgent bug', priority: 'high' });
  const text = buildCtx(root, 'urgent bug').text;
  assert.match(text, /^Tasks: 1 high open\. Top: T-001 \[high\] Urgent bug$/m);
  const r = cli(['ctx', 'urgent', '--json'], { cwd: root, env: sandboxEnv(path.join(root, '..')) });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out).tasks, { open: 1, counts: { high: 1, medium: 0, low: 0 }, top: { id: 'T-001', title: 'Urgent bug', priority: 'high' } });
});
