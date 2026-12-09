// `aca task serve`: a small local web page over mem/TASKS.md. It uses the same store functions as the CLI,
// so the page and the commands can never disagree. Loopback only; every API call needs the per-run token.

import http from 'node:http';
import crypto from 'node:crypto';
import { UsageError } from '../core/args.js';
import { addTask, listTasks, setStatus, movePriority, editTask, removeTask, statusOf } from './store.js';
import { PAGE } from './page.js';

const HOST = '127.0.0.1';
const MAX_BODY = 64 * 1024;

const sendJson = (res, code, data) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
};

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) reject(new UsageError('Request too large.'));
      else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new UsageError('Body must be JSON.'));
      }
    });
    req.on('error', reject);
  });
}

/** Apply the fields a page edit may carry: status, priority, title, notes. */
function patchTask(root, id, p) {
  if (p.status !== undefined) setStatus(root, [id], statusOf(p.status));
  if (p.priority !== undefined) movePriority(root, id, p.priority);
  if (p.title !== undefined || p.body !== undefined) editTask(root, id, { title: p.title, body: p.body });
  return { ok: true };
}

async function routeApi(root, req, path) {
  const id = path.split('/')[3];
  if (req.method === 'GET' && !id) return listTasks(root, { all: true });
  if (req.method === 'POST' && !id) return addTask(root, await readJson(req));
  if (req.method === 'PATCH' && id) return patchTask(root, id, await readJson(req));
  if (req.method === 'DELETE' && id) return removeTask(root, [id]);
  throw new UsageError('Unknown request.');
}

/** Only this machine's own page may call the API: right Host (stops DNS rebinding), right Origin, right token. */
function checkOrigin(req, port) {
  const hosts = [`${HOST}:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host ?? '')) return false;
  const origin = req.headers.origin;
  return !origin || hosts.some((h) => origin === `http://${h}`);
}

/** Start the server. Resolves with { server, url, token } once it is listening. */
export function startServer(root, { port = 4173 } = {}) {
  const token = crypto.randomBytes(16).toString('hex');
  const server = http.createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      if (!checkOrigin(req, server.address().port)) return sendJson(res, 403, { error: 'Forbidden' });
      if (req.method === 'GET' && path === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(PAGE.replace('__TOKEN__', token));
      }
      if (!path.startsWith('/api/tasks')) return sendJson(res, 404, { error: 'Not found' });
      if (req.headers['x-aca-token'] !== token) return sendJson(res, 403, { error: 'Forbidden' });
      return sendJson(res, 200, await routeApi(root, req, path));
    } catch (e) {
      return sendJson(res, e instanceof UsageError ? 400 : 500, { error: e.message });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => resolve({ server, token, url: `http://${HOST}:${server.address().port}/` }));
  });
}
