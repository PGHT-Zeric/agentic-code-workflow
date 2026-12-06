// Read-only analysis of a project folder: stack, commands, existing agent setup.
// Nothing here writes to disk.

import path from 'node:path';
import { readText, readJson, listFiles, isDir, isFile } from '../core/fsx.js';
import { inGit, branchName, gitOut, changedFiles } from '../core/git.js';

const LANG_BY_EXT = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'ts', tsx: 'ts', mts: 'ts', py: 'python', go: 'go', rs: 'rust',
  java: 'java', kt: 'kotlin', cs: 'csharp', rb: 'ruby', php: 'php', swift: 'swift', c: 'c', h: 'c', cpp: 'cpp',
  cc: 'cpp', hpp: 'cpp', scala: 'scala', dart: 'dart', lua: 'lua', sh: 'shell', ps1: 'powershell', vue: 'vue',
  svelte: 'svelte', ex: 'elixir', exs: 'elixir',
};

const NPM_PLACEHOLDER = /no test specified/;
const NODE_RUN = {
  npm: (s) => (s === 'test' ? 'npm test' : `npm run ${s}`),
  pnpm: (s) => (s === 'test' ? 'pnpm test' : `pnpm run ${s}`),
  yarn: (s) => `yarn ${s}`,
  bun: (s) => `bun run ${s}`,
};
const NODE_EXEC = { npm: 'npx', pnpm: 'pnpm exec', yarn: 'yarn', bun: 'bunx' };

const EMPTY_COMMANDS = () => ({ test: null, lint: null, typecheck: null, build: null, dev: null });

