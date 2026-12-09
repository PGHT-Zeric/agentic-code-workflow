---
name: aca-tasks
description: Add, show, edit, remove tasks and set their status in mem/TASKS.md with aca task. Use when asked to track or update tasks.
---

# Manage tasks

The list is `mem/TASKS.md`. Always use the commands below, not hand edits, so ids and locks stay correct.

- See: `aca task list` (pending and in progress), `aca task list --all`, `aca task list --status stopped`, `aca task show <id>`
- Add: `aca task add "<title>" [--priority high|medium|low] [--body "<notes>"]`
- Edit: `aca task edit <id> [--title "<text>"] [--body "<text>"]`, `aca task priority <id> <level>`
- Status: `aca task start <id>` (in progress), `aca task done <id>...`, `aca task stop <id>...`, or `aca task status <id> <pending|in-progress|done|stopped>` to reopen
- Web page for the user: `aca task serve` (Ctrl+C stops it); tell the user the address it prints
- Remove: `aca task rm <id>...` only when the user asks; prefer `done` or `stop` to keep history

Rules
- Change only the tasks the user named. Show the resulting `aca task list` afterwards.
- Stopped means the user decided not to do it for now; do not pick it up unasked.
