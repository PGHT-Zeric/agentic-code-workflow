# 0004 - Integrate proven tools; build only the gaps

Status: accepted, 2026-12-05

## Context
The brief forbids custom development where proven open-source exists. Full
verdicts with versions, licences, sizes and costs are in `docs/RESEARCH.md`.

## Decision
Integrate (pinned): `add-mcp` for writing MCP config to about 20 agents (including
Codex TOML), Context7 for library docs, scanners when installed (gitleaks,
osv-scanner, semgrep), release-please and git-cliff in CI templates.
Opt-in add-ons: Playwright MCP, OpenSpec, Spec Kit, Basic Memory, claude-mem.
Build (no proven equivalent found): the per-agent hook adapters with a trust
model, deterministic project map and likely-file retrieval, section-level memory
search, fingerprinted gate evidence, and the installer plan/backup layer.
Avoid: rule-sync generators (standards make them unnecessary), 0.x tools with
weekly majors, agents-md tools below 100 stars, stale or ambiguous-licence servers.

## Consequences
- Third-party versions are pinned in `registry/components.json` with the date verified.
- If a scanner is not installed the gate reports "skipped", never "passed".
- Serena (GPL app) is never bundled; it can be added as a separate process.
