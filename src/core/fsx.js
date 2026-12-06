import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const LOCKED = new Set(['EPERM', 'EBUSY', 'EACCES']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '.aca', 'dist', 'build', 'target', '__pycache__', '.venv', 'venv']);

/** Read a text file exactly as stored (BOM kept). Returns `fallback` when missing. */
export function readText(file, fallback = null) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return fallback;
    throw e;
  }
}

/** Resolve symlinks so an edit replaces the target, not the link. */
function realTarget(file) {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
}

function removeQuiet(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
    // best effort: a stale temp file is harmless
  }
}

/** Write via temp file + rename. Keeps symlinks and file mode. */
export function writeAtomic(file, text) {
  const target = realTarget(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text);
  try {
    fs.chmodSync(tmp, fs.statSync(target).mode & 0o777);
  } catch {
    // new file: default mode applies
  }
  try {
    fs.renameSync(tmp, target);
  } catch (e) {
    if (!LOCKED.has(e.code)) {
      removeQuiet(tmp);
      throw e;
    }
    try {
      fs.copyFileSync(tmp, target);
    } finally {
      removeQuiet(tmp);
    }
  }
}

/** Parse JSON, tolerating a BOM written by Windows tools. */
export function readJson(file, fallback = null) {
  const text = readText(file);
  if (text === null) return fallback;
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (e) {
    throw new Error(`Invalid JSON in ${file}: ${e.message}`);
  }
}

export function writeJson(file, value) {
  writeAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Remove comments and trailing commas (JSONC) without touching strings. */
export function parseLoose(text) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      out += ch;
      if (ch === '\\') out += text[++i] ?? '';
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out.replace(/^\uFEFF/, '').replace(/,(\s*[}\]])/g, '$1'));
}

export function fileHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function removeTree(p) {
  fs.rmSync(p, { recursive: true, force: true });
}

/** Copy a directory tree. Returns the relative files written. */
export function copyTree(src, dest) {
  const written = [];
  for (const rel of listFiles(src, { skip: new Set() })) {
    const to = path.join(dest, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(path.join(src, rel), to);
    written.push(rel);
  }
  return written;
}

/**
 * List files under `root` as posix-style relative paths.
 * Skips VCS/build folders by default; capped by `max` for huge trees.
 */
export function listFiles(root, { skip = SKIP_DIRS, max = 20000 } = {}) {
  const files = [];
  const stack = [''];
  while (stack.length && files.length < max) {
    const rel = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const next = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!skip.has(e.name)) stack.push(next);
      } else if (e.isFile()) {
        files.push(next);
      }
    }
  }
  return files.sort();
}
