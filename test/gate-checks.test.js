import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { scanSecrets, checkHygiene, checkNaming, checkSize, checkDocs, wordCount } from '../src/gate/checks.js';
import { addedLines } from '../src/gate/diff.js';
import { fingerprint } from '../src/gate/state.js';
import { tempDir, write, makeRepo, git } from './support.js';

// Test data is assembled at run time so this file never contains a live-looking secret.
const AWS = `AKIA${'IOSFODNN7EXAMPLE'}`;
const GH = `ghp_${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'}`;
const added = (file, ...texts) => new Map([[file, texts.map((text, i) => ({ line: i + 1, text }))]]);

test('secrets: known token formats are flagged without echoing the value', () => {
  const out = scanSecrets(added('src/a.js', `const k = "${AWS}";`, `const t = '${GH}'`, `-----BEGIN ${'RSA'} PRIVATE KEY-----`));
  assert.deepEqual(out.map((f) => f.msg), ['possible aws access key', 'possible github token', 'possible private key']);
  assert.ok(out.every((f) => !JSON.stringify(f).includes(AWS) && !JSON.stringify(f).includes(GH)));
});

test('secrets: high-entropy assignments are flagged; placeholders, env reads and allow markers are not', () => {
  const real = 'const apiKey = "v8Hq2Zk9Lm4Xw7Rt1Pn6Bd3Cy5";'; // aca:allow (a deliberate fixture)
  assert.equal(scanSecrets(added('a.js', real)).length, 1);
  assert.equal(scanSecrets(added('a.js', 'const apiKey = "your-api-key-goes-here-1234";')).length, 0);
  assert.equal(scanSecrets(added('a.js', 'const apiKey = process.env.API_KEY;')).length, 0);
  assert.equal(scanSecrets(added('a.js', `${real} // aca:allow`)).length, 0);
  assert.equal(scanSecrets(added('a.js', 'password = "aaaaaaaaaaaaaaaaaaaa"')).length, 0);
  assert.equal(scanSecrets(added('package-lock.json', `"x": "${AWS}"`)).length, 0);
});

test('hygiene: debug leftovers on added lines; tests may log; allow marker works', () => {
  const root = tempDir();
  assert.equal(checkHygiene(root, added('src/a.js', 'console.log(x);')).length, 1);
  assert.equal(checkHygiene(root, added('test/a.test.js', 'console.log(x);')).length, 0);
  assert.equal(checkHygiene(root, added('src/a.js', 'console.log(x); // aca:allow')).length, 0);
  assert.equal(checkHygiene(root, added('src/a.js', '  debugger;')).length, 1);
  assert.equal(checkHygiene(root, added('src/a.py', 'breakpoint()')).length, 1);
  assert.equal(checkHygiene(root, added('README.md', 'console.log(x)')).length, 0);
});

test('hygiene: empty catch is reported only when its line was added', () => {
  const root = tempDir();
  write(path.join(root, 'a.js'), 'try {\n  run();\n} catch (e) {}\n'); // aca:allow (fixture for the empty-catch check)
  const rows = [{ line: 3, text: '} catch (e) {}' }]; // aca:allow
  assert.deepEqual(checkHygiene(root, new Map([['a.js', rows]])).map((f) => [f.line, f.msg]), [[3, 'empty catch block']]);
  assert.equal(checkHygiene(root, new Map([['a.js', [{ line: 2, text: '  run();' }]]])).length, 0);
  write(path.join(root, 'b.py'), 'try:\n    run()\nexcept Exception:\n    pass\n');
  assert.equal(checkHygiene(root, new Map([['b.py', [{ line: 3, text: 'except Exception:' }]]])).length, 1);
});

test('wordCount handles camelCase, PascalCase, snake_case and acronyms', () => {
  assert.equal(wordCount('loadConfig'), 2);
  assert.equal(wordCount('parseHTTPResponse'), 3);
  assert.equal(wordCount('load_all_user_records'), 4);
  assert.equal(wordCount('__init__'), 1);
  assert.equal(wordCount('Server'), 1);
});

test('naming: more than three words is flagged across languages', () => {
  const js = checkNaming(added('src/a.js',
    'function buildSessionBriefText(x) {',
    'function loadConfig() {',
    'const parseHTTPResponse = (r) => r;',
    'const getUserProfileFromCache = async () => {};',
    '  async fetchRemoteUserData(id) {',
    '  if (x) {',
    '} catch (e) {',
    'function testSomethingVeryLongName() {'));
  assert.deepEqual(js.map((f) => f.line), [1, 4, 5]);
  assert.match(js[0].msg, /`buildSessionBriefText` has 4 words/);
  assert.equal(checkNaming(added('src/a.py', 'def load_all_user_records(x):', 'def __init__(self):', 'def run_it():')).length, 1);
  assert.equal(checkNaming(added('src/a.go', 'func (s *Server) HandleLoginRequestNow(w int) {', 'func Run() {')).length, 1);
  assert.equal(checkNaming(added('src/a.rs', 'pub fn compute_total_price_now() {')).length, 1);
  assert.equal(checkNaming(added('test/a.test.js', 'function describeMyVeryLongTestHelper() {')).length, 0);
  assert.equal(checkNaming(added('src/a.js', 'function buildSessionBriefText() {'), 5).length, 0);
});

