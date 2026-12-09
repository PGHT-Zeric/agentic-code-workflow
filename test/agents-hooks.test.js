import test from 'node:test';
import assert from 'node:assert/strict';
import { hookLine, pickNode, hookSpec } from '../src/agents/hookcmd.js';
import { addHooks, stripHooks, findHooks, isOurs, HOOK_AGENTS } from '../src/agents/hookcfg.js';

const WIN = { platform: 'win32', node: 'node', script: 'C:\\Users\\me\\.aca\\runtime\\bin\\aca.mjs' };
const NIX = { platform: 'linux', node: 'node', script: "/home/o'neil/.aca/runtime/bin/aca.mjs" };
const clone = (x) => JSON.parse(JSON.stringify(x));

// The hooks each agent gets. `edit` (the pre-tool guard) is only for the two agents that document one; `compact` only for Claude Code.
const KEYS = { cursor: ['start', 'stop', 'edit'], claude: ['start', 'stop', 'edit', 'compact'], codex: ['start', 'stop'], gemini: ['start', 'stop'] };
const flags = (agent, on) => Object.fromEntries(KEYS[agent].map((key) => [key, on]));

test('hookLine quotes for Windows shells and POSIX shells', () => {
  assert.equal(hookLine(WIN, 'cursor', 'stop'), 'node "C:\\Users\\me\\.aca\\runtime\\bin\\aca.mjs" hook cursor stop');
  assert.equal(hookLine(NIX, 'codex', 'start'), "node '/home/o'\\''neil/.aca/runtime/bin/aca.mjs' hook codex start");
  assert.equal(hookLine({ ...NIX, node: '/opt/node 22/bin/node' }, 'gemini', 'stop'), "'/opt/node 22/bin/node' '/home/o'\\''neil/.aca/runtime/bin/aca.mjs' hook gemini stop");
});

test('pickNode prefers bare node when PATH has the running binary', () => {
  assert.equal(pickNode({ platform: 'linux', exec: '/usr/bin/node', onPath: '/usr/bin/node' }), 'node');
  assert.equal(pickNode({ platform: 'linux', exec: '/opt/n/bin/node', onPath: '/usr/bin/node' }), '/opt/n/bin/node');
  assert.equal(pickNode({ platform: 'linux', exec: '/opt/n/bin/node', onPath: null }), '/opt/n/bin/node');
  assert.equal(pickNode({ platform: 'win32', exec: 'C:\\Program Files\\nodejs\\node.exe', onPath: 'c:\\program files\\nodejs\\node.EXE' }), 'node');
  assert.equal(pickNode({ platform: 'win32', exec: 'C:\\Program Files\\nodejs\\node.exe', onPath: null }), 'node', 'spaces cannot be quoted for both shells');
  assert.equal(pickNode({ platform: 'win32', exec: 'D:\\tools\\node.exe', onPath: null }), 'D:\\tools\\node.exe');
});

test('hookSpec points at the runtime copy', () => {
  const spec = hookSpec({ platform: 'linux', node: 'node' });
  assert.match(spec.script.replace(/\\/g, '/'), /\.aca\/runtime\/bin\/aca\.mjs$|runtime\/bin\/aca\.mjs$/);
});

test('cursor: documented shape, no Cursor-side loop cap on stop', () => {
  const cfg = addHooks({}, 'cursor', WIN);
  assert.equal(cfg.version, 1);
  assert.deepEqual(cfg.hooks.sessionStart, [{ command: hookLine(WIN, 'cursor', 'start'), timeout: 20 }]);
  assert.deepEqual(cfg.hooks.stop, [{ command: hookLine(WIN, 'cursor', 'stop'), timeout: 900, loop_limit: null }]);
});

test('cursor: the edit guard watches only the file-changing tools and outlasts its own hold', () => {
  const cfg = addHooks({}, 'cursor', WIN);
  const tools = 'Write|StrReplace|MultiStrReplace|MultiEdit|ApplyPatch|EditNotebook|Delete';
  assert.deepEqual(cfg.hooks.preToolUse, [{ command: hookLine(WIN, 'cursor', 'edit'), timeout: 30, matcher: tools }]);
  for (const tool of ['Write', 'StrReplace', 'Delete']) assert.match(tool, new RegExp(`^(${tools})$`), `${tool} is guarded`);
  for (const tool of ['Shell', 'Read', 'Grep', 'Task', 'MCP:search']) assert.doesNotMatch(tool, new RegExp(`^(${tools})$`), `${tool} is not an edit`);
  assert.ok(cfg.hooks.preToolUse[0].timeout * 1000 > 20_000, 'the hook timeout must be longer than the longest hold');
  assert.equal(cfg.hooks.preToolUse[0].failClosed, undefined, 'a crashed guard must let the edit through');
});

