# Architecture

`aca` is a thin, dependency-free layer that gives every supported coding agent the
same rules, skills, memory, MCP tools and enforced quality gates. It does not
replace the agents or invent new file formats: it wires up open standards and
adds the few pieces that no proven project covers.

Evidence and tool verdicts behind these choices: [RESEARCH.md](RESEARCH.md).
Decisions: [adr/](adr/).

## Principles

1. **Standards first.** `AGENTS.md`, Agent Skills (`SKILL.md`), MCP and hooks are
   already read by every target agent. `aca` writes to those; it adds no format.
2. **Always-on context is tiny and non-inferable.** Exact commands, conventions
   that cannot be guessed from the code, hand-written gotchas. Everything else is
   fetched on demand (`aca ctx`, `aca mem search`, `aca map`).
3. **Enforce, don't ask.** Prose rules are followed unreliably. Quality gates run
   from agent hooks (fast feedback) and CI (backstop), with fresh evidence.
4. **Never force an architecture.** On an existing project `aca` analyzes first,
   plans, and only adds files it owns. It never rewrites code, config or docs.
5. **Zero runtime dependencies.** Node standard library only. Proven tools
   (add-mcp, Context7, gitleaks, osv-scanner, OpenSpec, ...) are integrated by
   pinned version, never re-implemented.

## Layers

```
  Agents      Cursor | Claude Code | Codex | Gemini CLI / Antigravity | OpenCode | Copilot
                 ^ read                  ^ run                          ^ call
  Standards   AGENTS.md (+CLAUDE.md @import)   hooks (start/stop/edit) MCP servers
              ~/.agents/skills, ~/.claude/skills
                 ^ written by                ^ handled by              ^ installed by
  aca CLI     agents/ (adapters)           hooks/ (runtime)          registry/ (+ add-mcp)
              project/ (detect, map, init) memory/ (sections, BM25)  gate/ (checks, evidence)
              core/ (fs, blocks, backup, proc, plan)
  Backstop    CI workflow generated from the same detected commands
```

## Data

| Scope | Path | Content | Committed |
|-------|------|---------|-----------|
| Global | `~/.aca/runtime/` | Copy of the package that hooks execute (no npx at hook time) | n/a |
| Global | `~/.aca/standards.md` | Editable engineering standards rendered into every agent | n/a |
| Global | `~/.aca/trust.json` | Per-repo trust: hash of the commands hooks may run | n/a |
| Global | `~/.aca/backups/<run>/` | Pre-change copies of every file `aca` edits | n/a |
| Global | `~/.aca/state.json` | What was installed where (for doctor, update, uninstall) | n/a |
| Global | `~/.aca/coord-mode` | How the edit guard behaves on this machine: `off`, `watch` (default) or `enforce` | n/a |
| Project | `AGENTS.md` (+ `CLAUDE.md` = `@AGENTS.md`) | Managed block: commands + workflow pointers | yes |
| Project | `.aca/config.json` | Detected commands, gate policy, limits | yes |
| Project | `.aca/state/` | Session baseline, evidence, retry counters, journal, edit claims (`coord/`) | no |
| Project | `mem/` | Permanent knowledge: active context, decisions, gotchas, tasks, notes | yes |
| Project | `docs/` | Plan, architecture, data model, roadmap, ADRs | yes |

Permanent knowledge (`mem/`, `docs/`) is separated from session state
(`.aca/state/`): the first is reviewed in PRs, the second never leaves the machine.

## Commands

```
aca install [--agents a,b] [--hooks] [--mcp ids|--no-mcp] [--no-path] [--dry-run] [--yes]
aca init    [--apply] [--kind greenfield|brownfield] [--docs] [--ci] [--trust]
aca map     [--max N]                 deterministic project map
aca ctx     "<task>" [--max N]        memory hits + likely files, ~500 tokens
aca mem     search|show|list|add|handoff|compact
aca task    add|list|show|edit|start|done|stop|status|priority|rm|serve   task list with High, Medium, Low (mem/TASKS.md)
aca lock    status|release|mode        several agents: who edits what, free a file, guard mode
aca gate    [--only a,b] [--strict] [--base <ref>] [--json]
aca trust   [--yes|--revoke]          allow hooks to run this repo's commands
aca add|remove|list <component>       registry (MCP servers, guided add-ons)
aca doctor  [--json]                  check machine + project, with fix hints
aca budget  [--max N]                 measure always-on token cost
aca update | undo | uninstall         refresh, restore a backup, remove everything
aca hook <agent> <start|stop|edit>    internal: called by agent hooks
```

