# Using aca

Every command has `--help`. Nothing here needs a network except installing MCP servers.

## The everyday loop

You rarely type `aca` yourself. Your agent does, guided by the skills:

| Skill | Triggers when | It does |
|-------|---------------|---------|
| `aca-start` | A session begins | Loads the brief with `aca ctx`, resumes from the last handoff |
| `aca-plan` | A new project or large feature | Requirements, 2-3 stack options with a recommendation, architecture, data model, roadmap, ADRs; stops for your approval |
| `aca-adopt` | Existing code, first time | Read-only analysis, plan-only `aca init`, records gotchas, no restructuring |
| `aca-build` | Writing or fixing code | Smallest diff, existing patterns, tests with behavior, runs `aca gate` until green |
| `aca-audit` | Before a release or on request | Functional, security, performance and quality audit, fix and re-test, docs and changelog |

With hooks installed the agent also gets a session-start brief and is sent back to fix a
failing gate when it tries to end a turn (details below).

## Commands

### Set up the machine

```
aca install [--agents cursor,codex|all] [--hooks] [--mcp <ids>|--no-mcp] [--no-path] [--dry-run] [--yes]
aca update  [--from <folder>]     re-apply your last install from the source folder (git pull first)
aca doctor  [--json]              check the machine and project, with a fix hint per problem
aca add [<component>]             list or add an MCP server / add-on     aca remove <component>
aca undo [<run-id>] [--list]      restore files from a pre-change backup
aca uninstall                     remove everything aca installed (your own content stays)
```

`install`, `update`, `add`, `remove`, `undo` and `uninstall` all show a plan, ask, and
back up first. `--dry-run` shows the plan only; `--yes` skips the question;
`--json` prints the plan for scripts (add `--yes` to apply).

### Set up a project

```
aca init                 analyze and show the plan (existing code: nothing is written)
aca init --apply         write AGENTS.md, CLAUDE.md, .aca/config.json, mem/ files
aca init --docs          also add docs/PLAN.md, ARCHITECTURE.md, ROADMAP.md (automatic on new projects)
aca init --ci            also add CI workflows (only if the project has none)
aca trust                let hooks run this repo's gate commands (tied to the exact commands)
```

On a new project `init` applies at once; on existing code it only plans until you pass
`--apply`, and it will not touch source, lockfiles, CI, `.gitignore` or existing docs.

### Context and memory

```
aca map                              compact, deterministic project map
aca ctx "<task>"                     matching memory + likely files + verify commands (~500 tokens)
aca mem search "<query>"             index of matching sections (id, type, size, snippet)
aca mem show <id> [--full]           one section
aca mem add decision|gotcha|note "<title>" --body "<text>"
aca mem handoff --task .. --status .. --next .. --blockers ..
aca mem compact [--keep n] [--apply]  move old Status items and done tasks to mem/archive/ (still searchable)
aca task add "<title>" [--priority high|medium|low] [--body "<text>"]
aca task list [--all] [--json]       aca task start <id> [--session <id>]
aca task done <id>...                aca task priority <id> <high|medium|low>
```

Memory is plain Markdown, reviewed in PRs like code:

| File | Holds |
|------|-------|
| `mem/ACTIVE_CONTEXT.md` | Current task, status, next step, blockers (`handoff` edits these sections) |
| `mem/KEY_DECISIONS.md` | Dated decisions with the reason (`add decision`) |
| `mem/GOTCHAS.md` | Traps that cannot be seen in the code (`add gotcha`) |
| `mem/TASKS.md` | The task list with High, Medium and Low priority (`aca task`) |
| `mem/notes/*.md` | Longer notes (`add note`) |
| `mem/archive/*.md` | Old Status items and done tasks, moved word for word by `aca mem compact`; search still finds them |
| `docs/` | Architecture, plan, data model, ADRs |

Search is section-level BM25, so an agent reads a 100-token section instead of a whole
file. Session state (`.aca/state/`: evidence, retry counters, journal) is local and
never committed; permanent knowledge is.

### Tasks

`mem/TASKS.md` is a plain Markdown list you can edit by hand and review in a PR:

