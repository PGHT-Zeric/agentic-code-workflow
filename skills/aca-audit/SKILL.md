---
name: aca-audit
description: Audit a project or change for correctness, security, performance, code quality and dependencies; report prioritized findings backed by command output, then fix and re-verify. Use for reviews, pre-release checks and health scans.
---

# Audit

Evidence first. Every finding names a file and line and carries command output or a short reproduction. Mark anything you did not verify as "suspected".

1. Baseline: `aca gate` (project commands plus secrets, hygiene, naming, size and docs checks on changed lines) and `aca map` for orientation. Note which checks were skipped and why.
2. Correctness: run the project's tests. Look for untested changed code, and for error paths with an empty `catch` or an ignored result.
3. Security: injection, path traversal, SSRF, authn/authz gaps, unsafe deserialization, secrets in code or history, permissive CORS, dependency advisories. Run the ecosystem's audit tool only if it is installed (`npm audit`, `pip-audit`, `osv-scanner`, `cargo audit`). If it is not, say it was not run.
4. Performance: measure before claiming. Candidates: N+1 queries, sync I/O on hot paths, unbounded loops or memory, missing indexes, large bundles.
5. Quality: duplication, oversized files or functions, unclear names, dead code, undocumented public behavior.
6. Report, highest severity first, one line each: `[high|medium|low] file:line, problem, evidence, fix`.
7. Fix what the user approves in small steps. Re-run `aca gate` after each, then record traps with `aca mem add gotcha`.
8. CI should enforce the same checks: `aca init --ci` writes a starter only where the project has none.