## Lifecycle mapping

| Phase | Skill | What it does | Mechanism |
|-------|-------|--------------|-----------|
| Pre-production | `aca-plan` | Requirements, 2-3 stack options with a recommendation, architecture, data model, roadmap, ADRs; stops for approval | `docs/`, `aca mem add decision` |
| Existing code | `aca-adopt` | Read-only analysis, detect conventions, record gotchas, no restructuring | `aca map`, `aca init` plan |
| Production | `aca-build` | Small diffs, follow existing conventions, tests with behavior, verify | `aca ctx`, `aca gate` |
| Post-production | `aca-audit` | Functional, security, performance, quality audit; fix and re-test; docs and changelog | `aca gate`, scanners, CI |
| Every session | `aca-start` | Load context incrementally, resume from handoff | start hook, `aca ctx` |

## Enforcement

`start` hook (all four hook-capable agents): injects a brief of about 300 tokens
(commands, active task, last gate result). `stop` hook: if code changed since the
session started and since the last green evidence, run the gate. On failure, send
the agent a short failure packet and let it continue, at most `maxRetries` (3)
times per turn; then allow the stop and record the blocker.

Hooks are user-level but inert unless all of these hold: the repo has
`.aca/config.json`, the repo is trusted (`aca trust`), and the commands still
match the trusted hash. A changed config is untrusted until re-approved.

Hooks fail open: any internal error prints a valid empty response and exits 0, so a
bug in `aca` can never block an agent. Retries are counted by `aca` itself, not by
the agent, and the counter goes stale after 15 minutes.

**Compaction.** `compact` hook (Claude Code `PreCompact`): before a long chat is summarized,
it saves `.aca/state/checkpoint.json` (the uncommitted files). The start hook that follows
(`source: "compact"`) shows them in the brief and keeps the session's gate baseline, so edits
made before the compaction are still gated at the next stop. It never blocks a compaction.
`aca mem compact` is its counterpart for memory files: old Status items and done tasks move
word for word to `mem/archive/`, which stays searchable, through a backed-up plan.

**Edit guard.** `edit` hook (Cursor `preToolUse`, Claude Code `PreToolUse`): before an
agent changes a file, `src/coord/` decides whether another agent session already owns it
(see [ADR 0007](adr/0007-edit-guard-and-task-priority.md)).

- State is small JSON files under `.aca/state/coord/`: `claims/<key>` (who edits which
  file), `waits/<session>` (who is held back), `sessions/<id>` (the task a chat declared).
  Updates run inside short `mkdir`-based critical sections (`core/lockdir.js`), so
  separate hook processes never lose each other's writes.
- A claim ends when the owner's turn ends (the `stop` hook, unless that stop sends the agent
  back to fix the gate) or after 5 minutes without activity. `aborted` and `error` stops
  free it too.
- Order when several agents want one file: task priority (High, Medium, Low; no task is
  Medium), then who asked first, then session id. A waiter keeps its place only while it
  keeps asking (6 seconds); a deadlock is a cycle of waiters, and the member that would go
  last steps back.