```
## High
- [ ] T-001 Fix the login redirect
## Medium
- [~] T-002 Add the export endpoint
## Low
- [x] T-003 Rename the helper
```

`[ ]` is pending, `[~]` in progress, `[x]` done (it stays where it was), `[-]` stopped. New tasks go under
Medium unless you pass `--priority`. A line you write without an id gets the next free one
the next time aca writes the file; ids are never reused. `aca ctx` and the session brief show
how many tasks are open per priority and the top one, and the `aca-start`, `aca-plan` and
`aca-build` skills take tasks from the list, add to it and tick them off.

Manage tasks with `aca task add|list|show|edit|start|done|stop|status|priority|rm`.
`aca task status <id> <pending|in-progress|done|stopped>` sets any status; `list` shows pending
and in-progress tasks, `--all` or `--status stopped` shows the rest. `rm` deletes a task with its
notes (the file is in git, so `git diff` shows what went); removing the highest id can free it for reuse.

**No commands to remember:** run `aca task serve` and open the address it prints (default
`http://127.0.0.1:4173/`, change with `--port`). The page lists tasks by priority, with filters
for open, pending, in progress, complete and stopped; you can add, edit, change status or
priority, and delete (two clicks). It edits the same `mem/TASKS.md`. It listens on this machine
only and every call needs a token made at start, so other websites cannot reach it. Ctrl+C stops it.

Priority matters when agents collide: see "Several agents at once".

### Quality

```
aca gate [--only lint,test,secrets,...] [--strict] [--base <ref>] [--json] [--no-save]
aca budget [--max N]     measure the always-on token cost (your own AGENTS.md text is shown, not counted)
```

The gate runs the commands in `.aca/config.json` (`lint`, `typecheck`, `test`), then
built-in checks on the lines changed since the last commit:

| Check | Looks for | Default |
|-------|-----------|---------|
| `secrets` | Known token formats and private keys | fail |
| `hygiene` | Debug leftovers (`console.log`, `debugger`, `breakpoint()`, ...) and swallowed errors (empty `catch`, `except: pass`) | fail |
| `naming` | Function names longer than 3 words | warn (fail on new projects) |
| `size` | Source files over `gate.limits.fileLines` (400) | warn |
| `docs` | Code changed with no docs/mem update; dependency manifest changed with no recorded reason | warn |

Rules worth knowing:

- Unused imports, type errors and style are left to your own tools: put your linter in
  `commands.lint` and your type checker in `commands.typecheck` and the gate runs them.
  The gate does not reimplement what ESLint, ruff, `tsc` or `go vet` already do.
- Only **added lines** are judged, so old code is never blamed for a new change.
- `skip` means the check could not run (the reason is shown). It is never a pass.
  Outside a git repository the built-in checks skip with "needs a git repository". The hooks
  still notice edits there (by file size and modified time, up to 20,000 files, skipping
  `node_modules`, `dist`, `build` and similar), so your test command still runs.
- A line containing `aca:allow` is exempt (use it for test fixtures, with a reason).
- `--strict` also fails when no test command is configured.
- `--base origin/main` checks the lines a pull request added, for CI. It records no
  evidence and fails loudly if the history is shallow (`fetch-depth: 0` in Actions).
- A passing run records fresh evidence in `.aca/state/`, tied to a fingerprint of the
  working tree; the stop hook skips re-running the gate when nothing changed.
- When `npm test` fails, the gate report shows the first `not ok` subtest in the log when
  it can find one, not only the passing lines at the bottom (which hid the real failure).

## Project config

`.aca/config.json` (created by `aca init`, safe to edit, commit it):

| Key | Meaning |
|-----|---------|
| `commands.test`, `lint`, `typecheck`, `build`, `dev` | Detected commands; `null` = not configured (reported, never guessed) |
| `gate.run` | Which commands the gate and hooks execute, in order |
| `gate.timeoutSec` | Per-command timeout (default 300) |
| `gate.maxRetries` | Times a stop hook may send the agent back to fix the gate (default 3) |
| `gate.secrets` | `true` or `false` |
| `gate.hygiene`, `gate.naming` | `"error"` (fails), `"warn"`, or `"off"`. Any other value is treated as `"error"`, so a typo never disables a check |
| `gate.limits.fileLines` | Source file size limit (default 400) |
| `memory.paths` | Folders searched for memory (default `mem`, `docs`) |
| `context.maxTokens` | Size of the `aca ctx` brief (default 600) |