/** Share of source files per language, biggest first. */
export function langMix(files) {
  const counts = {};
  for (const f of files) {
    const lang = LANG_BY_EXT[path.extname(f).slice(1).toLowerCase()];
    if (lang) counts[lang] = (counts[lang] ?? 0) + 1;
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const mix = Object.entries(counts)
    .map(([lang, n]) => ({ lang, files: n, pct: Math.round((n / total) * 100) }))
    .sort((a, b) => b.files - a.files);
  return { mix, total };
}

function nodePm(root, pkg) {
  const field = String(pkg?.packageManager ?? '').split('@')[0];
  if (NODE_RUN[field]) return field;
  if (isFile(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (isFile(path.join(root, 'yarn.lock'))) return 'yarn';
  if (isFile(path.join(root, 'bun.lockb')) || isFile(path.join(root, 'bun.lock'))) return 'bun';
  return 'npm';
}

function pickScript(scripts, names) {
  return names.find((n) => typeof scripts[n] === 'string') ?? null;
}

function detectNode(root) {
  const pkg = readJson(path.join(root, 'package.json'), null);
  if (!pkg) return null;
  const pm = nodePm(root, pkg);
  const run = NODE_RUN[pm];
  const scripts = pkg.scripts ?? {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const commands = EMPTY_COMMANDS();
  if (typeof scripts.test === 'string' && !NPM_PLACEHOLDER.test(scripts.test)) commands.test = run('test');
  const lint = pickScript(scripts, ['lint']);
  if (lint) commands.lint = run(lint);
  const types = pickScript(scripts, ['typecheck', 'type-check', 'check-types', 'tsc']);
  if (types) commands.typecheck = run(types);
  else if (isFile(path.join(root, 'tsconfig.json')) && deps.typescript) commands.typecheck = `${NODE_EXEC[pm]} tsc --noEmit`;
  const build = pickScript(scripts, ['build']);
  if (build) commands.build = run(build);
  const dev = pickScript(scripts, ['dev', 'start']);
  if (dev) commands.dev = run(dev);
  const monorepo = Boolean(pkg.workspaces) || ['pnpm-workspace.yaml', 'turbo.json', 'nx.json', 'lerna.json'].some((f) => isFile(path.join(root, f)));
  const frameworks = ['next', 'react', 'vue', 'svelte', 'express', 'fastify', 'nestjs', 'vite'].filter((d) => deps[d] || deps[`@${d}/core`]);
  const entries = [pkg.main, ...(typeof pkg.bin === 'string' ? [pkg.bin] : Object.values(pkg.bin ?? {}))].filter(Boolean);
  return {
    stack: 'node', pm, name: pkg.name ?? null, commands, monorepo, frameworks, entries,
    deps: { runtime: Object.keys(pkg.dependencies ?? {}), dev: Object.keys(pkg.devDependencies ?? {}) },
    needsInstall: Object.keys(deps).length > 0 && !isDir(path.join(root, 'node_modules')),
  };
}

function detectPython(root) {
  const has = (f) => isFile(path.join(root, f));
  const py = readText(path.join(root, 'pyproject.toml')) ?? '';
  const reqs = ['requirements.txt', 'requirements-dev.txt'].map((f) => readText(path.join(root, f)) ?? '').join('\n').trim();
  if (!py && !reqs && !has('setup.py') && !has('Pipfile') && !has('tox.ini')) return null;
  const pm = has('uv.lock') ? 'uv' : py.includes('[tool.poetry]') || has('poetry.lock') ? 'poetry' : has('Pipfile') ? 'pipenv' : 'pip';
  const prefix = { uv: 'uv run ', poetry: 'poetry run ', pipenv: 'pipenv run ' }[pm] ?? '';
  const mentions = (re) => re.test(py) || re.test(reqs);
  const commands = EMPTY_COMMANDS();
  const hasTests = isDir(path.join(root, 'tests')) || isDir(path.join(root, 'test')) || has('pytest.ini') || has('conftest.py');
  if (hasTests || mentions(/pytest/)) commands.test = `${prefix}${prefix ? '' : 'python -m '}pytest -q`;
  else if (has('tox.ini')) commands.test = 'tox';
  if (/\[tool\.ruff/.test(py) || has('ruff.toml') || has('.ruff.toml')) commands.lint = `${prefix}ruff check .`;
  else if (has('.flake8') || /flake8/.test(reqs)) commands.lint = `${prefix}flake8`;
  if (/\[tool\.mypy\]/.test(py) || has('mypy.ini')) commands.typecheck = `${prefix}mypy .`;
  else if (has('pyrightconfig.json')) commands.typecheck = `${prefix}pyright`;
  const name = /^name\s*=\s*"([^"]+)"/m.exec(py)?.[1] ?? null;
  const frameworks = ['django', 'fastapi', 'flask'].filter((d) => new RegExp(d, 'i').test(py + reqs));
  return { stack: 'python', pm, name, commands, monorepo: false, frameworks, entries: [], deps: { runtime: [], dev: [] } };
}

function detectGo(root) {
  const mod = readText(path.join(root, 'go.mod'));
  if (mod === null) return null;
  const commands = { ...EMPTY_COMMANDS(), test: 'go test ./...', lint: 'go vet ./...', build: 'go build ./...' };
  const name = /^module\s+(\S+)/m.exec(mod)?.[1]?.split('/').pop() ?? null;
  return { stack: 'go', pm: 'go', name, commands, monorepo: isFile(path.join(root, 'go.work')), frameworks: [], entries: [], deps: { runtime: [], dev: [] } };
}

function detectRust(root) {
  const toml = readText(path.join(root, 'Cargo.toml'));
  if (toml === null) return null;
  const commands = { ...EMPTY_COMMANDS(), test: 'cargo test', lint: 'cargo clippy -- -D warnings', build: 'cargo build' };
  const name = /^name\s*=\s*"([^"]+)"/m.exec(toml)?.[1] ?? null;
  return { stack: 'rust', pm: 'cargo', name, commands, monorepo: /\[workspace\]/.test(toml), frameworks: [], entries: [], deps: { runtime: [], dev: [] } };
}

function detectJvm(root) {
  const has = (f) => isFile(path.join(root, f));
  if (has('pom.xml')) return { stack: 'java', pm: 'maven', name: null, commands: { ...EMPTY_COMMANDS(), test: 'mvn -q test', build: 'mvn -q package' }, monorepo: false, frameworks: [], entries: [], deps: { runtime: [], dev: [] } };
  if (has('build.gradle') || has('build.gradle.kts')) return { stack: 'java', pm: 'gradle', name: null, commands: { ...EMPTY_COMMANDS(), test: 'gradle test', build: 'gradle build' }, monorepo: false, frameworks: [], entries: [], deps: { runtime: [], dev: [] } };
  return null;
}

function detectDotnet(files) {
  if (!files.some((f) => /\.(sln|csproj)$/.test(f))) return null;
  return { stack: 'dotnet', pm: 'dotnet', name: null, commands: { ...EMPTY_COMMANDS(), test: 'dotnet test', build: 'dotnet build' }, monorepo: false, frameworks: [], entries: [], deps: { runtime: [], dev: [] } };
}

function makeTarget(root) {
  const text = readText(path.join(root, 'Makefile'));
  if (text === null) return null;
  const has = (t) => new RegExp(`^${t}\\s*:`, 'm').test(text);
  const commands = { ...EMPTY_COMMANDS(), test: has('test') ? 'make test' : null, lint: has('lint') ? 'make lint' : null, build: has('build') ? 'make build' : null };
  return commands.test || commands.lint || commands.build ? { stack: 'make', pm: 'make', name: null, commands, monorepo: false, frameworks: [], entries: [], deps: { runtime: [], dev: [] } } : null;
}

/** CI definitions already present. */
export function findCi(root) {
  const flows = path.join(root, '.github', 'workflows');
  const found = isDir(flows) ? listFiles(flows).filter((f) => /\.ya?ml$/.test(f)).map((f) => `.github/workflows/${f}`) : [];
  for (const f of ['.gitlab-ci.yml', 'azure-pipelines.yml', '.circleci/config.yml', 'Jenkinsfile']) {
    if (isFile(path.join(root, f))) found.push(f);
  }
  return found;
}

/** Existing agent instructions and skills, so init never collides with them. */
export function findAgentFiles(root) {
  const at = (f) => isFile(path.join(root, f));
  const count = (d) => (isDir(path.join(root, d)) ? listFiles(path.join(root, d)).length : 0);
  return {
    agents: at('AGENTS.md'), claude: at('CLAUDE.md'), gemini: at('GEMINI.md'),
    copilot: at('.github/copilot-instructions.md'), cursorRules: count('.cursor/rules'),
    cursorrulesFile: at('.cursorrules'), skills: count('.agents/skills') + count('.claude/skills'),
    opencode: at('opencode.json') || at('opencode.jsonc'), acaConfig: at('.aca/config.json'),
  };
}

/** Which stack wins when several are present: the first with a test command, else the first found. */
function pickStack(found) {
  return found.find((s) => s.commands.test) ?? found[0] ?? null;
}

/** Full read-only analysis. Pass `files` to reuse an existing listing. */
export function detectProject(root, { max = 20000, files: listed = null } = {}) {
  const files = listed ?? listFiles(root, { max });
  const found = [detectNode(root), detectPython(root), detectGo(root), detectRust(root), detectJvm(root), detectDotnet(files), makeTarget(root)].filter(Boolean);
  const main = pickStack(found);
  const { mix, total } = langMix(files);
  const git = inGit(root)
    ? {
      branch: branchName(root),
      commits: Number(gitOut(root, ['rev-list', '--count', 'HEAD'])?.trim() || 0),
      dirty: changedFiles(root)?.length ?? 0,
    }
    : null;
  const commands = main ? { ...main.commands } : EMPTY_COMMANDS();
  for (const s of found) for (const k of Object.keys(commands)) commands[k] ??= s.commands[k];
  return {
    root,
    name: main?.name ?? path.basename(root),
    kind: total === 0 ? 'greenfield' : 'brownfield',
    stacks: found.map((s) => s.stack),
    pm: main?.pm ?? null,
    commands,
    frameworks: main?.frameworks ?? [],
    entries: main?.entries ?? [],
    deps: main?.deps ?? { runtime: [], dev: [] },
    monorepo: found.some((s) => s.monorepo),
    needsInstall: Boolean(main?.needsInstall),
    languages: mix.slice(0, 4),
    sourceFiles: total,
    totalFiles: files.length,
    capped: files.length >= max,
    hasTests: files.some((f) => /(^|\/)(tests?|__tests__|spec)\//.test(f) || /\.(test|spec)\.[a-z]+$/.test(f) || /(^|\/)test_.*\.py$/.test(f)),
    ci: findCi(root),
    agentFiles: findAgentFiles(root),
    git,
  };
}
