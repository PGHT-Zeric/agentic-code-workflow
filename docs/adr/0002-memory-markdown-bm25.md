# 0002 - Memory is Markdown with section-level search

Status: accepted, 2026-12-05

## Context
Agents need to remember sessions, decisions and gotchas, and find them with few
tokens. Candidates were a vector database, a daemon with an LLM observer, or
plain files. Research shows overview text rarely helps and costs tokens; what
helps is exact, hand-written, non-inferable facts retrieved on demand.

## Options
1. Markdown files in `mem/` plus a built-in section index and BM25 ranking.
2. Basic Memory (Markdown + SQLite, MCP server, AGPL, Python >= 3.12).
3. claude-mem (hooks + background HTTP worker + LLM observer, needs Bun and uv).

## Decision
Option 1. Permanent knowledge lives in committed Markdown (`mem/`, `docs/`).
`aca mem search` returns an index (id, heading, type, tokens, snippet), then
`aca mem show <id>` returns one section. Session state stays in `.aca/state/`.
Options 2 and 3 stay available as opt-in registry add-ons.

## Consequences
- Memory is reviewable in PRs, diffable, and works offline with no daemon.
- Ranking is lexical, not semantic. Synonym queries can miss; headings and the
  `tags` front matter field are weighted to compensate.
- File names follow the existing `mem/` convention (ACTIVE_CONTEXT, GOTCHAS,
  KEY_DECISIONS) so teams that already use it keep working.