test('claude: exec form with args, no shell quoting involved', () => {
  const cfg = addHooks({}, 'claude', WIN);
  assert.deepEqual(cfg.hooks.SessionStart, [{ hooks: [{ type: 'command', command: 'node', args: [WIN.script, 'hook', 'claude', 'start'], timeout: 20 }] }]);
  assert.deepEqual(cfg.hooks.Stop[0].hooks[0].args, [WIN.script, 'hook', 'claude', 'stop']);
  assert.deepEqual(cfg.hooks.PreToolUse, [{ matcher: 'Edit|Write|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: 'node', args: [WIN.script, 'hook', 'claude', 'edit'], timeout: 30 }] }]);
});

test('codex and gemini get no edit hook: their edit-tool input is not wired yet', () => {
  for (const agent of ['codex', 'gemini']) {
    const text = JSON.stringify(addHooks({}, agent, WIN));
    assert.ok(!text.includes(`hook ${agent} edit`) && !text.includes(`"hook","${agent}","edit"`), agent);
    assert.ok(!text.includes('PreToolUse') && !text.includes('BeforeTool'), agent);
  }
});

test('codex: matcher on start, commandWindows only on Windows', () => {
  const win = addHooks({}, 'codex', WIN);
  assert.equal(win.hooks.SessionStart[0].matcher, 'startup|resume');
  assert.equal(win.hooks.Stop[0].matcher, undefined);
  assert.equal(win.hooks.Stop[0].hooks[0].commandWindows, hookLine(WIN, 'codex', 'stop'));
  const nix = addHooks({}, 'codex', NIX);
  assert.equal(nix.hooks.Stop[0].hooks[0].commandWindows, undefined);
  assert.equal(nix.hooks.Stop[0].hooks[0].command, hookLine(NIX, 'codex', 'stop'));
});

test('gemini: AfterAgent for stop, timeouts in milliseconds', () => {
  const cfg = addHooks({}, 'gemini', NIX);
  assert.equal(cfg.hooks.AfterAgent[0].hooks[0].timeout, 900_000);
  assert.equal(cfg.hooks.SessionStart[0].hooks[0].timeout, 20_000);
  assert.equal(cfg.hooks.AfterAgent[0].hooks[0].name, 'aca-stop');
});

for (const agent of HOOK_AGENTS) {
  test(`${agent}: add is idempotent and keeps the user's hooks and settings`, () => {
    // The user already has a tool hook on the same event name aca uses for its edit guard: both must live side by side.
    const user = agent === 'cursor'
      ? { version: 1, hooks: { stop: [{ command: 'my-own-stop.sh' }], afterFileEdit: [{ command: 'fmt.sh' }], preToolUse: [{ command: 'my-guard.sh', matcher: 'Shell' }] } }
      : { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo user' }] }], AfterAgent: [{ hooks: [{ type: 'command', command: 'echo mine' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo guard' }] }] } };
    const once = addHooks(clone(user), agent, WIN);
    const twice = addHooks(clone(once), agent, WIN);
    assert.deepEqual(twice, once);
    assert.deepEqual(findHooks(once, agent), flags(agent, true));
    const text = JSON.stringify(once);
    assert.ok(text.includes('my-own-stop.sh') || text.includes('echo user') || text.includes('echo mine'), 'user hook survived');
    assert.ok(text.includes('my-guard.sh') || text.includes('echo guard'), 'the user\'s own tool hook survived');
    assert.equal(once.theme, user.theme);
  });

  test(`${agent}: strip restores the original config`, () => {
    const user = agent === 'cursor'
      ? { version: 1, hooks: { stop: [{ command: 'my-own-stop.sh' }], preToolUse: [{ command: 'my-guard.sh', matcher: 'Shell' }] } }
      : { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo user' }] }], AfterAgent: [{ hooks: [{ type: 'command', command: 'echo mine' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo guard' }] }] } };
    const back = stripHooks(addHooks(clone(user), agent, WIN), agent);
    assert.deepEqual(back, user);
  });

  test(`${agent}: strip on an empty config leaves no residue`, () => {
    const back = stripHooks(addHooks({}, agent, WIN), agent);
    assert.equal(back.hooks, undefined);
    assert.deepEqual(findHooks(back, agent), flags(agent, false));
  });

  test(`${agent}: a moved runtime replaces the old entry instead of adding one`, () => {
    const moved = { ...WIN, script: 'D:\\elsewhere\\runtime\\bin\\aca.mjs' };
    const cfg = addHooks(addHooks({}, agent, WIN), agent, moved);
    const counts = Object.values(cfg.hooks).map((list) => list.length);
    assert.deepEqual(counts, KEYS[agent].map(() => 1));
    assert.ok(JSON.stringify(cfg).includes('elsewhere'));
    assert.ok(!JSON.stringify(cfg).includes('C:\\\\Users'));
  });
}

test('a group that mixes the user\'s hook and ours keeps the user\'s hook', () => {
  const mixed = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo user' }, { type: 'command', command: 'node', args: [WIN.script, 'hook', 'claude', 'stop'] }] }] } };
  const cleaned = stripHooks(clone(mixed), 'claude');
  assert.deepEqual(cleaned.hooks.Stop, [{ hooks: [{ type: 'command', command: 'echo user' }] }]);
});

test('isOurs only matches aca hook commands', () => {
  assert.ok(isOurs({ command: 'node "C:\\x\\aca.mjs" hook cursor stop' }));
  assert.ok(isOurs({ command: 'node', args: ['/x/aca.mjs', 'hook', 'claude', 'start'] }));
  assert.ok(!isOurs({ command: 'node build.mjs hook' }));
  assert.ok(!isOurs({ command: 'aca.mjs' }));
  assert.ok(!isOurs(null));
});
