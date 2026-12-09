// `aca hook <agent> <start|stop|edit>`: called by the agents' hook systems, never by hand.
// Always prints one JSON object and exits 0, so no agent ever treats a hook problem as a block.

import fs from 'node:fs';
import path from 'node:path';
import { acaHome } from '../core/paths.js';
import { HOOK_AGENTS } from '../agents/hookcfg.js';
import { readPayload, findHookRoot } from '../hooks/payload.js';
import { runHook } from '../hooks/runtime.js';
import { asciiJson, allowEdit } from '../hooks/shapes.js';

const EVENTS = ['start', 'stop', 'edit', 'compact'];
const SAFE_FIELDS = ['hook_event_name', 'status', 'loop_count', 'source', 'trigger', 'stop_hook_active', 'cwd', 'workspace_roots', 'tool_name', 'conversation_id', 'session_id', 'generation_id', 'tool_use_id', 'parent_tool_call_id'];

export const usage = `aca hook <${HOOK_AGENTS.join('|')}> <${EVENTS.join('|')}>

Internal. Reads the agent's JSON on stdin and answers in that agent's format.
Set ACA_HOOK_DEBUG=1, or create the empty file ~/.aca/hook-debug, to log each call to
~/.aca/hook-debug.log. The file works for apps started from a menu or dock, which never see
your shell's variables. Delete it when you are done.`;

/** Logging is on for the environment variable or the flag file. */
const debugOn = () => Boolean(process.env.ACA_HOOK_DEBUG) || fs.existsSync(path.join(acaHome(), 'hook-debug'));

/** Debug trail: the keys the agent sent, a few harmless fields, the project found (and how), and what we answered. */
function logCall(entry) {
  try {
    fs.mkdirSync(acaHome(), { recursive: true });
    fs.appendFileSync(path.join(acaHome(), 'hook-debug.log'), `${asciiJson({ at: new Date().toISOString(), ...entry })}\n`);
  } catch {
    // logging must never break a hook
  }
}

/** The shape of an edit tool's input: its keys only. The values are file text and stay out of the log. */
function inputShape(payload) {
  const input = payload.tool_input;
  if (input && typeof input === 'object') return Object.keys(input);
  return input === undefined ? undefined : typeof input;
}

export async function run(argv) {
  const [agent, event] = argv;
  if (!HOOK_AGENTS.includes(agent) || !EVENTS.includes(event)) throw new Error(`bad hook call. Usage: ${usage.split('\n')[0]}`);

  const payload = await readPayload();
  const trace = {};
  let out = event === 'edit' ? allowEdit(agent) : {};
  let error = null;
  try {
    out = await runHook({ agent, event, payload, trace });
  } catch (e) {
    error = e.message;
    process.stderr.write(`aca hook ${agent} ${event}: ${e.message}\n`);
  }
  if (debugOn()) {
    const seen = Object.fromEntries(SAFE_FIELDS.filter((k) => k in payload).map((k) => [k, payload[k]]));
    const { root, via } = findHookRoot(payload);
    logCall({ agent, event, cwd: process.cwd(), payloadKeys: Object.keys(payload), toolInputKeys: inputShape(payload), seen, root, via, trace, out, error });
  }
  process.stdout.write(`${asciiJson(out)}\n`);
  return 0;
}
