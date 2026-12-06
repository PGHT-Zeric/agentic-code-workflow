# 0003 - Enforcement through hooks, trust per repo, CI as backstop

Status: accepted, 2026-12-05

## Context
Agents ignore "run the tests" prose in a large share of runs. A user-level hook
runs for every project, which makes it powerful and risky: a repo could define
commands that a global hook then executes.

## Options
1. Instructions only.
2. Project-level hooks per agent.
3. User-level hooks that are inert unless the repo opts in and the user trusts it.

## Decision
Option 3, opt-in at install (`--hooks`), with:
- dry-run diff and a backup of each hooks file before any change;
- no-op unless `.aca/config.json` exists in the repo;
- hook-run commands only after `aca trust`, which stores a hash of the command
  set in `~/.aca/trust.json`; any change to the commands revokes trust;
- bounded loop: at most 3 failed-gate retries per turn, then allow and record;
- block signalling by JSON on exit code 0 for every agent, never by exit code 2,
  because Windows shell wrappers can rewrite exit codes;
- CI runs the same detected commands as the backstop (agents without hooks, bypassed hooks).

## Consequences
- Codex requires a one-time manual `/hooks` review of non-managed hooks; this
  cannot be automated and is reported by `aca doctor`.
- OpenCode, Copilot CLI and Antigravity get instructions and skills but no
  stop-gate in V1; CI covers them.
- Stop fires every turn, so the gate runs only when the code fingerprint differs
  from both the session baseline and the last green evidence.