test('size and docs checks', () => {
  const root = tempDir();
  write(path.join(root, 'big.js'), `${'x\n'.repeat(450)}`);
  write(path.join(root, 'small.js'), 'x\n');
  const rows = [{ line: 1, text: 'x' }];
  const found = checkSize(root, new Map([['big.js', rows], ['small.js', rows]]), 400);
  assert.deepEqual(found.map((f) => f.file), ['big.js']);
  assert.equal(checkDocs(new Map([['src/a.js', rows]])).length, 1);
  assert.equal(checkDocs(new Map([['src/a.js', rows], ['mem/GOTCHAS.md', rows]])).length, 0);
  assert.equal(checkDocs(new Map([['test/a.test.js', rows]])).length, 0);
});

test('docs: a changed dependency asks for its reason; version bumps and script edits do not', () => {
  const dep = (text, file = 'package.json') => new Map([[file, [{ line: 5, text }]]]);
  const msgs = (map) => checkDocs(map).map((f) => f.msg);

  assert.match(msgs(dep('    "left-pad": "^1.3.0"'))[0], /dependencies changed: record why/);
  assert.match(msgs(dep('left-pad==1.3.0', 'requirements.txt'))[0], /dependencies changed/);
  assert.match(msgs(dep('require github.com/x/y v1.2.3', 'go.mod'))[0], /dependencies changed/);
  assert.deepEqual(msgs(dep('  "version": "1.2.0",')), [], 'own version bump');
  assert.deepEqual(msgs(dep('    "node": ">=20.19"')), [], 'engines');
  assert.deepEqual(msgs(dep('    "test": "node --test",')), [], 'scripts');

  const withNote = dep('    "left-pad": "^1.3.0"');
  withNote.set('mem/KEY_DECISIONS.md', [{ line: 1, text: 'Chose left-pad because' }]);
  assert.deepEqual(msgs(withNote), [], 'a recorded decision satisfies it');

  const both = dep('    "left-pad": "^1.3.0"');
  both.set('src/a.js', [{ line: 1, text: 'x' }]);
  assert.equal(checkDocs(both).length, 2, 'code and dependency reminders are separate');
});

test('addedLines: exact line numbers for edits, whole untracked files, none for renames, null outside git', () => {
  const repo = makeRepo({ 'a.txt': 'one\ntwo\nthree\n', 'old.txt': 'same\ncontent\nhere\nfor\nrename\ndetect\n' });
  write(path.join(repo, 'a.txt'), 'one\nTWO\nthree\nfour\n');
  write(path.join(repo, 'new.txt'), 'n1\r\nn2\r\n');
  git(repo, 'mv', 'old.txt', 'renamed.txt');
  const map = addedLines(repo);
  assert.deepEqual(map.get('a.txt'), [{ line: 2, text: 'TWO' }, { line: 4, text: 'four' }]);
  assert.deepEqual(map.get('new.txt').map((r) => r.text), ['n1', 'n2', '']);
  assert.equal(map.has('renamed.txt'), false);
  assert.equal(addedLines(tempDir()), null);
});

test('fingerprint is content addressed: commits do not change it, edits do, mem and state are ignored', () => {
  const repo = makeRepo({ 'a.js': 'one\n', 'mem/N.md': 'n\n' });
  const clean = fingerprint(repo);
  write(path.join(repo, 'a.js'), 'two\n');
  const edited = fingerprint(repo);
  assert.notEqual(edited, clean);
  git(repo, 'commit', '-q', '-am', 'edit');
  assert.equal(fingerprint(repo), edited, 'committing the same content keeps the fingerprint');
  write(path.join(repo, 'mem', 'N.md'), 'changed\n');
  write(path.join(repo, '.aca', 'state', 'x.json'), '{}');
  assert.equal(fingerprint(repo), edited, 'memory and state files are ignored');
  write(path.join(repo, 'new.js'), 'x\n');
  assert.notEqual(fingerprint(repo), edited);
});

test('fingerprint outside git covers the tree on its own and sees edits, new files and deletions', () => {
  const dir = tempDir();
  write(path.join(dir, 'a.js'), 'one');
  const first = fingerprint(dir);
  assert.notEqual(first, fingerprint(tempDir()), 'a tree with files differs from an empty one');

  write(path.join(dir, 'a.js'), 'two, and longer');
  const edited = fingerprint(dir);
  assert.notEqual(edited, first, 'an edit changes it');

  write(path.join(dir, 'src', 'b.js'), 'x');
  const added = fingerprint(dir);
  assert.notEqual(added, edited, 'a new file changes it');

  fs.rmSync(path.join(dir, 'src', 'b.js'));
  assert.equal(fingerprint(dir), edited, 'deleting it again returns to the previous state');

  write(path.join(dir, 'mem', 'N.md'), 'memory');
  write(path.join(dir, '.aca', 'state', 'x.json'), '{}');
  write(path.join(dir, 'node_modules', 'pkg', 'i.js'), 'vendor');
  assert.equal(fingerprint(dir), edited, 'memory, state and vendor folders are ignored');
});

test('fingerprint outside git falls back to file stats', () => {
  const dir = tempDir();
  write(path.join(dir, 'a.txt'), 'one');
  const files = ['a.txt'];
  const first = fingerprint(dir, files);
  write(path.join(dir, 'a.txt'), 'longer content');
  assert.notEqual(fingerprint(dir, files), first);
});
