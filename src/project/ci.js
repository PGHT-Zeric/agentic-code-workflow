// CI workflows generated from the same detected commands the gate uses.
// Only planned when the project has no CI yet; existing files are never replaced.

import path from 'node:path';
import { isFile } from '../core/fsx.js';
import { writeFileOp } from '../core/plan.js';
import { readTemplate } from '../core/template.js';
import { gateCommands } from './config.js';

const template = (name) => readTemplate('ci', name);
const RELEASE_TYPE = { node: 'node', python: 'python', go: 'go', rust: 'rust', java: 'maven' };

const step = (uses, withs = {}) => [
  `      - uses: ${uses}`,
  ...(Object.keys(withs).length ? ['        with:', ...Object.entries(withs).map(([k, v]) => `          ${k}: ${v}`)] : []),
];

function nodeSetup(root, d) {
  const lock = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', yarn: 'yarn.lock', bun: 'bun.lock' }[d.pm];
  const locked = isFile(path.join(root, lock)) || (d.pm === 'bun' && isFile(path.join(root, 'bun.lockb')));
  if (d.pm === 'bun') return [...step('oven-sh/setup-bun@v2'), `      - run: bun install${locked ? ' --frozen-lockfile' : ''}`];
  const node = step('actions/setup-node@v7', { 'node-version': 'lts/*', ...(locked ? { cache: d.pm } : {}) });
  const install = {
    npm: locked ? 'npm ci' : 'npm install',
    pnpm: `pnpm install${locked ? ' --frozen-lockfile' : ''}`,
    yarn: `yarn install${locked ? ' --frozen-lockfile' : ''}`,
  }[d.pm];
  return [...(d.pm === 'pnpm' ? step('pnpm/action-setup@v6') : []), ...node, `      - run: ${install}`];
}

function pythonSetup(root, d) {
  const py = step('actions/setup-python@v7', { 'python-version': "'3.x'" });
  if (d.pm === 'uv') return [...step('astral-sh/setup-uv@v10.4.2'), ...py, '      - run: uv sync --all-extras --dev'];
  if (d.pm === 'poetry') return [...py, '      - run: pipx install poetry', '      - run: poetry install'];
  const install = isFile(path.join(root, 'requirements.txt')) ? 'pip install -r requirements.txt' : 'pip install -e .';
  return [...py, `      - run: ${install}`];
}

const SETUP = {
  node: nodeSetup,
  python: pythonSetup,
  go: () => step('actions/setup-go@v7', { 'go-version-file': 'go.mod' }),
  rust: () => [...step('dtolnay/rust-toolchain@stable', { components: 'clippy' }), ...step('Swatinem/rust-cache@v2')],
};

/**
 * Workflow text for the detected stack and the configured gate commands.
 * The template is valid YAML and ends inside `steps:`, so the generated steps are appended.
 */
export function renderCi(root, d, cfg) {
  const setup = (SETUP[d.stacks[0]] ?? (() => []))(root, d);
  const runs = gateCommands(cfg).flatMap(([name, cmd]) => [`      - name: ${name}`, `        run: ${cmd}`]);
  return template('ci.yml') + [...setup, ...runs].map((line) => `${line}\n`).join('');
}

/** release-please.yml with the release type of the detected stack, overriding the template's default. */
export function renderRelease(d) {
  const type = RELEASE_TYPE[d.stacks[0]] ?? 'simple';
  return template('release-please.yml').replace(/^([ \t]*release-type:).*$/m, (_, key) => `${key} ${type}`);
}

/** Operations that add ci.yml and security.yml (and release-please.yml on request). */
export function planCi(root, d, cfg, { release = false } = {}) {
  const at = (f) => path.join(root, '.github', 'workflows', f);
  const ops = [writeFileOp(at('ci.yml'), renderCi(root, d, cfg)), writeFileOp(at('security.yml'), template('security.yml'))];
  if (release) ops.push(writeFileOp(at('release-please.yml'), renderRelease(d)));
  return ops;
}
