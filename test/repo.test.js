// Guards for the project's own promises: lean, portable, self-contained.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, read } from './support.js';

const SKIP = new Set(['node_modules', '.git', '.aca', 'summary']);

function textFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) textFiles(full, out);
    else if (/\.(js|mjs|json|md|yml|yaml|sh|ps1|txt)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('no runtime dependencies: Node built-ins only', () => {
  const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
  assert.deepEqual(pkg.dependencies ?? {}, {});
});

const listAll = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((n) => listAll(path.join(p, n))) : [p]);

test('published files use LF (CRLF breaks shebangs, skill frontmatter and generated files); .cmd shims keep CRLF', () => {
  const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
  const shipped = [...pkg.files, 'package.json', 'LICENSE', 'README.md'].flatMap((p) => listAll(path.join(ROOT, p)));
  const rel = (f) => path.relative(ROOT, f);
  assert.ok(shipped.length > 50, 'the published set should not be empty');
  for (const file of shipped.filter((f) => !f.endsWith('.cmd'))) assert.ok(!read(file).includes('\r'), `${rel(file)} has a carriage return`);
  for (const file of shipped.filter((f) => f.endsWith('.cmd'))) assert.ok(!/(^|[^\r])\n/.test(read(file)), `${rel(file)} must use CRLF`);
});

test('YAML templates are valid YAML as they stand: no plain value starts with @, % or a backtick', () => {
  const files = textFiles(path.join(ROOT, 'templates')).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length >= 3, 'the CI templates should be found');
  const offenders = [];
  for (const file of files) {
    read(file).split('\n').forEach((line, i) => {
      if (/^\s*#/.test(line)) return;
      if (/(^|:\s+|-\s+)[@%`]/.test(line)) offenders.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(offenders, [], 'editors and linters reject these lines; fill templates through a valid default instead');
});

test('the project stands alone: no mention of earlier projects', () => {
  const offenders = textFiles(ROOT).filter((f) => /\b(ACE|AGE)\b/.test(read(f)) && !f.endsWith('repo.test.js'));
  assert.deepEqual(offenders.map((f) => path.relative(ROOT, f)), []);
});
