import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createBackup } from '../src/core/backup.js';
import { runPlan } from '../src/core/plan.js';
import { planInit, renderBlock } from '../src/project/init.js';
import { renderCi } from '../src/project/ci.js';
import { detectProject } from '../src/project/detect.js';
import { defaultConfig } from '../src/project/config.js';
import { tempDir, write, read, cli, sandboxEnv } from './support.js';

const apply = async (plan) => runPlan(plan.ops, { backup: createBackup(path.join(tempDir(), 'bk')) });
const actions = (results) => results.map((r) => r.action);

function brownfield() {
  const dir = tempDir();
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'shop', scripts: { test: 'jest', lint: 'eslint .' } }));
  write(path.join(dir, 'src', 'app.js'), 'x');
  write(path.join(dir, 'package-lock.json'), '{}');
  return dir;
}

test('greenfield init creates the full skeleton and is idempotent', async () => {
  const dir = tempDir();
  const first = await apply(planInit(dir));
  assert.ok(actions(first).every((a) => a === 'create'), JSON.stringify(first));
  for (const f of ['.aca/config.json', '.aca/.gitignore', 'AGENTS.md', 'CLAUDE.md', 'mem/ACTIVE_CONTEXT.md', 'mem/GOTCHAS.md', 'mem/KEY_DECISIONS.md', 'docs/PLAN.md', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md']) {
    assert.ok(fs.existsSync(path.join(dir, f)), `${f} missing`);
  }
  assert.match(read(path.join(dir, 'AGENTS.md')), /^# .+\n\n<!-- aca:begin project -->/);
  assert.equal(read(path.join(dir, 'CLAUDE.md')).includes('@AGENTS.md'), true);
  const second = await apply(planInit(dir));
  assert.ok(actions(second).every((a) => a === 'same'), JSON.stringify(second));
});

test('brownfield init keeps existing content byte-for-byte outside aca blocks', async () => {
  const dir = brownfield();
  const agents = '# Shop\n\nUse tabs. Never touch legacy/.\n';
  const claude = '# Claude notes\n\nspecial rule\n';
  write(path.join(dir, 'AGENTS.md'), agents);
  write(path.join(dir, 'CLAUDE.md'), claude);
  write(path.join(dir, 'mem', 'GOTCHAS.md'), '# my gotchas\n');
  await apply(planInit(dir));
  assert.ok(read(path.join(dir, 'AGENTS.md')).startsWith(agents));
  assert.ok(read(path.join(dir, 'CLAUDE.md')).startsWith(claude));
  assert.equal(read(path.join(dir, 'mem', 'GOTCHAS.md')), '# my gotchas\n');
  assert.equal(fs.existsSync(path.join(dir, 'docs', 'PLAN.md')), false, 'no doc skeletons on existing code');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.aca', 'AGENTS.md', 'CLAUDE.md', 'mem', 'package-lock.json', 'package.json', 'src']);
});

test('the AGENTS.md block lists only detected commands and stays small', () => {
  const cfg = defaultConfig({ name: 'x', kind: 'brownfield', commands: { test: 'npm test', lint: null, typecheck: null, build: null, dev: null } });
  const block = renderBlock(cfg);
  assert.match(block, /- test: `npm test`/);
  assert.doesNotMatch(block, /- lint:/);
  assert.ok(block.length < 700);
  const none = renderBlock(defaultConfig({ name: 'x', kind: 'greenfield', commands: {} }));
  assert.match(none, /None detected/);
});

test('a package with no dependencies does not ask for an install', () => {
  const dir = tempDir();
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: { test: 'node --test' } }));
  write(path.join(dir, 'a.js'), 'x');
  assert.doesNotMatch(planInit(dir).notes.join('\n'), /not installed/);
});

test('notes flag missing tests, missing install and existing CI', () => {
  const dir = brownfield();
  write(path.join(dir, 'package.json'), JSON.stringify({ name: 'x', scripts: {}, dependencies: { left: '1' } }));
  write(path.join(dir, '.github', 'workflows', 'ci.yml'), 'name: ci');
  const notes = planInit(dir).notes.join('\n');
  assert.match(notes, /No test command/);
  assert.match(notes, /not installed/);
  assert.match(notes, /CI already present/);
});

