// Built-in checks. They read only lines added since the last commit, so existing
// code is never blamed. Suppress one line with the comment `aca:allow`.

import path from 'node:path';
import { readSmall } from './diff.js';

const CODE_EXT = /\.(m?[jt]sx?|py|go|rs|java|kt|rb|php|cs|swift|c|h|cpp|cc|hpp|scala|dart|lua|vue|svelte)$/i;
export const TEST_PATH = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.|(^|\/)test_[^/]*\.py$|_test\.(go|py)$/;
const SKIP_SECRET = /(\.min\.|\.lock$|-lock\.|\.map$|\.svg$)|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock)$/;
const ALLOW = /aca:allow/;

const isCode = (f) => CODE_EXT.test(f);
const isTest = (f) => TEST_PATH.test(f);
const finding = (file, line, msg) => ({ file, line, msg });

const SECRET_RULES = [
  ['aws access key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['private key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY(?: BLOCK)?-----/],
  ['github token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/],
  ['slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/],
  ['stripe live key', /\b[sr]k_live_[0-9a-zA-Z]{20,}\b/],
  ['google api key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
];
const ASSIGNED = /\b(?:api[_-]?key|secret|token|passw(?:or)?d|auth)\w*\s*[:=]\s*(['"])([^'"\s]{16,})\1/i;
const PLACEHOLDER = /example|sample|changeme|change_me|placeholder|your[_-]|xxxx|<[^>]+>|\$\{|process\.env|os\.environ|getenv|redacted|dummy|fake|\*\*\*/i;

function entropy(text) {
  const counts = {};
  for (const ch of text) counts[ch] = (counts[ch] ?? 0) + 1;
  return Object.values(counts).reduce((sum, n) => sum - (n / text.length) * Math.log2(n / text.length), 0);
}

/** Known token formats and high-entropy assigned secrets. The value is never printed. */
export function scanSecrets(added) {
  const out = [];
  for (const [file, rows] of added) {
    if (SKIP_SECRET.test(file)) continue;
    for (const { line, text } of rows) {
      if (ALLOW.test(text)) continue;
      const rule = SECRET_RULES.find(([, re]) => re.test(text));
      if (rule) {
        out.push(finding(file, line, `possible ${rule[0]}`));
        continue;
      }
      const m = ASSIGNED.exec(text);
      if (m && !PLACEHOLDER.test(m[2]) && entropy(m[2]) >= 3.3) out.push(finding(file, line, 'possible hard-coded secret'));
    }
  }
  return out;
}

const LINE_RULES = [
  [/\.(m?[jt]sx?|vue|svelte)$/, /\bconsole\.(log|debug)\s*\(/, 'console.log left in code', true],
  [/\.(m?[jt]sx?|vue|svelte)$/, /^\s*debugger\s*;?\s*$/, 'debugger statement', false],
  [/\.py$/, /\b(?:breakpoint\(\)|pdb\.set_trace\(\)|import i?pdb)/, 'debugger call', false],
  [/\.rb$/, /\bbinding\.(?:pry|irb)\b/, 'debugger call', false],
  [/\.php$/, /\b(?:var_dump|dd)\s*\(/, 'debug dump', true],
];
const EMPTY_BLOCKS = [
  [/\.(m?[jt]sx?|java|kt|cs|php|vue|svelte)$/, /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g, 'empty catch block'],
  [/\.py$/, /except[^\n:]*:[ \t]*\n[ \t]*pass\b/g, 'except: pass swallows errors'],
];

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

/** Debug leftovers and swallowed errors on added lines. */
export function checkHygiene(root, added) {
  const out = [];
  for (const [file, rows] of added) {
    if (!isCode(file)) continue;
    const lines = new Set(rows.filter((r) => !ALLOW.test(r.text)).map((r) => r.line));
    for (const { line, text } of rows) {
      if (ALLOW.test(text)) continue;
      for (const [ext, re, msg, skipTests] of LINE_RULES) {
        if (ext.test(file) && re.test(text) && !(skipTests && isTest(file))) out.push(finding(file, line, msg));
      }
    }
    const content = EMPTY_BLOCKS.some(([ext]) => ext.test(file)) ? readSmall(path.join(root, file)) : null;
    for (const [ext, re, msg] of EMPTY_BLOCKS) {
      if (!content || !ext.test(file)) continue;
      for (const m of content.matchAll(re)) {
        const line = lineOf(content, m.index);
        if (lines.has(line)) out.push(finding(file, line, msg));
      }
    }
  }
  return out;
}

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'constructor', 'with', 'else', 'do', 'try', 'super']);
const NAME_RULES = [
  [/\.(m?[jt]sx?|vue|svelte)$/, [
    /\bfunction\s*\*?\s+([A-Za-z_$][\w$]*)\s*\(/,
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*(?::\s*[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/,
    /^\s*(?:(?:public|private|protected|static|async|get|set|readonly)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::\s*[^{]+)?\{\s*$/,
  ]],
  [/\.py$/, [/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/]],
  [/\.go$/, [/^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*[[(]/]],
  [/\.rs$/, [/\bfn\s+([A-Za-z_]\w*)/]],
];

/** Number of words in an identifier (camelCase, PascalCase, snake_case, acronyms). */
export function wordCount(name) {
  return name.replace(/^_+|_+$/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[\s_]+/).filter(Boolean).length;
}

/** Function names longer than `maxWords` on added lines (tests are exempt). */
export function checkNaming(added, maxWords = 3) {
  const out = [];
  for (const [file, rows] of added) {
    const rules = NAME_RULES.find(([ext]) => ext.test(file))?.[1];
    if (!rules || isTest(file)) continue;
    for (const { line, text } of rows) {
      if (ALLOW.test(text)) continue;
      const name = rules.map((re) => re.exec(text)?.[1]).find(Boolean);
      if (!name || KEYWORDS.has(name) || /^(?:test|Test)/.test(name) || /^__\w+__$/.test(name)) continue;
      const n = wordCount(name);
      if (n > maxWords) out.push(finding(file, line, `\`${name}\` has ${n} words (max ${maxWords}); shorten it`));
    }
  }
  return out;
}

/** Source files that grew past the line limit. */
export function checkSize(root, added, limit) {
  const out = [];
  for (const [file, rows] of added) {
    if (!isCode(file) || isTest(file) || !rows.length) continue;
    const text = readSmall(path.join(root, file));
    const count = text === null ? 0 : text.split('\n').length;
    if (count > limit) out.push(finding(file, 1, `${count} lines (limit ${limit}); split it`));
  }
  return out;
}

const MANIFEST = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|Pipfile|go\.mod|Cargo\.toml|Gemfile|composer\.json|pom\.xml|build\.gradle(\.kts)?)$/;
const NPM_DEP = /^\s*"(?!version"|node"|npm"|pnpm"|yarn")[^"]+"\s*:\s*"[~^<>=*]*\d[^"]*"/;

/** Manifests whose added lines change what the project depends on (package.json only for real dependency entries). */
function changedManifests(added) {
  return [...added].filter(([file, rows]) => MANIFEST.test(file) && (!file.endsWith('package.json') || rows.some((r) => NPM_DEP.test(r.text)))).map(([file]) => file);
}

/** Code or dependencies changed but no docs or memory were touched. */
export function checkDocs(added) {
  const files = [...added.keys()];
  const code = files.filter((f) => isCode(f) && !isTest(f));
  const deps = changedManifests(added);
  const docs = files.some((f) => /\.md$/i.test(f) || /^(docs|mem)\//.test(f));
  if (docs) return [];
  const out = [];
  if (code.length) out.push(finding(code[0], 1, `${code.length} code file(s) changed, no docs or mem updated (aca mem handoff)`));
  if (deps.length) out.push(finding(deps[0], 1, 'dependencies changed: record why (aca mem add decision "<title>" --body "<why>")'));
  return out;
}
