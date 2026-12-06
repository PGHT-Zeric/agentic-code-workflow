// What an agent sends to a hook (JSON on stdin) and how to find the project it is about.

import { findAcaRoot } from '../core/root.js';

const ENV_DIRS = ['CURSOR_PROJECT_DIR', 'CLAUDE_PROJECT_DIR', 'GEMINI_PROJECT_DIR', 'GEMINI_CWD'];

/** Read the JSON payload from a stream. Empty, invalid or slow input reads as `{}`. */
export function readPayload(stream = process.stdin, timeoutMs = 2000) {
  if (stream.isTTY) return Promise.resolve({});
  return new Promise((resolve) => {
    let data = '';
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stream.destroy?.();
      try {
        resolve(JSON.parse(data.replace(/^\uFEFF/, '').trim() || '{}'));
      } catch {
        resolve({});
      }
    };
    timer = setTimeout(finish, timeoutMs);
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => (data += chunk));
    stream.on('end', finish);
    stream.on('error', finish);
  });
}

/**
 * Cursor on Windows writes workspace roots as "/c:/Users/me/app". Node reads that as a folder
 * named "c:" on the current drive, so the leading slash goes. Elsewhere the path is kept as is.
 */
export function plainPath(dir, platform = process.platform) {
  return platform === 'win32' && /^\/[A-Za-z]:([\\/]|$)/.test(dir) ? dir.slice(1) : dir;
}

/** Folders the payload and environment point at, most specific first, with who named each. */
function sources(payload, env, cwd) {
  const roots = Array.isArray(payload?.workspace_roots) ? payload.workspace_roots : [];
  return [
    ...roots.map((dir) => ['workspace_roots', dir]),
    ['cwd', payload?.cwd],
    ...ENV_DIRS.map((key) => [key, env[key]]),
    ['process cwd', cwd],
  ]
    .filter(([, dir]) => typeof dir === 'string' && dir !== '')
    .map(([via, dir]) => [via, plainPath(dir)]);
}

/** Folders the payload and environment point at, most specific first. */
export function candidateDirs(payload, env = process.env, cwd = process.cwd()) {
  return sources(payload, env, cwd).map(([, dir]) => dir);
}

/** The first candidate folder inside an aca project, and which source named it. Both null if none. */
export function findHookRoot(payload, env = process.env, cwd = process.cwd()) {
  for (const [via, dir] of sources(payload, env, cwd)) {
    const root = findAcaRoot(dir);
    if (root) return { root, via };
  }
  return { root: null, via: null };
}

/** The first candidate folder inside an aca project, or null. */
export function hookRoot(payload, env, cwd) {
  return findHookRoot(payload, env, cwd).root;
}
