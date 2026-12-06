---
name: aca-start
description: Begin a task in a repo that has .aca/. Loads task context (memory, likely files, verify commands) with aca ctx before any code is read or written. Use at the start of any coding task.
---

# Start a task

1. Run `aca ctx "<the task in the user's words>"`. It lists matching memory (ids), likely files and the verify commands in about 600 tokens.
2. Read only what it points to: `aca mem show <id>` for a decision or gotcha, then the listed files. Search wider with `aca mem search "<words>"` or `aca map` only when ctx misses.
3. If `aca ctx` says there is no `.aca/` folder: use the `aca-adopt` skill (existing code) or run `aca init` (empty project). Do not invent a structure.
4. Check `git status` first. Changes you did not make belong to the user: leave them alone and say so.
5. Tasks: ctx shows the open task list (High, Medium, Low). Take the task the user named, else the top one: `aca task start <id> --session <your session id>`. The session brief prints "Your session id"; if it does not, leave `--session` out. When two agents want one file, the higher priority goes first.
6. Before editing, say in one line how you will verify (the Verify commands from ctx). The finish line is `aca gate` with fresh output.
7. Vague, large or multi-part request: use the `aca-plan` skill first. Otherwise continue with `aca-build`.

Rules
- Follow the architecture and naming already in the repo. Do not restructure unasked.
- The Active, Next and Blocked lines in the ctx output are the previous session's handoff. Honour them.
