---
name: aca-adopt
description: Bring aca into an existing codebase without changing its architecture. Analyze, show a plan, apply only on approval. Use when the project already has code and no .aca/ folder.
---

# Adopt aca in an existing project

aca never restructures existing code. It analyzes first and writes only after approval.

1. `aca map` shows the stack, entry points and commands as aca detects them.
2. `aca init` on existing code prints the analysis and a plan. It writes nothing. Show the user the plan and its "Will not touch" line.
3. On approval run `aca init --apply`. It creates `.aca/config.json`, an `AGENTS.md` block (existing text kept), the `mem/` files and a `CLAUDE.md` import. CI is added only with `--ci`, and only when the project has none.
4. Open `.aca/config.json` and correct the detected commands if they are wrong or missing (test, lint, typecheck, build).
5. Have the user review those commands, then run `aca trust`. Hooks run them only after that, and changing them revokes it.
6. `aca gate` gives a baseline. Built-in checks look only at lines you add, so old code is not blamed. Report existing failures honestly; do not fix unrelated ones unasked.
7. Seed memory with what is non-obvious: `aca mem add gotcha|decision "<title>" --body "<text>"`. Skip anything the code already shows.
8. Keep AGENTS.md short and hand-written. Never paste generated overviews or file lists into it.

Never reformat files, move directories, rename things, replace existing CI, or change dependencies as part of adoption.
