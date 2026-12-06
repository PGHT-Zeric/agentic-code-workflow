# 0006 - Always-on context policy

Status: accepted, 2026-12-05

## Context
A 2026 study of repository context files (arXiv 2602.11988) found that context
files raised cost by more than 20% without improving task success, that
generated overviews gave no benefit, and that developer-written files helped
only slightly. Instructions are followed; overviews are not useful.

## Decision
Text injected into every session may contain only:
1. exact verify commands (from detection, editable in `.aca/config.json`);
2. short engineering standards from `~/.aca/standards.md` (global);
3. hand-written gotchas and conventions that cannot be inferred from the code;
4. a pointer to the on-demand commands.

Project structure, history and file lists are generated deterministically and
fetched on demand (`aca map`, `aca ctx`, `aca mem search`). `aca budget` measures
the always-on total and fails when it exceeds a limit; the default target is
1,500 tokens without MCP servers.

## Consequences
- Generated documents never enter always-on context.
- Rules about "readable code" are enforced by the gate (naming, size, hygiene),
  not repeated in prose.
- Every added line of always-on text must justify its token cost.
