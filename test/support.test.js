// The test helpers must not litter the machine they run on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ROOT } from './support.js';

test('temp folders are removed when the process that made them exits', () => {
  const support = pathToFileURL(path.join(ROOT, 'test', 'support.js')).href;
  const script = [
    `import { tempDir, write } from ${JSON.stringify(support)};`,
    "const dir = tempDir('aca-cleanup-');",
    "write(dir + '/deep/er/file.txt', 'x');",
    'process.stdout.write(dir);',
  ].join('\n');

  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(path.basename(r.stdout), /^aca-cleanup-/);
  assert.equal(fs.existsSync(r.stdout), false, `${r.stdout} was left behind`);
  assert.equal(r.stderr, '', 'cleanup should be silent when it works');
});