- Modes are a machine setting (`~/.aca/coord-mode`, `ACA_COORD` overrides). `watch` is the
  default: it records overlaps in the journal and never holds. `enforce` holds an edit for up
  to 20 seconds per try (the hook's own timeout is 30) and then refuses with words an agent
  can act on; that text never names the command that frees a file.
- Cursor and Claude Code get an explicit allow or deny in their own formats. Cursor treats
  an `allow` like an empty answer (it only acts on `deny`), so the guard approves nothing
  that Cursor's own protections would have asked about.
- Not covered: edits made through a terminal, agents without an edit hook, subagent calls.

**CI backstop.** Hooks only help where they are installed. `aca init --ci` writes a
workflow that runs the same detected commands (lint, typecheck, test, build) and a
security workflow (gitleaks, OSV scanner). Neither assumes `aca` exists on the runner.
To run the built-in checks (secrets, hygiene, naming, size, docs) on a pull request,
add a job that runs `aca gate --base origin/<target>`; this repo's own CI does exactly
that with `node bin/aca.mjs`. `--base` checks only the lines the PR added (diffed
against the merge base, so old code is never blamed) and fails loudly on a shallow
clone instead of silently checking nothing.

## Safety model

- Every write is atomic, backed up first, and idempotent (second run = no diff).
- Content in shared files is wrapped in `aca:begin/end` blocks; text outside the
  block is never modified. CRLF files keep CRLF.
- `install` and `init` build a plan first; `--dry-run` prints it. Brownfield
  `init` is plan-only until `--apply`.
- Third-party installers run only with pinned versions.
- No secrets are written anywhere. The gate scans changed files for secrets.

## Support matrix

| Agent | Instructions | Skills | MCP | Hooks | Tested on the build machine |
|-------|--------------|--------|-----|-------|-----------------------------|
| Cursor | AGENTS.md | `~/.agents/skills` | add-mcp | `~/.cursor/hooks.json` | config files + simulated payloads; real start, stop and edit calls (Windows) |
| Claude Code | CLAUDE.md `@AGENTS.md` | `~/.claude/skills` | add-mcp | `~/.claude/settings.json` | config files + simulated payloads |
| Codex | AGENTS.md | `~/.agents/skills` | add-mcp (TOML) | `~/.codex/hooks.json` (needs `/hooks` trust) | config files + simulated payloads |
| Gemini CLI | GEMINI.md `@AGENTS.md` | `~/.agents/skills` | add-mcp | `~/.gemini/settings.json` | config files + simulated payloads |
| Antigravity | `~/.gemini/GEMINI.md` | `~/.gemini/config/skills` | add-mcp | not in V1 | files only |
| OpenCode | `~/.config/opencode/AGENTS.md` | `~/.agents/skills` | add-mcp | not available | files only |
| Copilot CLI | `~/.copilot/copilot-instructions.md` | `~/.agents/skills` | add-mcp | not in V1 | files only |

Only Cursor and Claude Code get the `edit` hook; the others have start and stop.

"Simulated payloads" means the handler is driven with input in the vendor's
documented format and its output is checked against the documented response shape.
Only Cursor has called the hooks for real on the build machine: start, stop and edit calls
on Windows, many times, each answered with valid JSON and with payload keys that matched
the documentation. One stop was a real block: the gate failed and the failure report went
back to the agent as a follow-up message. For every other agent the first real run happens
on yours. `aca doctor` executes each installed hook command through the platform shell
and checks its answer, and [USAGE.md](USAGE.md#check-the-hooks-in-your-agent) shows
how to watch a real agent call it.

## Module layout

```
bin/aca.mjs            entry
src/core/              fsx, blocks, backup, plan (dry run + apply), proc, git, args, ask, out, paths, template, tokens, root, lockdir
src/project/           detect, map, config, init, ci
src/memory/            sections, search (BM25), store, journal
src/context/           likely files, ctx
src/gate/              run, checks (secrets, hygiene, naming, size, docs), diff, packet, state (evidence), trust
src/agents/            defs (per-agent paths), setup (install plan), hookcfg + hookcmd (hook files),
                       mcp (add-mcp), registry + addons (components), runtime, pathenv, standards, health (doctor), budget
src/hooks/             runtime (start, stop), edit (edit guard hook), payload + shapes (per-agent in/out), brief, session
src/tasks/             store (mem/TASKS.md: add, edit, remove, status, priority, summary), serve + page (local task board)
src/coord/             state (.aca/state/coord), session (who is who), target (which files), claims, rank (order, deadlock), guard (hold), mode
src/cli/               one file per command + main (command table)
skills/                aca-start, aca-plan, aca-build, aca-audit, aca-adopt
templates/             project and global text, CI workflows
registry/              components.json (pinned versions, token cost, caution)
test/                  node:test, temp dirs, sandbox HOME
install.sh|ps1|cmd     thin shims: check Node, then run `aca install`
```

Function names are 2-3 words; source files stay under 400 lines (`gate.limits.fileLines`;
the largest here is about 250). `aca gate` enforces both on the code it manages, on
added lines only.
