import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { likelyFiles, searchTerms } from '../src/context/likely.js';
import { buildCtx } from '../src/context/ctx.js';
import { countTokens } from '../src/core/tokens.js';
import { tempDir, write, makeRepo, git, cli, sandboxEnv } from './support.js';

const FILES = {
  'src/auth/login.js': 'export function login(user) {\n  return issueToken(user);\n}\n',
  'src/auth/token.js': 'export function issueToken(user) { return "t"; }\n',
  'src/db/connect.js': 'export function connect() { return database; }\n',
  'README.md': '# demo\nauth docs\n',
  'test/auth.test.js': 'import { login } from "../src/auth/login.js";\n',
  'package-lock.json': '{"login": 1}',
};

test('searchTerms keeps meaningful words, longest first, capped', () => {
  assert.deepEqual(searchTerms('Fix the loginHandler bug in auth'), ['handler', 'login', 'auth', 'fix', 'bug']);
  assert.deepEqual(searchTerms('a an the'), []);
});

test('likelyFiles ranks path and content matches; lock files never appear', () => {
  const repo = makeRepo(FILES);
  const res = likelyFiles(repo, 'fix login token bug');
  assert.equal(res[0].file, 'src/auth/login.js');
  assert.ok(res.slice(0, 3).some((r) => r.file === 'src/auth/token.js'));
  assert.ok(!res.some((r) => r.file === 'package-lock.json'));
  assert.match(res[0].why, /path~login/);
  assert.deepEqual(likelyFiles(repo, 'the and'), []);
});

test('working-tree changes are flagged and boosted', () => {
  const repo = makeRepo(FILES);
  write(path.join(repo, 'src/db/connect.js'), 'export function connect() { return database + 1; }\n');
  const res = likelyFiles(repo, 'database connect');
  assert.equal(res[0].file, 'src/db/connect.js');
  assert.match(res[0].why, /modified/);
});

test('works outside git by scanning files', () => {
  const dir = tempDir();
  for (const [f, text] of Object.entries(FILES)) write(path.join(dir, f), text);
  assert.equal(likelyFiles(dir, 'login').at(0).file, 'src/auth/login.js');
});

function initialized() {
  const repo = makeRepo(FILES);
  const env = sandboxEnv(tempDir());
  assert.equal(cli(['init', '--apply'], { cwd: repo, env }).code, 0);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'aca');
  return { repo, env };
}

test('buildCtx combines memory hits, likely files and verify commands within the cap', () => {
  const { repo, env } = initialized();
  assert.equal(cli(['mem', 'add', 'gotcha', 'Login token expiry', '--body', 'Tokens expire after 15 minutes; refresh in login.js.'], { cwd: repo, env }).code, 0);
  const { text, data } = buildCtx(repo, 'fix login token expiry');
  assert.match(text, /^ctx · "fix login token expiry"/);
  assert.match(text, /mem\/GOTCHAS\.md#login-token-expiry/);
  assert.match(text, /src\/auth\/login\.js/);
  assert.match(text, /Verify:/);
  assert.ok(countTokens(text) <= 600);
  assert.equal(data.memory[0].type, 'gotcha');
  assert.ok(buildCtx(repo, 'login', { maxTokens: 40 }).data.tokens < 80);
});

test('buildCtx without a task shows a memory summary; without config it explains', () => {
  const { repo } = initialized();
  assert.match(buildCtx(repo, '').text, /Memory: \d+ sections/);
  assert.throws(() => buildCtx(tempDir(), 'x'), /aca init/);
});

test('CLI mem and ctx round trip (stdin body, json output, handoff)', () => {
  const { repo, env } = initialized();
  const add = cli(['mem', 'add', 'decision', 'Use Postgres', '--body', '-'], { cwd: repo, env, input: 'Because of JSONB and ops familiarity.' });
  assert.equal(add.code, 0, add.err);
  const found = JSON.parse(cli(['mem', 'search', 'postgres jsonb', '--json'], { cwd: repo, env }).out);
  assert.equal(found[0].type, 'decision');
  const shown = cli(['mem', 'show', found[0].id], { cwd: repo, env });
  assert.match(shown.out, /JSONB and ops/);
  assert.match(cli(['mem', 'list'], { cwd: repo, env }).out, /Use Postgres/);
  assert.equal(cli(['mem', 'handoff', '--task', 'Add login', '--next', 'tests', '--files'], { cwd: repo, env }).code, 0);
  const ctx = JSON.parse(cli(['ctx', 'login', '--json'], { cwd: repo, env }).out);
  assert.equal(ctx.active.task, 'Add login');
  assert.equal(cli(['mem', 'add', 'gotcha', 'x'], { cwd: repo, env }).code, 2);
  assert.equal(cli(['mem', 'nope'], { cwd: repo, env }).code, 2);
  assert.equal(cli(['ctx', 'x'], { cwd: tempDir(), env }).code, 2);
});
