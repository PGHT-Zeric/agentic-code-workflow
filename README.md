# aca: one layer for every AI coding agent

Install once. Cursor, Claude Code, Codex, Gemini CLI, OpenCode and Copilot CLI then
share the same engineering standards, skills, project memory, MCP tools and quality
gate, on Windows, Linux and macOS.

`aca` does not replace your agent or invent file formats. It writes to the standards
every agent already reads (`AGENTS.md`, Agent Skills, MCP, hooks) and adds the few
pieces nothing else covers: a small memory search, a quality gate with fresh
evidence, and a safe installer. Zero runtime dependencies (Node standard library only).

On this page: [Overview](#overview) · [Quick user guide](#quick-user-guide) ·
[What it changes on your machine](#what-it-changes-on-your-machine) · [Safety](#safety) ·
[Status and limits](#status-and-limits) · [Development](#development)

## Overview

### The problem

Every agent has its own rules and its own idea of "done", and what one agent learns
stays with that agent. Change agent, or run two at once, and the standards, the context
and the checks change or disappear. `aca` is one thin layer under all of them. You set up
the rules, the memory and the checks once, and each agent reads them in the format it
already understands.

`aca` is not an agent and not a service. It is a command-line tool that runs on your
machine and needs no network of its own (only installing MCP servers does).

### The pieces

| Piece | What it does | Where it lives | Commands |
|-------|--------------|----------------|----------|
| **Standards** | One short rulebook (about 200 tokens) in every agent's global instructions, plus a small block in the project's `AGENTS.md` with your exact commands | `~/.aca/standards.md`, `AGENTS.md` | edit the file; `aca budget` |
| **Skills** | Five workflows an agent loads when the task matches: `aca-start`, `aca-plan`, `aca-adopt`, `aca-build`, `aca-audit` | `~/.agents/skills/aca-*` | none, the agent picks one |
| **Memory and tasks** | Plain Markdown the agent searches by section, so it reads 100 tokens instead of a whole file. A task list with High, Medium and Low priority | `mem/`, `docs/` | `aca ctx`, `aca mem`, `aca task` |
| **Gate** | Your own test, lint and typecheck commands plus five built-in checks on the lines you changed: secrets, hygiene, naming, size, docs. It records fresh evidence | `.aca/config.json`, `.aca/state/` | `aca gate` |
| **Hooks** (optional) | Start: a short project brief. Stop: runs the gate and sends the agent back to fix it. Edit: keeps two agents off the same file (it starts in a log-only `watch` mode) | each agent's hooks file | `aca install --hooks`, `aca trust`, `aca lock` |
| **MCP servers** | Up-to-date library docs (Context7). Others, such as Playwright, on request | each agent's MCP config | `aca add`, `aca remove` |

On an existing project `aca init` analyzes first and only plans; it never rewrites your code.
Always-on cost is about 460 tokens on the machine and 580 to 700 inside a project
(`aca budget`), against a target of 1,500. Context7 adds about 1,400.

### How a session runs

```text
1. You open a chat in a project that has .aca/config.json
     start hook    the agent gets a short brief: commands, active task, last gate result
2. You ask for work
     skills        aca-start loads the context first, then aca-plan, aca-build or aca-audit
     each edit     edit guard: does another agent own this file?     (Cursor, Claude Code)
3. The agent says it is done
     stop hook     did code change? Then run the gate.
                   fails:  the agent gets a short failure report and keeps working
                           (3 tries at most; then the stop is allowed and the blocker is logged)
                   passes: the turn ends and the files it held are released
4. The next session
     memory        decisions, traps, tasks and the next step saved in mem/ are loaded again
```

- The hooks are optional (`aca install --hooks`). Without them the skills and the memory
  still work, but the brief, the gate run and the edit guard then depend on the agent
  following the skill.
- Hooks act only in a project that has `.aca/config.json` and where you ran `aca trust`.
  They fail open: an error inside aca never blocks your agent.
- Hooks only help where they are installed, so `aca init --ci` can also write CI workflows
  (your commands plus a security scan) as a backstop.

### Machine and project

| Scope | You run | It adds |
|-------|---------|---------|
| Once per machine | `aca install` | `~/.aca/` (a runtime copy, the standards, backups), the six skills, one marked block in each agent's global instructions, the Context7 MCP server, and, if you ask, hooks and a PATH entry |
| Once per project | `aca init` | `AGENTS.md` and `CLAUDE.md`, `.aca/config.json`, `mem/ACTIVE_CONTEXT.md`, `mem/KEY_DECISIONS.md`, `mem/GOTCHAS.md`. A new project also gets `docs/PLAN.md`, `docs/ARCHITECTURE.md` and `docs/ROADMAP.md` |

Commit `AGENTS.md`, `CLAUDE.md`, `.aca/config.json`, `mem/` and `docs/`: they are the
project's lasting knowledge, reviewed like code. `.aca/state/` (evidence, claims, journal)
stays on your machine; git ignores it.

### Which agents get what

| Agent | Instructions | Skills | MCP | Hooks |
|-------|:------------:|:------:|:---:|-------|
| Cursor | yes | yes | yes | start, stop, edit guard |
| Claude Code | yes | yes | yes | start, stop, edit guard, compaction checkpoint |
| Codex | yes | yes | yes | start, stop (approve once with `/hooks`) |
| Gemini CLI | yes | yes | yes | start, stop |
| Antigravity, OpenCode, Copilot CLI | yes | yes | yes | none |

`aca` only touches agents it finds on your machine. The exact files are in the
[support matrix](docs/ARCHITECTURE.md#support-matrix); what has been tested live is under
[Status and limits](#status-and-limits).

## Quick user guide

Steps 1 to 3 get you running: install once, add aca to a project, check it. Steps 4 to 8
are for day-to-day use. Windows first, macOS and Linux where they differ.

### 1. Before you start

- Node 20.19 or newer (`node --version`) and, recommended, Git (the gate checks the lines
  you changed).
- At least one agent installed: Cursor, Claude Code, Codex, Gemini CLI, OpenCode or Copilot CLI.
- This repository on your disk (clone or download it), with a terminal open in its folder.

### 2. Install aca (once per machine)

Windows, in PowerShell or cmd:

```
.\install.cmd --dry-run --hooks    # look first: nothing is written
.\install.cmd --hooks              # shows the plan, asks, backs up, installs
```

macOS and Linux:

```
sh install.sh --dry-run --hooks
sh install.sh --hooks
```

`--hooks` adds the hooks (Cursor, Claude Code, Codex, Gemini CLI); leave it out to get
instructions, skills and MCP only. More options: `--agents cursor,codex`, `--no-mcp`,
`--no-path`. The install only touches agents it finds, and it backs up every file it
changes. `.\install.ps1` does the same as `install.cmd` where PowerShell scripts are
allowed. The three shims only check for Node and run `aca install`, so every
`aca install` flag works.

Then open a **new terminal** (so `aca` is on your PATH, or run `~/.aca/bin/aca`) and check:

```
aca doctor      # expect "0 fail"; warnings are hints, not errors
```

Cursor only: Cursor has no global rules file. Paste `~/.aca/standards.md` into
Settings > Rules > User Rules once. The other agents read it from their own files.

Once published to npm: `npm install -g aca-cli`, then `aca install`. It is not published
yet; the package name is `aca-cli` because `aca` is taken on npm.

### 3. Add aca to a project

A new project:

```
mkdir myapp
cd myapp
git init
aca init       # a new project is set up at once
aca trust      # lets hooks run the project's test and lint commands (it asks first)
aca gate       # your first check
```

An existing project:

```
cd myproject
aca init           # analyzes the project and shows a plan; writes nothing
aca init --apply   # writes only aca's own files; your code, lockfiles, CI and docs are untouched
aca trust          # shows the commands hooks may run, then asks (--yes skips the question)
aca gate
```

Shortcut: `aca init --apply --trust` writes the files and trusts the commands in one step.
What `aca init` adds is listed under [Machine and project](#machine-and-project).

A passing gate looks like this:

```
gate · oldapp · f14221fa · 0.9s
skip lint       not configured
skip typecheck  not configured
pass test      npm test 0.4s
pass secrets
pass hygiene
pass naming
pass size
pass docs
PASS (6 pass, 0 fail, 0 warn, 2 skip)
```

`skip` means a check could not run, and the reason is shown; it is never a pass. If `test`
says "not configured", set `commands.test` in `.aca/config.json`. The built-in checks
(secrets, hygiene, naming, size, docs) need a git repository.

### 4. Work with your agent

Open the project in your agent and work as you always do. You rarely type `aca` yourself:
the skills and hooks do it for the agent.

| You want | The agent uses | What it does |
|----------|----------------|--------------|
| Any session to start well | `aca-start` | Loads the brief (`aca ctx`) and resumes from the last handoff |
| A new project or a big feature | `aca-plan` | Requirements, 2-3 options with a recommendation, architecture, roadmap; stops for your approval |
| To work in existing code for the first time | `aca-adopt` | Read-only analysis, records gotchas, no restructuring |
| To write or fix code | `aca-build` | Smallest diff, tests, `aca gate` until green, records decisions |
| A review before a release | `aca-audit` | Functional, security, performance and quality audit; fix and re-test |

A normal task looks like this:

1. The agent starts with the brief (hooks on) or runs `aca ctx "<task>"` (the skill says to).
2. It makes the smallest change that works, adds a test and runs `aca gate`.
3. If it tries to finish while the gate fails, the stop hook sends it back with a short
   report: "aca gate failed (attempt 1/3). Fix the cause, never weaken or delete a test,
   then finish again." After 3 tries it is let go and the blocker is recorded.
4. It saves what the next session needs (`aca mem add decision|gotcha`, `aca mem handoff`)
   and ticks the task (`aca task done`).

### 5. Everyday commands

```
aca ctx "fix the login redirect"          # smallest useful brief: memory, likely files, how to verify
aca gate                                  # run the checks and record fresh evidence
aca task add "Fix login redirect" --priority high   # creates mem/TASKS.md on first use
aca task list                             # open tasks, High first
aca task done T-001
aca mem search "login"                    # find notes by section
aca mem add decision "Use SQLite" --body "One file, no server to run."
aca mem add gotcha "Tests need TZ=UTC" --body "Symptom: dates differ on CI."
aca mem handoff --next "what remains"     # replaces each section you pass: read mem/ACTIVE_CONTEXT.md first
aca mem compact                           # preview moving old status and done tasks to mem/archive/; --apply
aca map                                   # compact project map
aca budget                                # always-on token cost
aca doctor                                # check the machine and the project
```

### 6. Several agents at once

Two chats in one project can try to change the same file. The edit guard (Cursor and
Claude Code) stops that: the first agent to touch a file owns it until its turn ends. In
`enforce` mode a second agent waits (up to 20 seconds per try) and is then refused with a
message to do other work first; the higher-priority task goes first. It starts in `watch`
mode, which holds nothing and only writes overlaps down.

```
aca lock status            # who owns which file, who waits, the latest overlaps
aca lock mode enforce      # start holding (look at status for a day first)
aca lock release <file>    # free a file now
```

More: [Several agents at once](docs/USAGE.md#several-agents-at-once).

### 7. Update, undo, remove

```
aca update --dry-run     # after you pull or change aca's source folder: look first
aca update
aca undo --list          # the backups taken before each install, uninstall, add or remove
aca undo <id>            # put those files back
aca uninstall            # removes only what aca installed
```

A backup holds files, not the folders aca copies (the runtime and the skills): run
`aca install` again to restore those.

### 8. If something is off

| Symptom | Fix |
|---------|-----|
| `aca: command not found` right after install | Open a new terminal, or run `~/.aca/bin/aca` |
| `aca doctor` shows FAIL | Run `aca install` again; it re-creates what is missing |
| Hooks do nothing in a project | `aca doctor` inside it, then `aca trust` |
| Gate says `skip: not configured` | Set `commands.test` in `.aca/config.json` |
| Gate says `skip: needs a git repository` | `git init` |
| An agent reports "being edited by another agent" and the owner is gone | `aca lock status`, then `aca lock release <file>` (a claim also expires after 5 minutes) |
| Something went wrong during an install | `aca undo` |

More: [Troubleshooting](docs/USAGE.md#troubleshooting). Every command and option:
[docs/USAGE.md](docs/USAGE.md). How it is built: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What it changes on your machine

| Path | What | Removed by |
|------|------|------------|
| `~/.aca/` | Private runtime copy, standards file, install record, edit guard mode, backups | `aca uninstall` (backups, trust and an edited standards file are kept) |
| Agent instruction files (`~/.codex/AGENTS.md`, `~/.claude/CLAUDE.md`, ...) | One marked block; your text is untouched | `aca uninstall` |
| `~/.agents/skills/aca-*` (and `~/.claude/skills`) | The six skills | `aca uninstall` |
| MCP config of each agent | Context7, via pinned `add-mcp` | `aca remove context7` |
| `~/.cursor/hooks.json`, `~/.claude/settings.json`, ... | Start and stop hooks (plus the edit guard for Cursor and Claude Code), only with `--hooks` | `aca uninstall` |
| User PATH | `~/.aca/bin`, skip with `--no-path` | `aca uninstall` |

`aca undo` restores the files saved before an install, uninstall, add or remove. The
folders aca copies (runtime, skills) are not part of a backup; `aca install` puts them back.

## Safety

- `install`, `update`, `uninstall`, `add`, `remove` and `init` plan first (`--dry-run` shows
  the plan), back up what they change, write atomically, and a second run changes nothing.
  `aca undo` restores files from those backups. `aca mem`, `aca task` and `aca lock mode`
  are small direct edits with no backup: keep `mem/` in git.
- Hooks are opt-in, do nothing outside a project that has `.aca/config.json`, and run a
  repo's commands only after you run `aca trust`. Editing the commands revokes trust.
- Hooks fail open: an internal error never blocks your agent. Retries are capped (3).
- The edit guard never approves anything: it refuses an edit or says nothing. Its mode is a
  setting of your machine, not of the repo, and it starts in `watch`, which holds nothing.
- No secrets are written anywhere; the gate scans changed lines for them.
- Third-party installers run only at pinned versions.

## Status and limits

Verified on the build machine: Windows and Linux (WSL), full test suite, a real
install into a sandbox home, hook handlers driven with each agent's documented
payloads, the packed npm tarball, and real hook calls from Cursor on Windows (start,
stop and the edit guard; the payloads matched the documentation).

Not verified, and you should know:

- **Only Cursor has run the hooks live.** Its session-start, stop and edit calls ran on
  Windows many times, each answered with valid JSON. One stop was a real block: the hook
  ran the gate (39 seconds), `npm test` failed, the failure report went back to the agent
  as a follow-up message, and the next stop passed. The give-up path (3 failed tries) has
  not been seen live. No other agent has run the hooks; for those the handlers answer the
  documented formats and `aca doctor` executes each installed hook command, but the first
  real run is on your machine. See
  [Check the hooks in your agent](docs/USAGE.md#check-the-hooks-in-your-agent).
- **Cursor does not call `stop` at every turn end.** It skipped it twice when your next
  message was already waiting (a best guess, not proven). The gate then runs at the next
  stop, and edit claims free after at most 5 minutes. Keep CI as the hard gate.
- **The edit guard has run live only in watch mode, for a handful of edits.** Holding and refusing
  (`enforce`) rests on reading Cursor's own code, simulated payloads and real parallel processes;
  no overlap of two chats has been seen live. It ships in watch mode: look at `aca lock status`
  before you switch to `enforce`. See [ADR 0007](docs/adr/0007-edit-guard-and-task-priority.md).
- **macOS** is covered by the CI matrix only; it has not been run yet.
- **Codex** asks you to trust new hooks once (`/hooks`).
- OpenCode, Copilot CLI and Antigravity get instructions, skills and MCP, but no hooks.
- Only Context7 and Playwright were run end to end. The optional add-ons (OpenSpec,
  Basic Memory, Spec Kit, claude-mem) have pinned versions that were checked but not
  exercised; Basic Memory is AGPL.
- The CI workflows have not been seen passing on GitHub yet.

## Development

```
npm test      # node:test, no network, never touches your real home, cleans up its temp folders
npm run gate  # aca checks its own changed lines
```

Design notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), research and sources:
[docs/RESEARCH.md](docs/RESEARCH.md), decisions: [docs/adr/](docs/adr/).

MIT licensed. See [LICENSE](LICENSE).
# agentic-code-workflow
