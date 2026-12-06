import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { detectProject } from '../src/project/detect.js';
import { buildMap } from '../src/project/map.js';
import { countTokens } from '../src/core/tokens.js';
import { tempDir, write } from './support.js';

const pkg = (obj) => JSON.stringify({ name: 'demo', ...obj });

function nodeProject(extra = {}, files = {}) {
  const dir = tempDir();
  write(path.join(dir, 'package.json'), pkg({ scripts: { test: 'vitest', lint: 'eslint .', build: 'tsc' }, ...extra }));
  write(path.join(dir, 'src', 'index.js'), 'export {}');
  for (const [f, text] of Object.entries(files)) write(path.join(dir, f), text);
  return dir;
}

test('node project: npm commands come from package.json scripts', () => {
  const d = detectProject(nodeProject({ dependencies: { left: '1' } }, { 'package-lock.json': '{}' }));
  assert.equal(d.kind, 'brownfield');
  assert.equal(d.pm, 'npm');
  assert.equal(d.name, 'demo');
  assert.deepEqual([d.commands.test, d.commands.lint, d.commands.build], ['npm test', 'npm run lint', 'npm run build']);
  assert.equal(d.commands.typecheck, null);
  assert.equal(d.needsInstall, true);
});

test('the default npm placeholder test script is not a test command', () => {
  const d = detectProject(nodeProject({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }));
  assert.equal(d.commands.test, null);
});

test('package manager follows the lockfile', () => {
  const d = detectProject(nodeProject({}, { 'pnpm-lock.yaml': '' }));
  assert.equal(d.pm, 'pnpm');
  assert.deepEqual([d.commands.test, d.commands.lint], ['pnpm test', 'pnpm run lint']);
  assert.equal(detectProject(nodeProject({}, { 'yarn.lock': '' })).commands.lint, 'yarn lint');
});

test('typescript without a typecheck script falls back to tsc --noEmit', () => {
  const d = detectProject(nodeProject({ devDependencies: { typescript: '5' } }, { 'tsconfig.json': '{}' }));
  assert.equal(d.commands.typecheck, 'npx tsc --noEmit');
});

test('python project: uv + pytest + ruff + mypy', () => {
  const dir = tempDir();
  write(path.join(dir, 'pyproject.toml'), '[project]\nname = "svc"\n[tool.ruff]\n[tool.mypy]\n');
  write(path.join(dir, 'uv.lock'), '');
  write(path.join(dir, 'tests', 'test_a.py'), 'def test_a(): pass');
  write(path.join(dir, 'svc', 'main.py'), 'x = 1');
  const d = detectProject(dir);
  assert.equal(d.pm, 'uv');
  assert.equal(d.name, 'svc');
  assert.deepEqual([d.commands.test, d.commands.lint, d.commands.typecheck], ['uv run pytest -q', 'uv run ruff check .', 'uv run mypy .']);
  assert.equal(d.hasTests, true);
});

test('go and rust use their toolchain defaults', () => {
  const go = tempDir();
  write(path.join(go, 'go.mod'), 'module example.com/acme/tool\n');
  write(path.join(go, 'main.go'), 'package main');
  const g = detectProject(go);
  assert.equal(g.name, 'tool');
  assert.equal(g.commands.test, 'go test ./...');
  const rs = tempDir();
  write(path.join(rs, 'Cargo.toml'), '[package]\nname = "crate1"\n');
  write(path.join(rs, 'src', 'main.rs'), 'fn main() {}');
  assert.equal(detectProject(rs).commands.lint, 'cargo clippy -- -D warnings');
});

test('an empty folder is greenfield with no commands', () => {
  const dir = tempDir();
  write(path.join(dir, 'README.md'), '# hi');
  const d = detectProject(dir);
  assert.equal(d.kind, 'greenfield');
  assert.deepEqual(Object.values(d.commands).filter(Boolean), []);
});

test('Makefile targets are a fallback when no stack is found', () => {
  const dir = tempDir();
  write(path.join(dir, 'Makefile'), 'test:\n\techo ok\nlint:\n\techo ok\n');
  write(path.join(dir, 'a.c'), 'int main(){}');
  const d = detectProject(dir);
  assert.deepEqual([d.commands.test, d.commands.lint], ['make test', 'make lint']);
});

test('monorepo, CI and existing agent files are reported', () => {
  const dir = nodeProject({ workspaces: ['packages/*'] }, {
    '.github/workflows/ci.yml': 'name: ci',
    'AGENTS.md': '# a',
    '.cursor/rules/style.mdc': 'x',
  });
  const d = detectProject(dir);
  assert.equal(d.monorepo, true);
  assert.deepEqual(d.ci, ['.github/workflows/ci.yml']);
  assert.equal(d.agentFiles.agents, true);
  assert.equal(d.agentFiles.cursorRules, 1);
});

test('map is compact, includes the essentials, and respects the token cap', () => {
  const dir = nodeProject({ dependencies: { express: '4' } }, { 'package-lock.json': '{}', 'docs/guide.md': '#', 'test/a.test.js': 'x' });
  const text = buildMap(dir, { maxTokens: 800 });
  assert.match(text, /^demo · brownfield · node \(npm\)/);
  assert.match(text, /entry: .*src\/index\.js/);
  assert.match(text, /commands: test=`npm test`/);
  assert.match(text, /deps: runtime express/);
  assert.match(text, /tests: present/);
  assert.ok(countTokens(text) <= 800);
  assert.ok(countTokens(buildMap(dir, { maxTokens: 30 })) < 80);
});
