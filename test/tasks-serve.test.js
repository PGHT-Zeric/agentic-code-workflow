import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import http from 'node:http';
import { tempDir, write } from './support.js';
import { startServer } from '../src/tasks/serve.js';
import { addTask, listTasks } from '../src/tasks/store.js';

function project() {
  const root = tempDir('aca-serve-');
  write(path.join(root, '.aca', 'config.json'), '{}\n');
  return root;
}

async function boot(t) {
  const root = project();
  const { server, url, token } = await startServer(root, { port: 0 });
  t.after(() => server.close());
  const call = async (method, p, body, headers = {}) => {
    const r = await fetch(new URL(p, url), { method, headers: { 'content-type': 'application/json', 'x-aca-token': token, ...headers }, body: body && JSON.stringify(body) });
    return { code: r.status, data: await r.json() };
  };
  return { root, url, token, call };
}

test('the page loads with the token and the api lists, adds, edits, changes status and removes', async (t) => {
  const { root, url, token, call } = await boot(t);
  const page = await (await fetch(url)).text();
  assert.ok(page.includes(token) && !page.includes('__TOKEN__'));
  assert.equal((await call('POST', '/api/tasks', { title: 'Write docs', priority: 'high' })).data.id, 'T-001');
  assert.equal((await call('PATCH', '/api/tasks/T-001', { status: 'stopped' })).code, 200);
  assert.equal((await call('PATCH', '/api/tasks/T-001', { title: 'Write the docs', body: 'notes', priority: 'low', status: 'in-progress' })).code, 200);
  const [task] = (await call('GET', '/api/tasks')).data;
  assert.deepEqual(task, { id: 'T-001', title: 'Write the docs', priority: 'low', status: 'doing', body: 'notes' });
  assert.equal((await call('DELETE', '/api/tasks/T-001')).code, 200);
  assert.deepEqual(listTasks(root, { all: true }), []);
});

test('bad input is a 400 with a message, not a crash', async (t) => {
  const { call } = await boot(t);
  assert.equal((await call('POST', '/api/tasks', { title: ' ' })).code, 400);
  const bad = await call('PATCH', '/api/tasks/T-009', { status: 'done' });
  assert.equal(bad.code, 400);
  assert.match(bad.data.error, /No task/);
  assert.equal((await call('PATCH', '/api/tasks/T-009', { status: 'later' })).code, 400);
});

test('no token, a foreign Origin or a foreign Host is refused', async (t) => {
  const { root, call } = await boot(t);
  addTask(root, { title: 'keep me' });
  assert.equal((await call('GET', '/api/tasks', undefined, { 'x-aca-token': 'wrong' })).code, 403);
  assert.equal((await call('DELETE', '/api/tasks/T-001', undefined, { origin: 'http://evil.example' })).code, 403);
  assert.equal(listTasks(root).length, 1);
  const port = (await boot(t)).url.match(/:(\d+)/)[1];
  const code = await new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/', headers: { host: 'evil.example' } }, (r) => { r.resume(); resolve(r.statusCode); });
  });
  assert.equal(code, 403);
});
