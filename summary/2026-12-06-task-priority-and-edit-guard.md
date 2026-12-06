# Task priority and the edit guard: work summary (2026-12-06)

## Goal

Your request, points 3 and 4: tasks need High, Medium and Low priority; and when several agents
run and two of them are about to change the same file, hold them automatically, decide who goes
first, and let the other continue only after the first one has finished.

Your answers to my questions: tasks live in a file (`mem/TASKS.md`); the higher task priority goes
first, then whoever asked first; the first rollout only watches (it writes conflicts down and never
blocks), and I ask you before blocking is turned on.

## What exists

| Area | Result | Where |
|------|--------|-------|
| Task list | `mem/TASKS.md` with `## High`, `## Medium`, `## Low`. `aca task add`, `list`, `start`, `done`, `priority`. Ids (`T-001`) are never reused, lines you write by hand are numbered on the next write, finished tasks stay in place, line endings are kept, every write is locked and atomic | `src/tasks/`, `src/cli/task.js` |
| Session link | The session brief prints "Your session id"; `aca task start <id> --session <id>` ties a chat to a task, so the guard knows that chat's priority | `src/coord/session.js`, `src/context/` |
| Edit guard | A `preToolUse` hook for Cursor and a `PreToolUse` hook for Claude Code on the file-changing tools. The first chat to touch a file owns it until its turn ends (the stop hook frees it). A second chat is held up to 20 s per attempt, then refused in plain words. Order: task priority, then who asked first. Two chats waiting for each other: one steps back | `src/coord/`, `src/hooks/edit.js` |
| Modes | `off`, `watch` (default: logs each overlap once, never holds), `enforce` (holds). A setting of this machine (`~/.aca/coord-mode`), never of the repo. `ACA_COORD` overrides it in one shell | `src/coord/mode.js` |
| `aca lock` | `status` (who owns what, who waits, latest conflicts, `--json`), `release <file> or --session <id> or --all`, `mode [off, watch, enforce]` | `src/cli/lock.js` |
| Skills | `aca-start`: take the task and use your session id. `aca-plan`: put each task on the list with a priority. `aca-build`: `aca task done`, and if an edit is refused do other work, never write the file from a shell. Descriptions unchanged (260 of 300 tokens) | `skills/` |
| Docs | README, `docs/USAGE.md` (Tasks, Several agents at once), `docs/ARCHITECTURE.md`, ADR 0007, 5 new GOTCHAS, 1 new KEY_DECISIONS entry | `docs/`, `mem/` |

Source is now 76 files (5,585 lines, largest 248); tests are 29 files plus 2 helpers (4,314 lines).
Zero runtime dependencies, so no ADR was needed for one.

This repo's own list (`mem/TASKS.md`) is seeded with the 12 open items that were scattered through
`mem/ACTIVE_CONTEXT.md` and earlier summaries: 2 High, 4 Medium, 6 Low. The priorities are my
suggestion. Change one with `aca task priority <id> <high|medium|low>`, or edit the file by hand.

## How it behaves

1. A chat starts; the brief lists the open tasks (High first) and the chat's session id.
2. The agent takes a task: `aca task start T-003 --session <id>`.
3. Before every file edit the hook asks the guard. A free file now belongs to that chat until its
   turn ends.
4. Another chat edits the same file. In `watch` mode the edit goes through and the overlap is
   written down once. In `enforce` mode it waits up to 20 s, then is refused with a message that
   tells the agent to do other work; when the owner's turn ends, the waiters go in order of task
   priority, then request time.
5. Two chats each waiting for a file the other owns: the one that would go last steps back and frees
   only the files someone is waiting for.
6. A claim is dropped when the owner's turn ends, or after 5 minutes without activity.
   `aca lock release` frees one at once and does not stop the owner.

## Evidence

| Check | Result |
|-------|--------|
| `npm test`, Windows 10.0.26300 / Node 22.12 | 343 tests, 342 pass, 0 fail, 1 skipped (symlink needs privileges; the same one as before). 0 temp folders left behind |
| Real parallel processes | 7 tests start separate `aca` processes against one project: one winner on a new file, hold then release, priority over arrival order, deadlock, a stale claim, the lock race, the watch log |
| `aca gate`, whole tree in a git copy (empty base commit) | PASS: test, secrets, hygiene, naming, size, docs (6 pass, 0 fail, 2 skip: lint and typecheck are not configured) |
| `aca gate` in this workspace | PASS (test; the built-in checks skip because the folder is not a git repo) |
| Mutation checks | 20 deliberate breaks of the new code and skill text, each caught by at least one test: stop not releasing, a blocked stop releasing, a crash blocking an edit, subagent calls guarded, the override command leaking into the agent's message, Cursor's answer shape, the matcher missing `StrReplace`, a too-short hook timeout, doctor ignoring a missing edit hook or hiding the mode, six `aca lock` behaviors, `freeClaim` and `releaseAll`, no lock around claims, two skill sentences |
| ESLint (`no-unused-vars`, `no-empty`, `no-debugger`, `no-dupe-keys`, `no-unreachable`, `no-control-regex`) on `bin`, `src`, `test` | 0 problems in the new files. One unused import of mine was found and removed. `src/core/proc.js` still reports `no-control-regex`; that is old, deliberate ANSI stripping and was not touched. A planted error proved the config reports problems |
| Carriage returns in text files | 0 (a planted one was found by the same scan) |
| `aca budget` | 639 of 1,500 tokens; the session brief is 89 of them, so the session id and task line did not move the total |
| `aca doctor` on the real install, after the update | 16 ok, 2 warn (PATH in this terminal, folder is not a git repo; both existed before), 0 fail. "Cursor: edit hook answers with JSON", "Cursor: edit guard is watch" |

