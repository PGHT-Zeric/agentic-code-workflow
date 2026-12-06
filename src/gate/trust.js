// Per-repo trust. Hooks may run a repo's commands only after the user approved
// exactly those commands (`aca trust`). Any change to them revokes the approval.

import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from '../core/fsx.js';
import { acaHome } from '../core/paths.js';
import { commandsHash, gateCommands } from '../project/config.js';

const trustFile = () => path.join(acaHome(), 'trust.json');
const load = () => readJson(trustFile(), { version: 1, projects: {} });

function keyOf(root) {
  let real = root;
  try {
    real = fs.realpathSync(root);
  } catch {
    // folder missing: use the path as given
  }
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

/** Approve the repo's current gate commands. */
export function trustProject(root, cfg) {
  const db = load();
  db.projects[keyOf(root)] = {
    hash: commandsHash(cfg),
    at: new Date().toISOString(),
    commands: gateCommands(cfg).map(([k, c]) => `${k}: ${c}`),
  };
  writeJson(trustFile(), db);
}

/** 'trusted', 'changed' (approved before, commands differ now) or 'untrusted'. */
export function trustState(root, cfg) {
  const entry = load().projects[keyOf(root)];
  if (!entry) return 'untrusted';
  return entry.hash === commandsHash(cfg) ? 'trusted' : 'changed';
}

export function revokeProject(root) {
  const db = load();
  const had = Boolean(db.projects[keyOf(root)]);
  delete db.projects[keyOf(root)];
  if (had) writeJson(trustFile(), db);
  return had;
}