Changing `commands` or `gate.run` or `gate.timeoutSec` revokes trust; run `aca trust`
again after reviewing the change.

## Hooks and trust

Install with `aca install --hooks` (Cursor, Claude Code, Codex and Gemini CLI):

- **start**: injects a brief of about 300 tokens (commands, active task, last gate result).
- **stop**: if code changed since the session began and since the last green evidence,
  runs the gate. On failure the agent receives a short failure packet and continues, at
  most `gate.maxRetries` times per turn; after that the stop is allowed and the blocker is
  recorded. A fix that makes the gate pass ends the loop at once. When the turn really
  ends it also frees the files the agent had claimed (see "Several agents at once").
- **edit** (Cursor and Claude Code only): runs before the agent changes a file and keeps
  two agents off the same file. See "Several agents at once".

Hooks do nothing unless the repo has `.aca/config.json`, you ran `aca trust`, and the
commands still match what you trusted. They fail open: any internal error answers with an
empty response and exit code 0, so a bug in aca cannot block your agent.

Per-agent notes: Cursor sends the failure as a follow-up message; Codex requires you to
approve new hooks once with `/hooks`; Claude Code and Gemini CLI use their own block
decision. Files with comments (JSON5-style) are not rewritten; aca leaves them
untouched and says so.

### Check the hooks in your agent

The handlers are tested with each agent's documented payloads. On the build machine only
Cursor has run them live (start, stop and edit); the other agents have not. To see it for
yourself (2 minutes):

1. `aca doctor`. It runs each installed hook command through your shell like an agent
   would and fails if the answer is not valid.
2. Turn on the debug log by creating the empty file `~/.aca/hook-debug` (`touch ~/.aca/hook-debug`,
   or `ni ~/.aca/hook-debug` in PowerShell). It needs no restart and works for apps started
   from a menu or dock. Setting `ACA_HOOK_DEBUG=1` before starting the agent from a terminal
   does the same.
3. Open a project where you ran `aca init --apply` and `aca trust`, start a new chat and
   ask for a one-line change.
4. Read `~/.aca/hook-debug.log`. It has one JSON line per call: `event` (`start` when the
   session opens, `stop` when the agent finishes, `edit` before a file is changed),
   `payloadKeys` (what the agent actually sent), `seen` (a few harmless fields), `root` and
   `via` (the project the hook found and which part of the payload or environment named it;
   `root: null` means it found none and did nothing), and `out` (our reply). A `stop` after
   a failing gate carries the failure packet. An `edit` line adds `toolInputKeys` (the
   field names of the edit tool's input, never their values) and `trace` (mode, session,
   the files, and what the guard decided). Lines with empty `payloadKeys` and a temp-folder `cwd` come from `aca doctor`'s
   own test calls, not from your agent.
5. No lines at all means the agent never called the hook. Re-run `aca doctor`, restart
   the agent, and check that your agent version supports hooks.

If `payloadKeys` differs from what the docs promise, that is a bug worth reporting: the
handlers ignore unknown fields, but the gate may be reading the wrong working directory.
Delete `~/.aca/hook-debug` when you are done; the log grows with every call.

