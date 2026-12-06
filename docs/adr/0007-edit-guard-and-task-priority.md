# 0007 - Edit guard for several agents, and task priority

Status: accepted, 2026-12-06. The guard ships in `watch` mode; turning on `enforce` is the user's choice.

## Context
Several agent chats can work in one project at the same time and overwrite each other's
changes. The request: when two agents are about to change the same file, hold them, decide
who goes first, and let the other continue only after the first has finished. Tasks also
need High, Medium and Low priority, and the priority decides who goes first.

## Options
1. A lock the agent takes and releases by running `aca` commands (skill driven). It relies on
   the agent following prose, which is the weakness hooks exist to avoid.
2. A hook that runs before each edit, claims the file for the chat and holds or refuses a
   second chat. No cooperation needed; works where the agent has a pre-tool hook that can
   refuse a call.
3. A separate git worktree per agent. The strongest isolation, but it changes how the user
   works and moves the problem to merging. Too big for a first version.

## Decision
Option 2, for Cursor (`preToolUse`) and Claude Code (`PreToolUse`), with these rules:
- A file is claimed by the first chat that touches it and freed when its turn ends. The
  `stop` hook frees it, unless that stop sends the agent back to fix the gate; `aborted` and
  `error` stops free it too. A claim nobody renews expires after 5 minutes.
- Order: task priority, then who asked first, then session id. A waiter keeps its place only
  while it keeps asking. A cycle of waiters is a deadlock: the member that would go last steps
  back and gives up the files the others need.
- The task list is `mem/TASKS.md` (the user chose a file), edited line by line so hand edits
  survive. A chat declares its task with `aca task start <id> --session <id>`; no task is Medium.
- The mode is a setting of the machine (`~/.aca/coord-mode`, `ACA_COORD` overrides), never of
  the repo, because a repo must not be able to make a user's agent wait. Default `watch`:
  record overlaps in the journal, hold nothing. `enforce` holds up to 20 seconds per try
  (the hook timeout is 30) and then refuses with words the agent can act on.
- The hook never approves anything: it refuses an edit or says nothing. Every error, missing
  input or doubt lets the edit through. Cursor gets an explicit `{"permission":"allow"}` and
  Claude Code `{}`, because Cursor's documentation says a permission hook that answers badly
  blocks the action.
- The text an agent is refused with never names the command that frees a file. Only a person
  uses `aca lock release`.

## What this relies on in Cursor
Read from the installed Cursor 3.31.15 (its agent code), not from its documentation, so each
point can change in a release. They are covered by tests where aca controls its side.
- Only `deny` and `ask` are acted on. `allow` takes the same path as an empty answer, so it
  cannot skip Cursor's own approvals (deletion, dotfile, outside-the-workspace). `ask` is
  rejected as "not yet implemented", so aca never sends it.
- The text the model sees for a denied call is `user_message`; `agent_message` is not read for
  `preToolUse`. aca puts the same text in both.
- A call made by a subagent carries `parent_tool_call_id`. The guard skips those calls: the
  parent is usually waiting for its subagent and would otherwise hold it back.
- Edits are reported by tool type. Seen live on 2026-12-06: a `Write` and a `StrReplace` both
  reached the hook as `Write` with `file_path` and `content`, and a `Delete` as `Delete` with
  `file_path`. Cursor's code also lists `StrReplace`, `MultiStrReplace`, `MultiEdit`,
  `ApplyPatch` and `EditNotebook`, so the matcher names all of them in case an update reports raw
  names; the input of those has not been seen. The path is read tolerantly (`file_path`, `path`,
  patch headers, ...) and the debug log records the field names of every call, never their values.

## Consequences
- Not covered: edits made through a terminal command, agents without a pre-edit hook (Codex,
  Gemini CLI, OpenCode, Copilot CLI), subagent calls, and parallel subagents of one Claude Code
  session (they share its session id).
- Cursor may not call `stop` for every chat; the 5-minute expiry is the safety net. A person
  can free a file at once with `aca lock release`, or switch the mode.
- A refused agent may retry in a loop. The refusal text tells it to do other work first.
- Every guarded edit costs one short Node process (about 0.1 to 0.2 seconds).
- Codex and Gemini CLI could get the guard later: the patch parser exists and is tested with
  simulated input only; their hooks are not wired because nothing has run them live.
- The tool and field names matched in the first live calls (`Write`, a `StrReplace` reported as
  `Write`, and `Delete`). Before `enforce` is used for real, a day of `watch` still shows how
  often chats overlap and whether other tools (`ApplyPatch`, `MultiStrReplace`, `EditNotebook`)
  ever arrive.
