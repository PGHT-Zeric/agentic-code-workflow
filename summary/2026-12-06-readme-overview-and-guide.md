# README: overview and quick user guide (2026-12-06)

## What changed

`README.md` was rewritten so the front page now explains the system and shows how to use it.

| Part | What it holds |
|------|---------------|
| Overview | The problem aca solves; the six pieces in one table (standards, skills, memory and tasks, gate, hooks, MCP); a diagram of how one session runs (start brief, edit guard, stop hook and gate, next session); what `aca install` and `aca init` add; which agent gets which hooks |
| Quick user guide | 8 steps. Steps 1 to 3 get you running (before you start, install, add to a project). Steps 4 to 8 are daily use (work with your agent, everyday commands, several agents, update and undo, troubleshooting table) |
| Kept | What it changes on your machine, Safety, Status and limits, Development |

Two other files changed in this task: `docs/ARCHITECTURE.md` (the support matrix still said Cursor had
made "one real `stop` call", see below) and `mem/` (status, one gotcha, two task notes). No source code
changed in this task.

## What was checked

| Check | Result |
|-------|--------|
| Relative links and anchors in the README (GitHub-style slugs, against the headings of the linked files) | 19 checked, 0 broken |
| Command lines in the README code blocks: the command, the subcommand (`mem`, `task`, `lock`) and every `--flag` against each command's own usage text | 32 checked, 0 problems |
| Real output: install (dry run and applied), doctor, init on a new and an existing project, trust, gate, run in a throwaway home | The sample gate output and messages in the guide are copied from it. The real home was unchanged afterwards (hooks, MCP, trust, skills, PATH, backups, runtime) |
| Token numbers (`aca budget`) | machine 464; new project 589; existing project 577; this repo 700; Context7 adds about 1,400. The README says "about 460" and "580 to 700" |
| Text hygiene | 0 CR bytes, no BOM, 0 `=== added/edited code` markers; the repo test for LF and for other project names passes |
| `npm test` | 344 tests, 343 pass, 0 fail, 1 skipped |
| `aca gate` | PASS (test, secrets, hygiene, naming, size, docs; lint and typecheck are not configured) |

## Corrections beyond the ask

These were wrong or too broad in the old text, so I fixed them while writing:

- **Safety said every write is planned and backed up.** `aca mem`, `aca task` and `aca lock mode` write
  directly with no backup. The bullet now says so and tells you to keep `mem/` in git.
- **Install steps.** The old text used `git clone ... && cd ...`, which fails in Windows PowerShell 5.1,
  and `./install.sh`, which fails after a clone (finding 1). The guide uses separate commands and
  `sh install.sh`.
- **Undo.** `aca undo` has no `--dry-run`, and its backups hold files, not the folders aca copies (the
  runtime and the skills). The README says that and points to `aca install` for the folders.
- **CI.** The line now says the workflows "have not been seen passing on GitHub yet". The repo is
  private, so this cannot be checked from here.
- **Live hook calls.** Cursor's own hook log and `.aca/state/journal.jsonl` show a real blocked stop
  (2026-12-06, 08:14 UTC): the stop hook ran the gate for 38.8 s, `npm test` failed, the failure report
  reached the chat as a follow-up message, and the next stop passed. README and ARCHITECTURE had said
  this was never seen (and ARCHITECTURE still said one `stop` call, no start). Both now match the
  evidence. The give-up path (3 failed tries) has still not been seen.
- **Token cost** was "about 670 in a project"; measured it is 580 to 700.

## Findings

1. [low] `install.sh` is committed with mode 100644 (no execute bit), so `./install.sh` fails after a
   clone on Linux and macOS. Evidence: `git ls-files -s install.sh`. Fix: `git update-index
   --chmod=+x install.sh`, then commit. Not done, because you commit. Recorded as T-014.
2. [low] The installed runtime is behind the source: the gate-report change from the last turn
   (`failureTail`) is not in `~/.aca/runtime`, so the stop hook still sends the old failure tail until
   `aca update` runs. `aca doctor` already warns about it. Run `aca update --dry-run` first.
3. [low] The README warns that `aca mem handoff` replaces whole sections (T-013). When that is fixed,
   the warning on that line must go; T-013 now says so.

## `#rm` report

No `=== added/edited code - start/end ===` markers were added in this task, and none exist in
`README.md` or `docs/ARCHITECTURE.md`. Nothing to remove before a production PR.

## Not done (your call)

Commit; `aca update`; the `install.sh` execute bit; widening the install to other agents (the live
check that was the condition for it has now happened, see above).
