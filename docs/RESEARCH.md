# Research findings

Date: 2026-12-05. Registry and GitHub numbers were fetched live that day. Blog and
paper claims are attributed to their source. Nothing here is from memory alone.

## 1. What is already universal (so we do not rebuild it)

| Need | Cross-agent standard | Who reads it |
|------|---------------------|--------------|
| Always-on instructions | `AGENTS.md` | Codex, Cursor, Copilot, OpenCode, Zed, Cline, Junie, Kiro. Gemini CLI only if `context.fileName` lists it. Claude Code reads it (>= 2.1.277) **only when no `CLAUDE.md` exists**. |
| On-demand procedures | Agent Skills (`SKILL.md`, agentskills.io) | Claude Code, Codex, Cursor, Gemini CLI, Copilot, OpenCode, Zed. Only name + description sit in context until a task matches. |
| Tools | MCP | All of them, but config path and format differ (JSON, TOML for Codex, JSONC for OpenCode). |
| Enforcement | Stop-type hooks | Claude Code, Codex, Cursor, Gemini CLI. Event names and output shapes differ. |

Consequences:

- A one-line `CLAUDE.md` containing `@AGENTS.md` is the robust Claude Code bridge
  (official docs: "in some sessions Claude can't read AGENTS.md").
- Skills only need two homes: `.agents/skills/` (everyone except Claude Code) and
  `.claude/skills/`. User-level: `~/.agents/skills/` and `~/.claude/skills/`.
- Cursor has no file-based global rules (User Rules live in its settings UI). Global
  standards reach Cursor through a global skill plus the project `AGENTS.md`.
- No generator like rulesync or Ruler is needed: AGENTS.md and `.agents/skills/` are
  read natively.

Hook semantics (all verified in vendor docs):

| Agent | Event that holds the finish | Block / continue signal | Notes |
|-------|----------------------------|--------------------------|-------|
| Claude Code | `Stop` | exit 2, or `decision: "block"` | `continue:false` overrides exit 2. Platform cap of 8 blocks in a row. On Windows use exec form (`command` = `node.exe`, `args` = script) so no shell quoting is involved. |
| Codex | `Stop` | exit 2, or `decision: "block"` | `stop_hook_active` input. Non-managed hooks need a **one-time trust review in `/hooks`**. Default timeout 600 s. `commandWindows` override exists. |
| Cursor | `stop` | print `{"followup_message": "..."}` | `loop_limit` default 5. On Windows commands run through PowerShell. User hooks run from `~/.cursor/`, so the project comes from `workspace_roots` / `CURSOR_PROJECT_DIR`. |
| Gemini CLI | `AfterAgent` | exit 2, or `decision: "deny"` | `stop_hook_active`. Timeout in ms (default 60000). Loop bug fixed in March 2026. |

## 2. Evidence on context: less, and non-obvious only

- ETH Zurich, "Evaluating AGENTS.md" (arXiv 2602.11988): context files do **not**
  generally improve task success and raise inference cost by over 20%. LLM-generated
  files showed no benefit (resolution rate -0.5% on SWE-bench, -2% on CTXbench,
  not significant). Developer-written files helped slightly (+2.4%, p = 0.21) but
  also cost more. Instructions are followed; **repository overviews are not helpful**.
  Context files are useful for non-standard, repo-specific practices.
- Prickles (citing Yang, He, Zhou 2026): Claude Code met a repository's "pass the
  required checks" rule in 11 of 26 runs, even when the rule was quoted verbatim.
  A hook runs the check whether or not the agent remembers.
- BMAD docs, same conclusion: prose describing code the agent can read "creates
  contradiction, ambiguity, and context-window bloat".

Design rules that follow:

1. Always-on text contains only what code and tooling cannot tell the agent:
   exact verify commands, non-standard conventions, hand-written gotchas.
2. Orientation (project map, history) is generated deterministically and fetched
   on demand. It is never auto-written into `AGENTS.md`.
3. Compliance is enforced by hooks and CI, not by asking nicely.

## 3. Token cost of tools (third-party measurements)

| Item | Cost | Source |
|------|------|--------|
| Context7 MCP, 2 tools | about 1,060-1,140 tokens of schema; one lookup returns about 2,400 | agenttaskatlas, agentscamp, octomind (Oct-Nov 2026) |
| Serena MCP, 29 tools | 8,204 tokens (o200k) / 11,494 on Claude, loaded eagerly | mcp-context-cost (Sep 2026) |
| Serena benchmark | no saving on a well-documented Rails repo; payoff on large or poorly documented repos | zenn.dev benchmark (Aug 2025), LeanOps |
| claude-mem retrieval | index row about 50-100 tokens, full record about 500-1,000 | claude-mem docs |
| Playwright MCP vs CLI | within about 5% of each other (Nov 2026); how much of the page the agent reads dominates (about 370x) | uiverify, Checkly |

Takeaway: the cheapest retrieval pattern is **index first, details by ID**. We
implement it over plain Markdown sections instead of adopting a database.

