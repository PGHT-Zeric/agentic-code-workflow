// Wires MCP servers into agent configs by delegating to the pinned `add-mcp` tool,
// which knows every agent's file format. We only back up the files first and report back.

import { run, tailLines } from '../core/proc.js';
import { readText } from '../core/fsx.js';
import { addMcpSpec } from './registry.js';

const TIMEOUT_MS = 180_000;

/** True when the agent's MCP file already names this server (text check, used for previews). */
export function hasServer(agent, name) {
  const text = readText(agent.mcp.file());
  if (!text) return false;
  return text.includes(`"${name}"`) || text.includes(`mcp_servers.${name}]`) || text.includes(`mcp_servers."${name}"`);
}

const agentFlags = (agents) => agents.flatMap((a) => ['-a', a.mcp.id]);

function failure(what, r) {
  const detail = r.error ? r.error.message : tailLines(r.err || r.out, 6);
  return new Error(`add-mcp ${what} failed (exit ${r.code}${r.timedOut ? ', timed out' : ''}): ${detail}`);
}

/** Operation: make sure `server` ({ name, command }) exists in every agent that supports MCP. */
export function addMcpOp(server, agents, { runner = run } = {}) {
  const targets = agents.filter((a) => a.mcp);
  const missing = () => targets.filter((a) => !hasServer(a, server.name));
  return {
    kind: 'mcp',
    target: `mcp:${server.name}`,
    preview() {
      const todo = missing();
      if (!targets.length) return { action: 'skip', note: 'no selected agent supports MCP' };
      return todo.length
        ? { action: 'run', note: `add-mcp: ${todo.map((a) => a.id).join(', ')}` }
        : { action: 'same', note: 'already configured' };
    },
    async apply({ backup }) {
      const todo = missing();
      if (!todo.length) return { action: 'same', note: 'already configured' };
      todo.forEach((a) => backup.save(a.mcp.file()));
      const args = ['-y', addMcpSpec(), server.command, '--name', server.name, '-g', '-y', ...agentFlags(todo)];
      const r = await runner('npx', args, { timeoutMs: TIMEOUT_MS });
      if (r.code !== 0) throw failure('add', r);
      return { action: 'run', note: `wired into ${todo.map((a) => a.name).join(', ')}` };
    },
  };
}

/** Operation: remove `name` from the agents where it is configured. */
export function removeMcpOp(name, agents, { runner = run } = {}) {
  const targets = agents.filter((a) => a.mcp);
  const present = () => targets.filter((a) => hasServer(a, name));
  return {
    kind: 'mcp',
    target: `mcp:${name}`,
    preview() {
      const todo = present();
      return todo.length ? { action: 'remove', note: todo.map((a) => a.id).join(', ') } : { action: 'same', note: 'not configured' };
    },
    async apply({ backup }) {
      const todo = present();
      if (!todo.length) return { action: 'same', note: 'not configured' };
      todo.forEach((a) => backup.save(a.mcp.file()));
      const r = await runner('npx', ['-y', addMcpSpec(), 'remove', name, '-g', '-y', ...agentFlags(todo)], { timeoutMs: TIMEOUT_MS });
      if (r.code !== 0) throw failure('remove', r);
      return { action: 'remove', note: `removed from ${todo.map((a) => a.name).join(', ')}` };
    },
  };
}
