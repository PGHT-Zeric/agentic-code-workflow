# aca-cli

CLI `aca`: one layer of rules, skills, memory, MCP and a quality gate for every AI coding
agent. Node >= 20.19, ESM, zero runtime dependencies. Start with `docs/ARCHITECTURE.md`.

## Conventions that are not obvious from the code
- Tests never touch the real home: spawn `aca` through `test/support.js` (it sets HOME,
  USERPROFILE, ACA_HOME and ACA_NO_PATH). Never run `aca install` against the real home
  while developing; use `--dry-run`.
- Every write to a user file goes through `src/core/plan.js` (plan, back up, atomic apply).
  Do not call `fs.writeFileSync` on user-owned files.
- Hooks print exactly one JSON object and exit 0, even on internal errors (fail open).
- `--json` output stays clean on stdout; notes go to stderr via `warn()`. Usage errors throw
  `UsageError` (exit 2).
- Third-party tools are used by pinned version (`registry/components.json`), never copied.
  A new runtime dependency needs an ADR in `docs/adr/`.
- Function names are 2-3 words, files stay under 400 lines. Add `aca:allow` to a line only
  for test fixtures, with a reason.
- Text files are LF (`.gitattributes`); only `*.cmd` is CRLF.
- Do not name other projects in code, docs or comments (`test/repo.test.js` enforces it).

Known traps live in `mem/GOTCHAS.md`; decisions in `mem/KEY_DECISIONS.md` and `docs/adr/`.

<!-- aca:begin project -->
## Commands
- test: `npm test`

## Workflow (aca)
- Start: `aca ctx "<task>"`. Read only what it returns, then more as needed.
- Done: `aca gate` passes with fresh output. Never weaken a test to make it pass.
- Record: `aca mem add decision|gotcha "<title>"`. End of task: `aca mem handoff`.
<!-- aca:end project -->