## 4. Candidates: adopt, optional, avoid

Stars, license and dates are from the GitHub and npm APIs on 2026-12-05.

| Component | Facts | Verdict |
|-----------|-------|---------|
| `add-mcp` 2.6.1 | Apache-2.0, 224 KB, Node >= 18, 335 stars, pushed 2026-12-03. Writes MCP config for about 20 agents in their own format (JSON, TOML, YAML). | **Adopt** for MCP config writes (pinned). |
| Context7 MCP 4.9.4 | MIT, 66K stars, Node >= 20.18.1, 2 tools. | **Adopt**, default MCP. |
| `skills` (vercel-labs) 1.10.1 | MIT, 42K stars. Requires Node >= 22.20; on Node 22.12 it prints a warning and still runs. Symlinks by default, falls back to copy on Windows. | **Adopt** for third-party skills (best effort). |
| Playwright MCP 0.0.86 / CLI 0.1.25 | Apache-2.0, Node >= 20. | **Optional** (live UI testing). |
| OpenSpec 2.3.0 | MIT, 76K stars, brownfield-first delta specs, Node >= 22.20. | **Optional** per-change spec engine. |
| GitHub Spec Kit | MIT, 154K stars, Python + uv. Does not infer existing behavior. | **Optional**. |
| Superpowers | MIT, 333K stars. Installed per agent through plugin marketplaces, so it cannot be installed from one script. | **Optional**, print guided steps. |
| Basic Memory | AGPL-3.0, 4.8K stars, Python >= 3.12, `uvx --prerelease=allow`. Markdown files plus SQLite index, hybrid search. | **Optional** upgrade over our `mem/` files. |
| claude-mem | Apache-2.0, 122K stars. Needs Bun and uv, runs a background HTTP worker, an LLM "observer" turns activity into notes (token cost), memory is machine-local, anonymous telemetry on by default. | **Optional**, with warnings. Not the default. |
| Serena | MIT (SolidLSP) + GPL-3.0-or-later (app), 32K stars. | **Optional** for large repos, run as a separate process only. |
| gitleaks, osv-scanner, semgrep | MIT, Apache-2.0, LGPL-2.1. None installed on this machine. | **Use if present**, otherwise report "not run". Never silently pass. |
| release-please / git-cliff | Apache-2.0 / MIT or Apache-2.0. | **Template** for changelog and versioning. |
| rulesync 43.20.0 | MIT, 26 MB unpacked, Node >= 22.22, major version about weekly. | **Avoid**. Not needed (see section 1). |
| Ruler 0.3.46 | MIT, 0.x. | **Avoid**. Same reason. |
| `@modelcontextprotocol/server-memory` 2.2.3 | Node >= 24, license field "SEE LICENSE IN LICENSE", basic knowledge graph. | **Avoid**. |
| agentsync | 85 stars. | **Avoid** (too small to depend on). |
| aider | last push 2026-05-22. | Not used (stale). |

## 5. This machine (the test bed)

- Windows 11, PowerShell 5.1, Node 22.12.0, npm 11.2, Python 3.13.1, git 2.45.
- No `uv`, `bun`, `gh`, `semgrep`, `gitleaks`, `osv-scanner`. `winget` and `choco` exist.
- WSL2 Ubuntu 22.04 present, no Node inside. Linux tests will use a portable Node
  tarball under `/tmp` so nothing is installed system-wide.
- Agent homes present: `~/.cursor`, `~/.codex` (config.toml, 58 lines),
  `~/.gemini` (empty GEMINI.md, antigravity), `~/.config/opencode`, `~/.copilot`.
  Claude Code is **not** installed. macOS cannot be tested locally (CI matrix only).

## 6. Scope guard

This project is a self-contained, lean layer. It deliberately does not include a
headless pipeline runner, agent personas, a vector store, a code indexer or a
custom MCP server. Each of those is either already solved by a proven tool
(Serena, LSP, Basic Memory) or costs more tokens than a CLI plus a skill.

## Sources

- agentskills.io/specification; claudeskills.page "Agent Skills in other tools" (2026-10-20)
- affpapa.org config-file matrix (checked 2026-10-24)
- code.claude.com/docs/en/memory and /hooks; claude.com changelog 2026-09-18
- prod.cursor.com/docs/hooks; geminicli.com/docs/hooks and /cli/gemini-md
- learn.chatgpt.com/docs/hooks (Codex)
- add-mcp.com/docs/agents (verified against 2.6.1, 2026-11-16)
- github.com/vercel-labs/skills docs/agents.md and docs/commands.md
- arxiv.org/abs/2602.11988; prickles.org pre-commit article
- mcp-context-cost (Serena), agentscamp MCP overhead benchmark (2026-11-25), octomind Context7 article
- uiverify.ai and checklyhq.com Playwright CLI vs MCP (Nov 2026)
- claude-mem README and docs.claude-mem.ai; basic-memory and Serena LICENSE files
