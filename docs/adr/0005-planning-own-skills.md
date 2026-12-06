# 0005 - Planning through two small skills; spec frameworks are add-ons

Status: accepted, 2026-12-05

## Context
Pre-production needs requirements, stack options, architecture, data model and a
roadmap. OpenSpec (Node >= 22.20) and Spec Kit (Python + uv) are good but
heavy, tied to their own folder layouts, and each adds its own always-on context.

## Decision
Ship `aca-plan` (new project or large feature) and `aca-adopt` (existing code,
read-only) as skills. They write plain Markdown in `docs/` and record decisions
with `aca mem add decision`. They stop for user approval before code.
OpenSpec and Spec Kit stay opt-in in the registry for teams that want them.

## Consequences
- No extra runtime for planning; works in every agent that reads skills.
- Plans are less formal than a spec framework's change proposals.
- On existing projects `aca-adopt` plans only the requested change and never
  re-documents the whole system.
