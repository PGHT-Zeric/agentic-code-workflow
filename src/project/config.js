import path from 'node:path';
import { readJson, writeJson, fileHash } from '../core/fsx.js';

export const configPath = (root) => path.join(root, '.aca', 'config.json');

/** Config for a freshly detected project. Missing commands stay null (reported, never guessed). */
export function defaultConfig(d) {
  const c = d.commands;
  return {
    version: 1,
    project: { name: d.name, kind: d.kind },
    commands: { test: c.test, lint: c.lint, typecheck: c.typecheck, build: c.build, dev: c.dev },
    gate: {
      run: ['lint', 'typecheck', 'test'].filter((k) => c[k]),
      timeoutSec: 300,
      maxRetries: 3,
      secrets: true,
      hygiene: 'error',
      naming: d.kind === 'greenfield' ? 'error' : 'warn',
      limits: { fileLines: 400 },
    },
    memory: { paths: ['mem', 'docs'] },
    context: { maxTokens: 600 },
  };
}

/** Fill gaps with defaults so older or hand-edited files keep working. */
export function normalizeConfig(cfg) {
  const base = defaultConfig({ name: cfg.project?.name ?? '', kind: cfg.project?.kind ?? 'brownfield', commands: {} });
  return {
    ...base,
    ...cfg,
    project: { ...base.project, ...cfg.project },
    commands: { ...base.commands, ...cfg.commands },
    gate: { ...base.gate, ...cfg.gate, limits: { ...base.gate.limits, ...cfg.gate?.limits } },
    memory: { ...base.memory, ...cfg.memory },
    context: { ...base.context, ...cfg.context },
  };
}

export function loadConfig(root) {
  const cfg = readJson(configPath(root), null);
  return cfg ? normalizeConfig(cfg) : null;
}

export function saveConfig(root, cfg) {
  writeJson(configPath(root), cfg);
}

/** The commands a hook would execute, as [key, command] pairs in run order. */
export function gateCommands(cfg) {
  return cfg.gate.run.filter((k) => cfg.commands[k]).map((k) => [k, cfg.commands[k]]);
}

/** Fingerprint of what hooks may run. A change here must be re-approved. */
export function commandsHash(cfg) {
  return fileHash(JSON.stringify({ run: gateCommands(cfg), timeoutSec: cfg.gate.timeoutSec }));
}
