// Which files an agent's edit tool call is about, and the project-relative name they are claimed under.
// The edit tools' input is only partly documented, so this reads it tolerantly: the usual path keys first,
// then a patch's file headers, then (for an unknown shape) the one short value that looks like a path.

import path from 'node:path';
import crypto from 'node:crypto';
import { plainPath } from '../hooks/payload.js';

const PATH_KEYS = ['file_path', 'filePath', 'path', 'target_file', 'targetFile', 'notebook_path', 'target_notebook', 'relative_workspace_path', 'filename', 'file'];
const BODY_KEYS = /^(contents?|new_?string|old_?string|code_?edit|text|patch|diff|input|command|instructions?|edits?|explanation)$/i;
const PATCH_FILE = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+?)\s*$/gm;
const LOOKS_LIKE_PATH = /[\\/]|\.\w{1,8}$/;
const NOT_CLAIMED = /^(\.git|\.aca\/state)(\/|$)/;

const unique = (list) => [...new Set(list)];
const isPathText = (v) => typeof v === 'string' && v.length > 0 && v.length < 400 && !/[\r\n\0]/.test(v);
const patchFiles = (text) => unique([...text.matchAll(PATCH_FILE)].map((m) => m[1]));

/** The raw file paths named by a hook payload's `tool_input`. Empty when none can be found. */
export function editTargets(payload) {
  const input = payload?.tool_input;
  if (typeof input === 'string') return patchFiles(input);
  if (!input || typeof input !== 'object') return [];
  const named = unique(PATH_KEYS.map((k) => input[k]).filter(isPathText));
  if (named.length) return named;
  const patched = ['input', 'patch', 'command', 'diff'].flatMap((k) => (typeof input[k] === 'string' ? patchFiles(input[k]) : []));
  if (patched.length) return unique(patched);
  const guess = Object.entries(input).find(([k, v]) => !BODY_KEYS.test(k) && isPathText(v) && LOOKS_LIKE_PATH.test(v));
  return guess ? [guess[1]] : [];
}

/** A short, filename-safe key for a project-relative path. Windows paths ignore case, so the key does too. */
export function keyOf(rel, platform = process.platform) {
  return crypto.createHash('sha1').update(platform === 'win32' ? rel.toLowerCase() : rel).digest('hex').slice(0, 16);
}

/** { rel, key } for a file inside the project, or null for anything else (other folders, .git, aca's own state). */
export function claimName(root, file, { cwd = root, platform = process.platform } = {}) {
  const rel = path.relative(root, path.resolve(cwd, plainPath(file, platform)));
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
  const posix = rel.split(path.sep).join('/');
  return NOT_CLAIMED.test(posix) ? null : { rel: posix, key: keyOf(posix, platform) };
}
