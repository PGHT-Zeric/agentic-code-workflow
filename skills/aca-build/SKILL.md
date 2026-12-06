---
name: aca-build
description: Implement a change with the smallest correct diff, tests, and fresh gate evidence. Use whenever writing or fixing code in a project, before saying work is done.
---

# Build and verify

1. Read the code next to the change and reuse its helpers and patterns. Check the dependencies already present before adding one; prefer a proven library to new code.
2. Make the smallest correct diff. No speculative features, copied blocks, hardcoded config or secrets (use the project's config or environment mechanism).
3. Names: functions are 2-3 words, verb first (`loadConfig`, `parseArgs`). Keep files small and single-purpose. Comment why, not what. Leave no debug output, empty `catch` or unused imports.
4. Add or update a test with every behavior change. Never weaken or delete a test to get green; fix the cause.
5. Run the feature for real (start the app, call the endpoint, run the command) and show the output.
6. Run `aca gate`. Fix failures at the cause and run it again. After three failed rounds stop and report the evidence instead of guessing.
   `skip` means a check could not run (the reason is shown). It is not a pass; say so.
7. Record what the next person needs: `aca mem add decision|gotcha "<title>" --body "<text>"`. A new or removed dependency always gets a decision (what it replaces, why). Update docs the change made wrong. Finish with `aca mem handoff --next "<what remains>"`.
8. Task finished: `aca task done <id>`.
9. Do not commit, push or deploy unless asked.

If a hook blocks your stop with a gate report, that is the same gate. Fix it; do not argue with it.
If an edit is refused because another agent is editing that file, do other work and come back later. Do not get around it (for example by writing the file from a shell command).
