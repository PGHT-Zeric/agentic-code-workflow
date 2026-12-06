import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, runShell, which, tailLines, failureTail, stripAnsi } from '../src/core/proc.js';

test('run captures output and exit code', async () => {
  const ok = await run(process.execPath, ['-e', 'console.log("hi")']);
  assert.equal(ok.code, 0);
  assert.equal(ok.out.trim(), 'hi');
  const bad = await run(process.execPath, ['-e', 'console.error("no"); process.exit(3)']);
  assert.equal(bad.code, 3);
  assert.match(bad.err, /no/);
});

test('run passes stdin through', async () => {
  const r = await run(process.execPath, ['-e', 'process.stdin.pipe(process.stdout)'], { input: 'ping' });
  assert.equal(r.out, 'ping');
});

test('a timeout kills the process and reports it', async () => {
  const started = Date.now();
  const r = await run(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)'], { timeoutMs: 400 });
  assert.equal(r.timedOut, true);
  assert.ok(Date.now() - started < 10000);
});

test('a missing program resolves with code 127, not a throw', async () => {
  const r = await run('definitely-not-a-program-xyz', []);
  assert.equal(r.code, 127);
  assert.ok(r.error);
});

test('runShell handles shell syntax', async () => {
  const r = await runShell(`"${process.execPath}" -e "console.log(1+1)"`);
  assert.equal(r.out.trim(), '2');
});

test('npm resolves on every platform (Windows .cmd shim)', async () => {
  const r = await run('npm', ['--version']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out.trim(), /^\d+\.\d+\.\d+/);
});

test('which finds node and rejects unknown names', () => {
  assert.ok(which('node'));
  assert.equal(which('definitely-not-a-program-xyz'), null);
});

test('tailLines and stripAnsi clean output', () => {
  assert.equal(stripAnsi('\u001b[31mred\u001b[0m'), 'red');
  assert.equal(tailLines('a\n\nb\nc\n', 2), 'b\nc');
});

test('failureTail surfaces the first failing subtest, not only the passing lines at the end', () => {
  const passingEnd = Array.from({ length: 50 }, (_, i) => `ok ${i + 300} - fine`).join('\n');
  const out = `not ok 5 - broken\n  AssertionError: nope\n${passingEnd}\n# fail 1`;
  assert.match(failureTail(out), /not ok 5 - broken/);
  assert.match(failureTail(out), /AssertionError: nope/);
  assert.doesNotMatch(tailLines(out, 10), /not ok 5/);
  assert.equal(failureTail('line1\nline2\nline3\n', { keep: 2 }), 'line2\nline3');
});
