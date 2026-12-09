# Key decisions

One section per decision: `## YYYY-MM-DD Title`, then what was decided, why, and what it costs.
Add with `aca mem add decision "<title>" --body "<text>"`.

## 2026-12-05 Gate judges added lines only; skip is never pass

Built-in checks read only lines added since the last commit (or since the merge base with --base), so old code is never blamed for a new change. A check that cannot run reports skip with the reason; it is never counted as a pass. Cost: outside git the built-in checks skip entirely.

## 2026-12-05 Built-in checks stay small; linters do the rest

The gate owns secrets, debug leftovers, swallowed errors, naming, size and docs reminders. Unused imports, types and style are left to the project's own linter and type checker, which the gate runs through commands.lint and commands.typecheck. Reimplementing them would add code for a worse result.

## 2026-12-05 Package is aca-cli, command is aca

The name aca is taken on npm. The package is aca-cli (one bin entry, aca), so npx aca-cli resolves it. Renaming later only touches package.json and the docs.

## 2026-12-05 Installers are thin shims; no remote one-liner yet

install.sh, install.ps1 and install.cmd only check for Node and run aca install from the checkout, so every flag works the same everywhere and there is one code path to test. A curl-or-irm one-liner needs a hosted release or an npm publish, which has not been decided.

## 2026-12-05 Generated CI runs project commands, not aca

aca init --ci writes a workflow from the detected commands plus a gitleaks and OSV security workflow. It does not assume aca exists on the runner. A project that wants the built-in checks in CI adds a job running aca gate --base origin/<target> (this repo does).

## 2026-12-05 Outside git, edits are noticed by file size and time

Why: this workspace, and many real projects, are not git repos, and the hooks must still notice edits. What: the fingerprint is a hash of sorted path + size + modified time for up to 20,000 files (vendor and build folders skipped; mem/ and .aca/state ignored). Built-in checks that read git diffs still skip there. Alternatives: require git (hooks stay inert outside it); a manifest stored per session (exact, but more state and code). Known gaps: a rewrite that keeps both size and time is not seen; trees above 20,000 files are only partly covered.

## 2026-12-06 Edit guard: a hook that claims files per chat, watch mode first

Why: several agent chats in one project overwrite each other, and the user wants the second one held until the first finishes, with task priority deciding who goes first. What: an edit hook (Cursor preToolUse, Claude Code PreToolUse) claims each file for the chat until its turn ends (stop hook), holds or refuses a second chat in enforce mode, orders waiters by task priority then arrival, breaks deadlocks, and expires claims after 5 minutes. Tasks are a plain file, mem/TASKS.md, with High, Medium and Low sections. The mode is a machine setting (default watch: log overlaps, hold nothing), never a repo setting; enforce is turned on only by the user. Alternatives: agent-run lock commands (relies on the agent obeying prose), a worktree per agent (changes the user's workflow). Cost: one Node process per guarded edit, no coverage of terminal edits, hook-less agents or subagents. Details and the Cursor facts it depends on: docs/adr/0007-edit-guard-and-task-priority.md.

## 2026-12-09 Token saving: archive memory, checkpoint chat compaction

aca mem compact moves the oldest Status items of mem/ACTIVE_CONTEXT.md (all but --keep, default 6) and done tasks of mem/TASKS.md word for word to mem/archive/<month>.md, through a backed-up plan. Nothing is summarized or deleted, and archived text stays in the BM25 index (type archive). Gotchas, decisions and notes are never compacted: they are read one section at a time, so their size costs nothing until asked for. Task ids count archived ids too (archivedTaskMax), so an archived id is never reused. Claude Code gets a compact hook (PreCompact): it saves .aca/state/checkpoint.json, and the start with source compact shows those files and keeps the gate baseline instead of resetting it. Before this, an edit made before an auto-compaction in the middle of a turn was never gated.
