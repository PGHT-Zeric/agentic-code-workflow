# 0001 - Node.js runtime, zero dependencies, CLI first

Status: accepted, 2026-12-05

## Context
The layer must install on Windows, Linux and macOS, run inside agent hooks on
every session start and stop, and stay maintainable. Every target agent already
needs a shell; Node is present for most JS-adjacent projects but not for all.

## Options
1. Node >= 20.19, standard library only, plain JS with JSDoc.
2. Python with `uv`: strong text tooling, but `uv` is not installed by default
   on any of the three platforms and cold start is slower inside hooks.
3. Single Go/Rust binary: best startup, but needs a cross-compile and release
   pipeline before the first user can run it.

## Decision
Option 1. Plain ES modules, `node:test`, `util.parseArgs`, no build step and no
runtime dependencies. npm package `aca-cli` (`aca` is taken), command `aca`.
Hooks call `node <runtime>/bin/aca.mjs`, never `npx`, so a hook costs one Node
start (about 50 ms) and no network.

## Consequences
- Supply chain surface is Node itself.
- Hand-written helpers replace small libraries (arg parsing, BM25, diffing).
- Machines without Node >= 20.19 get a clear installer message, not a failure.