test('ci workflow follows the stack and configured commands', () => {
  const dir = brownfield();
  const d = detectProject(dir);
  const text = renderCi(dir, d, defaultConfig(d));
  assert.match(text, /actions\/checkout@v7/);
  assert.match(text, /actions\/setup-node@v7[\s\S]*cache: npm/);
  assert.match(text, /- run: npm ci/);
  assert.match(text, /- name: lint\n {8}run: npm run lint/);
  assert.match(text, /- name: test\n {8}run: npm test/);
  assert.doesNotMatch(text, /@@/);
  assert.match(text, /\$\{\{ github\.ref \}\}/);
});

test('ci workflow keeps every generated line inside the job\'s steps list', () => {
  const dir = brownfield();
  const d = detectProject(dir);
  const text = renderCi(dir, d, defaultConfig(d));
  const steps = text.split('\n    steps:\n')[1];
  assert.match(steps, /^ {6}- uses: actions\/checkout@v7\n {6}- uses: actions\/setup-node@v7/, 'checkout first, then the stack setup');
  assert.ok(steps.trimEnd().split('\n').every((line) => line.startsWith('      ')), `a line left the steps list:\n${steps}`);
  assert.ok(text.endsWith('\n') && !text.endsWith('\n\n'), 'one final newline');
});

test('ci workflow writes commands exactly as configured, even with $ patterns', () => {
  const dir = brownfield();
  const d = detectProject(dir);
  const cfg = defaultConfig(d);
  cfg.commands.test = 'echo $$ and $& and $1';
  assert.match(renderCi(dir, d, cfg), /- name: test\n {8}run: echo \$\$ and \$& and \$1\n/);
});

test('release-please type follows the detected stack and falls back to simple', async () => {
  const stacks = {
    node: { 'package.json': '{"name":"x"}' },
    python: { 'pyproject.toml': '[project]\nname = "x"\n' },
    go: { 'go.mod': 'module x\n\ngo 1.22\n' },
    rust: { 'Cargo.toml': '[package]\nname = "x"\nversion = "0.1.0"\n' },
    maven: { 'pom.xml': '<project/>\n' },
    simple: { 'README.md': '# x\n' },
  };
  for (const [type, files] of Object.entries(stacks)) {
    const dir = tempDir();
    for (const [name, text] of Object.entries(files)) write(path.join(dir, name), text);
    await apply(planInit(dir, { ci: true, release: true }));
    const text = read(path.join(dir, '.github', 'workflows', 'release-please.yml'));
    assert.match(text, new RegExp(`^ {10}release-type: ${type}$`, 'm'), `${type}:\n${text}`);
  }
});

test('init --ci adds workflows only when no CI exists', async () => {
  const dir = brownfield();
  const plan = planInit(dir, { ci: true, release: true });
  const targets = plan.ops.map((o) => path.basename(o.target));
  assert.deepEqual(['ci.yml', 'security.yml', 'release-please.yml'].filter((f) => targets.includes(f)).length, 3);
  write(path.join(dir, '.github', 'workflows', 'build.yml'), 'x');
  const again = planInit(dir, { ci: true }).ops.map((o) => path.basename(o.target));
  assert.equal(again.includes('security.yml'), false);
});

test('CLI: brownfield is plan-only until --apply; greenfield applies at once', () => {
  const home = tempDir();
  const env = sandboxEnv(home);
  const dir = brownfield();
  const plan = cli(['init'], { cwd: dir, env });
  assert.equal(plan.code, 0, plan.err);
  assert.match(plan.out, /Plan \(nothing written\)/);
  assert.equal(fs.existsSync(path.join(dir, '.aca')), false);
  const applied = cli(['init', '--apply', '--trust'], { cwd: dir, env });
  assert.equal(applied.code, 0, applied.err);
  assert.ok(fs.existsSync(path.join(dir, '.aca', 'config.json')));
  assert.match(applied.out, /Trusted/);
  assert.ok(fs.existsSync(path.join(home, '.aca', 'trust.json')));

  const fresh = tempDir();
  assert.equal(cli(['init'], { cwd: fresh, env }).code, 0);
  assert.ok(fs.existsSync(path.join(fresh, 'AGENTS.md')));
});

test('CLI: --json output is parseable and refuses the home folder', () => {
  const home = tempDir();
  const env = sandboxEnv(home);
  const dir = brownfield();
  const json = JSON.parse(cli(['init', '--json'], { cwd: dir, env }).out);
  assert.equal(json.dryRun, true);
  assert.ok(json.results.length > 5);
  const refused = cli(['init', '--apply'], { cwd: home, env });
  assert.equal(refused.code, 2);
  assert.match(refused.err, /Refusing to init/);
  assert.equal(cli(['init', '--kind', 'nope'], { cwd: dir, env }).code, 2);
});
