# aca: one layer for every AI coding agent

Install once. Cursor, Claude Code, Codex, Gemini CLI, OpenCode and Copilot CLI then
share the same engineering standards, skills, project memory, MCP tools and quality
gate, on Windows, Linux and macOS.

`aca` does not replace your agent or invent file formats. It writes to the standards
every agent already reads (`AGENTS.md`, Agent Skills, MCP, hooks) and adds the few
pieces nothing else covers: a small memory search, a quality gate with fresh
evidence, and a safe installer. Zero runtime dependencies (Node standard library only).

## What you get

| Need | How |
|------|-----|
| Same rules in every agent | One standards file rendered into each agent's global instructions |
| A workflow for the whole lifecycle | Five skills: `aca-start`, `aca-plan`, `aca-build`, `aca-audit`, `aca-adopt` |
| Memory that survives sessions | Markdown in `mem/` and `docs/`, searched by section (`aca ctx`, `aca mem`) |
| Code that is actually checked | `aca gate`: your tests/lint plus secrets, hygiene, naming, size, docs checks |
| Enforcement, not reminders | Optional hooks send the agent back to fix a failing gate when it tries to stop |
| A task list with priority | `mem/TASKS.md` with High, Medium and Low sections (`aca task`) |
| Several agents, no collisions | An edit guard (Cursor, Claude Code): one agent per file at a time, the higher-priority task first. It starts in watch mode, which only logs overlaps (`aca lock`) |
| Safe on existing projects | `aca init` analyzes first and only plans; it never rewrites your code |
| Up-to-date library docs | Context7 MCP server (optional, about 1,400 tokens) |

Always-on cost is about 460 tokens on the machine and about 670 inside a project (`aca budget`),
against a target of 1,500.

## Install

Requires Node 20.19 or newer. Git is recommended (the gate looks at changed lines).

```
git clone <this repo> && cd <this repo>

./install.sh        # macOS, Linux
.\install.ps1       # Windows PowerShell
install.cmd         # Windows cmd
```

The shims only check for Node and run `aca install`, so every flag works:
`./install.sh --dry-run`, `--hooks`, `--agents cursor,codex`, `--no-mcp`, `--no-path`.

Once published to npm: `npm install -g aca-cli`, then `aca install`. It is not
published yet; the package name is `aca-cli` because `aca` is taken on npm.

`aca install` always shows the plan first, asks, backs up every file it changes, and
only touches agents it finds on your machine. Run it with `--dry-run` to look without
touching anything. Open a new terminal afterwards so `aca` is on your PATH (or run
`~/.aca/bin/aca`).

## Quick start

```
aca install --dry-run   # what would change on this machine?
aca install --hooks     # apply (it asks first); --hooks adds the enforcement hooks

cd your-project
aca init                # analyze + plan (existing code: plan only)
aca init --apply        # write AGENTS.md, .aca/config.json, mem/ files
aca trust               # let hooks run this repo's test/lint commands (asks first; --yes skips the question)
aca gate                # run checks and record evidence
```

Then work normally. The skills trigger from their descriptions; with hooks on, the
agent starts each session with a short project brief and is sent back to fix a failing
gate when it tries to finish a turn.

More: [docs/USAGE.md](docs/USAGE.md).

## What it changes on your machine

| Path | What | Removed by |
|------|------|------------|
| `~/.aca/` | Private runtime copy, standards file, install record, edit guard mode, backups | `aca uninstall` (backups, trust and an edited standards file are kept) |
| Agent instruction files (`~/.codex/AGENTS.md`, `~/.claude/CLAUDE.md`, ...) | One marked block; your text is untouched | `aca uninstall` |
| `~/.agents/skills/aca-*` (and `~/.claude/skills`) | The five skills | `aca uninstall` |
| MCP config of each agent | Context7, via pinned `add-mcp` | `aca remove context7` |
| `~/.cursor/hooks.json`, `~/.claude/settings.json`, ... | Start and stop hooks (plus the edit guard for Cursor and Claude Code), only with `--hooks` | `aca uninstall` |
| User PATH | `~/.aca/bin`, skip with `--no-path` | `aca uninstall` |

`aca undo` restores any file from the backup taken before a change.

Cursor has no global rules file, so its standards come from the session-start hook;
to make them permanent, paste `~/.aca/standards.md` into Cursor Settings > Rules.

## Safety

- Every write is planned, backed up, atomic and idempotent (a second run changes nothing).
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
  Windows many times, each answered with valid JSON. A real blocked stop (a failing gate
  sending the agent back) has not been seen live, and no other agent has run them; for those
  the handlers answer the documented formats and `aca doctor` executes each installed hook
  command, but the first real run is on your machine. See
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
- The CI workflows have not run on GitHub yet.

## Development

```
npm test      # node:test, no network, never touches your real home, cleans up its temp folders
npm run gate  # aca checks its own changed lines
```

Design notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), research and sources:
[docs/RESEARCH.md](docs/RESEARCH.md), decisions: [docs/adr/](docs/adr/).

MIT licensed. See [LICENSE](LICENSE).