To turn hooks off: `aca uninstall` (removes only aca's entries), or `aca undo` to restore
the files from before the install.

## Several agents at once

Two agent chats in the same project can both try to change one file. The **edit guard**
(the `edit` hook, Cursor and Claude Code) stops that:

- The first agent to touch a file owns it until its turn ends. The stop hook frees it.
- In `enforce` mode a second agent that wants the file is **held**: its edit waits, up to
  20 seconds per try, and goes ahead the moment the owner finishes. If the owner is still
  busy the edit is refused with a message that tells the agent to do other work and come
  back later.
- With several agents waiting, the higher task priority goes first (High, then Medium, then
  Low), then whoever asked first. An agent's priority is the priority of the task it took
  with `aca task start <id> --session <id>` (the session brief prints the id). No task
  means Medium.
- Two agents that each own what the other wants are found at once: the one that would go
  last steps back, gives up the files the other needs, and is told to retry later.
- A claim nobody renews expires after 5 minutes, so a chat that is closed without finishing
  cannot lock a file forever.

How it behaves is a setting of **this machine**, not of the repo, so a repository you open
cannot make your agent wait:

| Mode | What it does |
|------|--------------|
| `watch` (default) | Never holds anything. Writes each overlap to the journal, so you can see how often it happens. |
| `enforce` | Holds and orders edits as described above. |
| `off` | Does nothing. |

```
aca lock mode [off|watch|enforce]    show or set the mode (ACA_COORD=<mode> overrides it in one shell)
aca lock status [--json]             who owns which file, who waits, the latest overlaps
aca lock release <file> | --session <id> | --all     free files now (the owner is not stopped)
```

Start in `watch`, look at `aca lock status` after a day of real use, and switch to
`enforce` when the overlaps it lists are real. Run `aca update` after upgrading aca so the
hook is added to an existing install; `aca doctor` tells you when it is missing.

What it does not cover:

- Only edits made with the agent's edit tools are seen. A file written by a terminal command,
  by an agent without hooks (Codex, Gemini CLI, OpenCode and Copilot have no edit guard in
  this version) or by you in an editor is not.
- Subagent calls are not guarded (Cursor marks them, and a parent that waits for its subagent
  must not hold it back). Parallel subagents of one Claude Code session share its session id,
  so they are not told apart.
- The hook runs only where the repo has `.aca/config.json` and you ran `aca trust`.
- Cursor's own protections (deletion, dotfile, outside-the-workspace approvals) are
  unaffected: the guard never approves anything, it only refuses or says nothing.

## MCP servers and add-ons

```
aca add                  list components, their status and token cost
aca add playwright       wire a pinned MCP server into your agents
aca remove playwright
```

Context7 (library docs, about 1,400 tokens per session) is the default. Playwright MCP
costs about 5,300 tokens in every session while installed (25 browser tools): add it
when you test UIs and remove it afterwards. `aca budget` shows the running total.

Optional add-ons, none installed by default:

| Add-on | Kind | Notes |
|--------|------|-------|
| OpenSpec | installed with npm (pinned) | Spec-driven change proposals, on top of `aca-plan` |
| Basic Memory | MCP server | Knowledge graph over Markdown notes. AGPL-3.0: read the caution first |
| Spec Kit | guide | Prints GitHub's own steps; aca installs nothing |
| claude-mem | guide | Prints the vendor's steps and cautions (paid trial, telemetry, background worker) |

Only Context7 and Playwright were run end to end while building aca; for the others the
pinned versions were checked, not exercised.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `aca: command not found` right after install | Open a new terminal (PATH changes apply to new ones), or run `~/.aca/bin/aca` |
| `aca doctor` shows FAIL for a file or folder | Run `aca install` again; it re-creates what is missing |
| Gate says `skip: not configured` | Set `commands.test` in `.aca/config.json` |
| Gate says `skip: needs a git repository` | Built-in checks read git diffs; `git init` if you want them |
| Hooks do nothing in a project | `aca doctor` in the project, then `aca trust`. With the debug log on, `root: null` means the hook found no `.aca/config.json` |
| Hooks stop working after you moved or upgraded Node | `aca update` re-writes the hook commands for the Node you run now |
| An agent reports "being edited by another agent" and the owner is gone | `aca lock status`, then `aca lock release <file>` (or `--session <id>`). The claim also expires on its own after 5 minutes |
| Agents wait on each other more than you want | `aca lock mode watch` (log only) or `off`; `aca lock status` shows who held whom |
| Cursor ignores global standards | Cursor has no global rules file; paste `~/.aca/standards.md` into Settings > Rules |
| Something went wrong during install | `aca undo` restores the files from before the last run |
