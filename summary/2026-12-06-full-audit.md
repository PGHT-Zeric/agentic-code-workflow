# Full audit of aca and a quick setup guide (2026-12-06)

## Verdict

The system works on this machine. The whole setup flow ran end to end in a throwaway home with no
failure, the installed copy equals the source, the whole tree passes the gate in a git copy, Linux
passes the full suite, and Cursor ran the hooks 53 times with valid answers. No blocking defect was
found. The open risks are below. None of them needs a fix before you keep using aca in `watch` mode.

## What was checked

| Area | Check | Result |
|------|-------|--------|
| Install in sync | `aca update --dry-run` on the real home; byte compare of `~/.aca/runtime` with the source | All 13 entries "same"; 95 files identical, 0 different |
| Machine | `aca doctor` (real home) | 16 ok, 2 warn, 0 fail. The warns: this shell started before the PATH change (a fresh PATH runs `aca --version`, 0.1.0), and the folder is not a git repo |
| Setup guide | 16 steps in a sandbox home: `install.cmd` and `install.ps1` dry runs, install, doctor, `init` on a new and an existing project, trust, gate, tasks, ctx, lock status, update dry run, uninstall | 16 of 16 ok. The real home was unchanged afterwards (hooks, MCP, trust, state, PATH, skills, backups, runtime) |
| Live hooks | Cursor's own hook log for this window | 53 valid responses (49 edit, 4 stop), 0 invalid, all exit code 0 |
| MCP | Context7 `resolve-library-id` through Cursor | Answered |
| Skills | Strict YAML parse (js-yaml 4) and the Agent Skills rules; 5 installed and 5 in the repo | 10 of 10 ok |
| Tests and gate | `aca gate` on the real repo (final tree). Earlier today: 343 tests, 342 pass, 1 skipped; coverage 98.1% lines, 88.7% branches | PASS |
| Whole-tree gate | Git copy with an empty base commit (every line counts as added), isolated home | PASS: test, secrets, hygiene, naming, size, docs (lint and typecheck: not configured) |
| Linux | WSL Ubuntu 22.04, Node 22.12.0 (checksum verified), throwaway copy | 343 tests, 338 pass, 0 fail, 5 skipped (Windows-only), 21 s; no CR bytes in text files |
| Lint | ESLint 9 with strict rules over 108 files; the positive control caught 5 problems | 6 findings, all deliberate idioms (finding 9) |
| Docs | Relative links and anchors in 32 Markdown files | 0 broken |
| CI files | Action tags and gitleaks release files | `checkout@v7`, `setup-node@v7` and `osv-scanner-action@v2.7.1` exist; both gitleaks files answer 200. CI has still not run on GitHub |
| Package | `npm pack --dry-run` | 110 files, 106 KB; no `mem/`, `summary/`, `test/`, `.github/` or `.aca/` inside |
| Code rules | Greps over `src` and `bin` | One `shell: true` (`src/core/proc.js:123`, user-configured commands, only after `aca trust`); no `eval`; `process.exit` only in `bin/aca.mjs`; no TODO or FIXME; `aca:allow` only in test fixtures |

Speed, run directly on a quiet machine (7 runs, median): bare Node start 47 ms; `aca --version` 68 ms;
edit hook 102 ms (no project) and 109 ms (aca project); stop hook 403 ms; start hook 718 ms.
Inside Cursor the edit hook took a median 394 ms (max 879 ms, 49 calls) and the stop hook 557 ms
(4 calls).

## Findings, highest first

1. [medium] `C:\Users\user\agent-config-backup-20261206-121321\files\.cursor\mcp.json` and
   `mcp-removed.json` in the same folder: an `Authorization` header value (38 characters) of the
   removed `github` MCP server is in plain text. Evidence: a JSON field scan (values were never
   printed). Fix: revoke the token if it was real, then delete both files or the whole folder
   (1,164 files, 9.3 MB). Your decision; I did not touch it.
2. [medium] `src/gate/run.js:74`: the tree fingerprint is taken after the commands finish, so a file
   edited while the gate runs is recorded as tested. Known since the first live call (T-002, not
   fixed). Fix: fingerprint before and after, keep the evidence only when both match.
3. [medium] This folder is not a git repo (`aca doctor` warn). `aca gate` skips secrets, hygiene,
   naming, size and docs here, so the real repo has no history, no undo and no built-in checks. The
   whole-tree gate passes in a git copy. Fix: `git init`, a `.gitignore` for `.aca/state/` and
   `node_modules`, a first commit. You asked me not to commit, so I did not.
4. [medium] Cursor requests no `stop` at some turn ends (T-006). Evidence: its own log has no request
   at about 06:54 and 07:03:50 UTC; each turn was followed within a minute by your next message.
   Stops at 07:02:40, 07:10:55 and 07:20:29 UTC came and freed the claims. Effect: the gate does not
   run at a skipped end, and claims stay up to 5 minutes. Fix: none needed in aca; keep CI as the
   hard gate. Best guess, not proven: Cursor skips `stop` when the next message is already waiting.