## What I found in Cursor's own code (3.31.15)

The hooks documentation does not say these; I read them from the installed app. They are the
reason several first drafts were changed. Details are in ADR 0007 and `mem/GOTCHAS.md`.

- The hook runner acts only on `deny` and `ask`. `allow` is handled like an empty answer, so aca
  cannot skip Cursor's own approvals (deletes, dotfiles, files outside the workspace). `ask` is
  not implemented there, so aca never sends it.
- The text the model sees for a denied call is `user_message`. My first draft put the override
  command there, which would have taught the agent to free its rival. Now one safe text goes in
  both fields and the override exists only in `aca lock release`.
- Cursor's code lists these edit tools: `Write`, `StrReplace`, `MultiStrReplace`, `MultiEdit`,
  `ApplyPatch`, `EditNotebook` and `Delete`. The docs name only `Write` and `Delete`, so the matcher
  names all seven. The live calls below show Cursor 3.31.15 reports a `StrReplace` under the name
  `Write`, so `Write|Delete` would have been enough today; the wider matcher is insurance for an
  update that reports the raw names.
- A subagent's calls carry `parent_tool_call_id`. Without skipping them, a parent chat's subagent
  would be held behind its own parent.

## Rollout

Applied today after a dry run: `aca update --yes`, backup `20261206-064408-4325`
(`aca undo 20261206-064408-4325` restores it). It changed the runtime, the skills `aca-build`,
`aca-plan`, `aca-start`, and added one `preToolUse` entry to `~/.cursor/hooks.json` (the file-changing
tools only, 30 s timeout, not fail-closed). Context7, the other skills, the PATH entry and your
other servers were `same`. The mode is `watch`, so nothing can be held.

To turn only the guard off: `aca lock mode off`. To remove the hook: `aca uninstall`.

## Live check (first calls, watch mode)

The first real calls came from this chat right after the update. They are in `~/.aca/hook-debug.log`,
which records tool names and field names, never values.

| Call | Cursor reported it as | `tool_input` fields | Answer |
|------|-----------------------|---------------------|--------|
| Write of the summary file | `Write` | `file_path`, `content` | allow, claim taken |
| StrReplace on the same file | `Write` | `file_path`, `content` | allow |
| Write of a probe file | `Write` | `file_path`, `content` | allow |
| Delete of the probe file | `Delete` | `file_path` | allow |

- The project was found through `workspace_roots` (`/c:/Users/...`), the session id was the first 8
  characters of the chat id, the mode was `watch`, there were no errors, and every edit and the delete
  went through. `aca lock status` listed both files under "Editing now" for `cursor 8a3f8648 [medium]`.
- Cursor reports edits by type, so a StrReplace arrives as `Write`. The wide matcher stays as insurance.
  `GOTCHAS.md` and ADR 0007 were corrected: I had written that the narrow matcher would miss most edits.
- One hook call in a folder without a project (debug log on) took 130 to 160 ms.
- Not seen yet: an overlap between two chats, the new session brief (task line and session id) in a
  fresh chat, and `ApplyPatch`, `MultiStrReplace`, `EditNotebook`. Seen since: a real `stop` (07:10:55
  UTC) freed the claims (`aca lock status` then listed nothing).
- About the earlier worry that Cursor does not call `stop` for this chat: it does, at 07:02:40 UTC (a
  cancelled question form, status aborted) and 07:10:55 UTC (completed); both freed the claims. It
  requested none at two other turn ends (about 06:54 and 07:03:50 UTC); each was followed within a
  minute by your next message. Best guess, not proven: Cursor skips `stop` when the next message is
  already waiting. Tracked as T-006 in `mem/TASKS.md`.

## Not covered by the guard

- Edits made by a terminal command (`echo > file`, a formatter, `git checkout`).
- Agents without the hook: Codex, Gemini CLI, OpenCode and Copilot CLI (the guard is wired for Cursor
  and Claude Code only).
- A parent chat's subagents (skipped on purpose), and several subagents of one Claude Code session.

## Not verified, and risks

- Blocking (`enforce`) has never run in a live chat. It rests on reading Cursor's code, simulated
  payloads and real parallel processes. Only `watch` has run live (see "Live check").
- Cursor does not call `stop` after every turn (T-006): it skipped it at two turn ends that were
  followed at once by your next message. A claim of a chat whose stop is missing lasts up to 5
  minutes (the stale limit).
- A refused agent may retry in a loop; each attempt waits up to 20 s.
- Every edit tool call in every project on this machine now starts one Node process (about
  0.1 to 0.2 s). In a project without `.aca/` it answers allow at once.
- Cursor's tool and field names may change in an update. `aca doctor` only runs the hook command; it
  cannot see the names Cursor really sends.
- Linux (WSL) was not re-run since 261 tests. Claude Code was not run at all (not installed here).
- There is no `sessionEnd` hook yet, so closing a chat in the middle of an edit leaves its claims
  until they go stale.

## Decisions for you

1. **Turning on blocking.** After some days of parallel chats, `aca lock status` shows what
   `enforce` would have refused. I will ask before changing the mode.
2. **`sessionEnd` hook** to free claims when a chat closes. Small; not done.
3. **Other agents.** Codex and Gemini CLI could get the guard later; their payload shapes have never
   run live. Say if you want that.

## `#rm` report

No `=== added/edited code - start/end ===` markers exist in the workspace, so none were removed.
No TODO, FIXME or debug output in shipped code.
