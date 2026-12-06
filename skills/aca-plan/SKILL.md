---
name: aca-plan
description: Turn a feature or new project into a short plan before coding. Covers requirements, options with a recommendation, architecture and tasks with checks, written to docs/ and mem/. Use for new projects, big features or vague requests.
---

# Plan before coding

Use for new projects, big features and unclear requests. Skip it for small, clear fixes.

1. Ask only questions whose answers change the design (three at most). At each real decision (stack, data model, API shape, auth) give 2-3 options with the trade-off in one line each, and recommend one. Wait for the user's choice on anything hard to reverse: schema changes, breaking APIs, security-sensitive choices, scope bigger than a sensible first version.
2. Prefer a proven library or service over custom code. Say what you checked.
3. Write the result where the repo keeps it (skeletons: `aca init --docs`):
   - `docs/PLAN.md`: goal, non-goals, requirements, tasks. Each task is small enough for one change that passes `aca gate`, and has its own check.
   - `docs/ARCHITECTURE.md`: components, data flow, key decisions.
   - `docs/ROADMAP.md`: order and milestones.
4. Record each decision once: `aca mem add decision "<title>" --body "<why, and the alternatives rejected>"`. Traps go in with `gotcha`.
5. Put each task on the shared list with a priority: `aca task add "<title>" --priority high|medium|low`. High blocks other work or is urgent, low is nice to have, medium is the default. `aca task list` shows the order.
6. Hand off: `aca mem handoff --task "<goal>" --next "<first task>"`.
7. In an existing project, plan inside the current architecture. Offer a change to it only as a separate option, with its cost.

Keep documents short. Never paste generated overviews into AGENTS.md; it is read in every session.