5. [medium] `src/memory/store.js:121`: `aca mem handoff` replaces the whole body of every section you
   pass (Task, Status, Next, Blockers), writes with no backup and gives no warning. It happened at
   the end of this audit: a short `--status` wiped the long status list in `mem/ACTIVE_CONTEXT.md`.
   Nothing was lost: Cursor's hook log keeps the full text of each edit made through its editor
   tools (the behavior in finding 7), so the file was restored from there and checked line by line.
   Fix: T-013 (copy the file before writing, or refuse to shrink a section unless `--replace` is
   given). Until then, read the section first and pass the full new text.
6. [low] Edit hook cost in Cursor: median 394 ms per edit against 109 ms run directly. The extra is
   most likely Cursor's own shell wrapper (suspected). The hook is global, so every project on this
   machine pays it, even without `.aca/`. Fix, only if it bothers you: remove the `preToolUse`
   entry from `~/.cursor/hooks.json` (the edit guard stops). `aca lock mode off` does not remove the
   process start.
7. [low] Privacy: while the edit hook is installed, Cursor writes the full text of each file the agent
   writes into its own log (`%APPDATA%\Cursor\logs\...\cursor.hooks.workspaceId-*.log`, `"content"`
   lines). That is Cursor's behavior. aca's own debug log never stores file text. A secret an agent
   writes into a file would also land in Cursor's log.
8. [low] `registry/components.json:60` and `:71`: the Spec Kit and claude-mem guides print unpinned
   install commands (`uv tool install specify-cli`, `npx claude-mem install`). aca never runs them.
   Context7 is pinned at 4.9.4; 4.9.5 exists. The other pins are the latest.
9. [low] ESLint finds 6 items, all deliberate: `== null` checks (`src/cli/mem.js:97`,
   `src/gate/packet.js:7`, `src/memory/store.js:125`), the omit-a-property idiom
   `({ source, ...rest })` (`src/cli/lock.js:67`, `src/coord/claims.js:74`) and the ANSI-escape
   pattern (`src/core/proc.js:133`). aca has no lint step of its own (`lint: not configured`).
   Optional fix: a pinned ESLint run in CI with `eqeqeq` ignoring null and `ignoreRestSiblings`.
10. [info] The debug flag `~/.aca/hook-debug` is still on (log 47 KB). Delete it when you stop testing.
11. [info] After `aca uninstall`, `~/.cursor/mcp.json` keeps an empty `{ "mcpServers": { } }`.
    `trust.json` and the backups stay by design.

## Fixed during the audit (docs only, no code)

- `README.md`: the token figure (about 460 on the machine, about 670 inside a project), "one live
  call" replaced by the real state, "cannot finish a turn" replaced by "is sent back to fix a failing
  gate when it tries to", the PATH note after install, the trust prompt note, and a limit for the
  skipped `stop`. `docs/USAGE.md`: two sentences with the same corrections.
- `mem/TASKS.md` T-006 and the related notes were corrected earlier in the day.
- `mem/ACTIVE_CONTEXT.md`: restored after the handoff mishap (finding 5); its Next list now starts with the audit decisions.

## Not verified

- Claude Code, Codex, Gemini CLI, OpenCode and Copilot CLI never ran the hooks live (not installed here).
  macOS was never run.
- `enforce` never ran live with two real chats (T-001). A real blocked stop was never seen in Cursor.
  `ApplyPatch`, `MultiStrReplace` and `EditNotebook` payloads were never seen live.
- The CI workflows never ran on GitHub. Large repos were not measured.
- The Windows symlink test is skipped (needs privileges); Linux ran it.

## Quick setup guide (every step below ran in the sandbox)

Needs Node 20.19 or newer (`node --version`). Git is recommended.

1. Install once per PC, from this folder:
   `install.cmd --dry-run --hooks` (look first, nothing is written), then `install.cmd --hooks` (shows
   the plan and asks). `.\install.ps1` works the same where PowerShell scripts are allowed.
   Options: `--agents cursor`, `--no-mcp`, `--no-path`.
2. Open a new terminal so `aca` is on PATH. Check: `aca doctor` (expect 0 fail).
3. New project: `mkdir myapp`, `cd myapp`, `git init`, `aca init` (sets up at once), `aca trust`, `aca gate`.
4. Existing project: `cd myproject`, `aca init` (plan only, writes nothing), read it, `aca init --apply`,
   `aca trust` (shows the commands and asks; `--yes` skips the question), `aca gate`.
5. Work in Cursor as usual. The skills start by themselves; a new chat gets a project brief.
6. Everyday: `aca ctx "task"`, `aca task add "..." --priority high`, `aca task list`, `aca gate`,
   `aca lock status`, `aca mem handoff` (it replaces the whole section you pass: read the file first,
   finding 5, T-013).
7. Several chats at once: the edit guard starts in `watch` (it only logs). After a day look at
   `aca lock status`; `aca lock mode enforce` turns on holding.
8. Undo and remove: `aca undo --list`, `aca undo <id>`, `aca uninstall`.
9. After changing aca's source: `aca update --dry-run`, then `aca update`.
10. Cursor has no global rules file: paste `~/.aca/standards.md` into Settings > Rules.
11. To see the hooks work: create the empty file `~/.aca/hook-debug`, start a chat, read
    `~/.aca/hook-debug.log`, then delete the file.

## `#rm` report

No `=== added/edited code - start/end ===` markers were added in this audit.
