# Tasks

One line per task under its priority: `- [ ] T-001 Title`. Add with `aca task add`. `[~]` means in progress, `[x]` done.

## High

- [ ] T-001 Run the edit guard in two live chats (overlap, hold, release at stop) before turning enforce on
  Watch mode is on since 2026-12-06. Read aca lock status after a day of parallel chats, then ask the user before aca lock mode enforce. See docs/adr/0007.
- [ ] T-002 Fix runGate: take the tree fingerprint before and after the commands
  Today it is taken after, so a file edited while the gate runs is recorded as tested. With several agents in one tree that is more likely. Keep the evidence only when both fingerprints match. Needs a test and aca update.

## Medium

- [ ] T-003 Free the edit claims of a closed chat (sessionEnd hook)
  Closing a chat in the middle of an edit keeps its claims until they go stale after 5 minutes.
- [ ] T-004 aca doctor: parse the skill frontmatter instead of counting folders
  Cursor skipped two skills with a YAML error while doctor said 5 skills.
- [ ] T-005 Quote configured commands in the generated CI workflows
  A command with a colon and a space makes the YAML invalid; one with a space and a hash is cut at the hash. Detected commands never contain these.
- [ ] T-006 Find out why Cursor requests no stop at some turn ends of chat 8a3f8648
  The edit guard relies on stop to free claims. Compare Cursor's own hook log with ~/.aca/hook-debug.log.
  Seen 2026-12-06 in Cursor's own hook log (the live file is the newest cursor.hooks.workspaceId-*.log; Windows may show it as 0 bytes): no stop request at the turn ends of about 06:54 and 07:03:50 UTC. Stop was requested at 07:02:40 (aborted: a cancelled question form) and 07:10:55 (completed); both freed the claims. aca was never called for the missed ends, so this is not an aca defect. Every missed end was followed within a minute by the user's next message; the ends that got a stop were followed by a cancel, a long gap, a gap of a minute and a half (07:20:29), or nothing. Best guess, not proven: Cursor skips stop when the next message is already waiting, because the chat never goes idle. Ruled out: a finished background job nobody read. Test: send a message while the agent is still working, then look for a stop request at that boundary. If the guess holds, claims stay while turns are chained and free at the first idle stop or after 5 minutes.
- [ ] T-013 Make aca mem handoff safe: it replaces whole sections and keeps no backup
  writeHandoff (src/memory/store.js) replaces the whole body of each given section with writeAtomic: no backup, no warning. Found when a short --status wiped the running status list. Options: copy the file under .aca/state before writing; refuse to shrink a section by more than a few lines unless --replace is given; or add an append mode. Needs a test. When fixed, update the warning on the `aca mem handoff` line in README step 5.

## Low

- [ ] T-007 Watch the debug log for ApplyPatch, MultiStrReplace and EditNotebook calls
  Only Write and Delete have been seen live. src/coord/target.js reads their input by guess.
- [ ] T-008 Re-run the test suite on Linux (WSL)
  The last Linux run was at 261 tests.
- [ ] T-009 Decide the license holder
  LICENSE says aca contributors.
- [ ] T-010 Decide whether to publish aca-cli to npm
- [ ] T-011 Widen the install to Codex, OpenCode, Copilot CLI and Antigravity after a second live check
- [ ] T-012 Delete ~/.aca/hook-debug when the live checks are done
  The debug log grows with every call.
- [ ] T-014 Commit install.sh with the execute bit
  Run git update-index --chmod=+x install.sh, then commit. It is mode 100644 now, so ./install.sh fails after a clone on Linux and macOS. The README uses sh install.sh meanwhile.
