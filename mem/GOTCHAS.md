# Gotchas

Traps that cannot be seen from the code. One section each: symptom, cause, fix.
Add with `aca mem add gotcha "<title>" --body "<text>"`.

## PowerShell 5.1 strips quotes from JSON passed as an argument

Symptom: a hook or CLI test receives garbage JSON and silently fails open. Cause: Windows PowerShell 5.1 removes the inner double quotes of a native-command argument. Fix: pass payloads on stdin or through a file, never as an argument. Hooks read stdin for this reason.

## WSL wipes /tmp when the distro restarts

Symptom: the Linux test copy or portable Node vanishes between runs. Cause: systemd tmpfiles clears /tmp on every WSL distro restart. Fix: keep Linux copies under $HOME. Run WSL steps from script files; an inline PowerShell string expands $VARS before bash sees them.

## Uninstall run from the installed runtime lost its own templates

Symptom: uninstall reported ~/.aca/standards.md as edited by you and kept it. Cause: the runtime folder was deleted before the standards-removal step read its template. Fix: capture the template text at plan time (removeStandardsOp); regression test spawns the installed runtime/bin/aca.mjs.

## npx with a tarball path runs the file as a command on Windows

Symptom: npx --yes C:\path\aca-cli-0.1.0.tgz --version hangs and tries to open the archive. Fix: npm exec --package=file:C:/path/aca-cli-0.1.0.tgz -- aca --version. The by-name form (npx aca-cli) cannot be tested until the package is published.

## Codex ignores new hooks until you trust them once

After aca install --hooks, run /hooks in Codex and approve the aca entries. Until then Codex does not call them. aca doctor shows this as a note, not a failure, because aca cannot see Codex's trust store.

## Cursor has no global rules file

Global standards reach Cursor only through the session-start hook. For permanent standards paste ~/.aca/standards.md into Cursor Settings > Rules. Project rules come from AGENTS.md as usual.

## Hook files with comments are never rewritten

hooks.json and settings.json that contain comments or trailing commas are not strict JSON. aca leaves them untouched and tells you, because rewriting would drop the comments. Add the aca entries by hand or remove the comments and re-run aca install.

## add-mcp leaves an empty mcp_servers table in Codex config

Removing the last MCP server through add-mcp leaves mcp_servers = { } in ~/.codex/config.toml. It is harmless and cosmetic; aca does not edit the file itself.

## Outside git the change fingerprint was constant

fingerprint(root) outside git hashed an empty file list (sha256 of nothing, e3b0c442) because no caller passed one; only a unit test did. The stop hook saw no change and never ran the gate, and the session brief and doctor claimed the evidence was fresh. Found in the first real Cursor log line (lastStop was the empty hash). Fixed: the tree is listed on demand (up to 20,000 files, vendor and build folders skipped). Lesson: test the whole path (a hook in a folder that is not a git repo), not only the helper with a hand-fed list.

## Cursor on Windows sends workspace roots as /c:/Users/...

Node resolves /c:/Users/... to C:\c:\Users\..., so findAcaRoot returned null and the hook did nothing. The first live call still worked, most likely because an env folder such as CURSOR_PROJECT_DIR named the project (not logged then). plainPath now strips the slash on win32, and the debug log records root and via (root null means no project was found). User-level Cursor hooks start with the working folder ~/.cursor, so the process folder never finds the project.

## PowerShell -Filter aca* matches other folders

Get-ChildItem -Filter aca* also returned folders with other prefixes (legacy wildcard matching), so a leak check reported 73 leftovers that were not ours. Match with Where-Object { $_.Name -like aca-* } and compare counts before and after a run.

## Shells inside a running Cursor do not see the new PATH

Symptom: `aca` is not recognized in a Cursor terminal or agent shell after `aca install`, and `aca doctor` warns that aca is not on PATH. Cause: Cursor hands the environment it was launched with to every shell it starts. The install put `~/.aca/bin` on the user PATH, which only programs started afterwards see; here Cursor had been running since 2026-11-23 and the install came on 2026-12-06. The doctor hint to open a new terminal does not help inside that Cursor. Fix: quit Cursor completely and reopen it. Until then run the runtime directly (`node <home>/.aca/runtime/bin/aca.mjs <command>`, or `node bin/aca.mjs` in a checkout). Hooks are not affected: their commands use absolute paths.

## YAML templates must be valid YAML before they are filled

The CI templates used @@steps@@ and @@type@@ markers. A plain YAML value cannot start with @, so editors flagged them (Plain value cannot start with reserved character @). Now the templates parse as they stand: ci.yml ends inside steps: and the generated steps are appended; release-please.yml carries a valid default (release-type: simple) that renderRelease overrides for the detected stack. Do not fill templates with String.replace and a replacement string: it treats $$ and $& specially, and a configured command containing them was mangled. repo.test.js guards every YAML template against values that start with @, % or a backtick. Open: a configured command containing a colon and a space, or a space and a hash, is not quoted in the generated workflow (the first breaks the YAML, the second cuts the command).

## Cursor writes its own log of every hook call; its modified time lags

Symptom: ~/.aca/hook-debug.log shows only what aca received, so a turn end with no line cannot be told apart from Cursor never calling the hook. Cursor keeps its own record: %APPDATA%\Cursor\logs\<session>\window<N>\output_*\cursor.hooks.workspaceId-<id>.log, in the window that has the project open. Each call has the time, the conversation id, the full INPUT and OUTPUT, the exit code and the duration, and a request line (Hook step requested: stop). Trap: while Cursor holds that file open, Windows shows an old modified time (about 14 hours old while the log was current), so searching by recent modified time finds nothing. Find it by name and by the project name inside it. Also useful: the transcript of a chat under ~/.cursor/projects/<project>/agent-transcripts is written at each turn end, at the same second as the stop hook.

## Skill descriptions are YAML, so no colon-space or space-hash in a plain value

A skill description that holds a colon followed by a space (for example the words architecture: analyze) is a YAML syntax error because it opens a nested mapping. Cursor showed error parsing skill for aca-adopt and aca-plan while aca doctor still said 5 skills and the old test passed: that test read description with a regex and never parsed YAML. Reword instead of quoting (strict and naive loaders both cope). test/skills.test.js now fails on a colon-space, a space-hash or a leading indicator character in a plain value. To check with real parsers, install yaml, js-yaml and gray-matter in a temp folder outside the repo (the package has no runtime dependencies). Open: aca doctor counts skill folders and does not parse them.

## Cursor shows the model the hook's user_message, not agent_message

Symptom: the text meant only for the person (how to override the edit guard) reaches the agent. Cause: in Cursor 3.31.15 a denied preToolUse call is rejected with the hook's user_message for both the user and the model; agent_message is passed along but never read. The Cursor docs describe agent_message as the model's text. Fix: src/hooks/edit.js puts one agent-safe text in both fields and never names aca lock release. test/hooks-edit.test.js and test/coord-process.test.js pin it. Re-read Cursor's code after upgrades (see ADR 0007 for how).

## Cursor reports edits by tool type, and the matcher still names every edit tool

Seen live (Cursor 3.31.15, 2026-12-06, ~/.aca/hook-debug.log): a Write and a StrReplace both reached the preToolUse hook as tool_name Write, with tool_input fields file_path and content; a Delete came as Delete with file_path only. So the documented matcher Write|Delete is enough today. Cursor's own code lists more edit tools (StrReplace, MultiStrReplace, MultiEdit, ApplyPatch, EditNotebook), so EDIT_TOOLS in src/agents/hookcfg.js names them all in case an update reports raw names; a matcher that misses a name turns the guard off for those edits without any error. Not seen live yet: ApplyPatch, MultiStrReplace, MultiEdit and EditNotebook (their input shape is a guess; src/coord/target.js reads path, file_path, notebook keys and patch headers tolerantly). The debug log records tool_name and the tool_input field names of every call: if one is not covered, add it and a test.

## A permission hook must always print a well-formed answer

Cursor documents that a preToolUse answer that is not valid JSON, or does not match the schema, blocks the action even without failClosed. So the edit hook never prints {} for Cursor: every path, including no project, untrusted, off mode and every error, prints {"permission":"allow"} (Claude Code takes {}). Never use permission ask: Cursor rejects it as not implemented. Tests: test/hooks-edit.test.js (answer shapes, fail-open cases, the CLI with garbage input).

## After a refusal the file is spoken for, so the next agent queues behind it

Symptom: right after the owner stopped, a third agent is told the file is next in line for someone else, or a test expects a claim and gets none. Cause: an agent that was refused keeps a wait entry for 6 seconds (ACTIVE_MS) and goes first when the file frees up, even if it never comes back; its entry then lapses and the file is free again. Not a bug. In tests use another file for the next claim, or wait out the 6 seconds. Written down because it cost three wrong test expectations.

## The edit guard sees edits made with the agent's edit tools only

Symptom: two agents changed one file and nothing was held. Cause: a file written by a terminal command (echo, sed, a formatter), by an agent without a pre-edit hook (Codex, Gemini CLI, OpenCode, Copilot CLI), by a subagent (calls with parent_tool_call_id are skipped), or by a person in an editor never reaches the hook. Claims also depend on the stop hook; Cursor requested no stop at turn ends that were followed at once by the user's next message (best guess, T-006), so a claim can outlive its turn for up to 5 minutes (aca lock release frees it). Fix: none by design; keep CI and aca gate as the backstop.

## WSL one-liners with quotes fail in PowerShell 5.1

Symptom: wsl -e bash -c with double quotes inside fails with E_INVALIDARG (The parameter is incorrect). Cause: PowerShell 5.1 re-splits quotes when it passes arguments to a native program. Fix: write the bash script to a .sh file with LF endings and run wsl -e bash /mnt/c/path/file.sh. This WSL (Ubuntu 22.04) has no Node: the Linux test script downloads Node 22.12.0 with a checksum check into a throwaway folder and removes it at the end.

## aca trust needs --yes when no terminal is attached

Symptom: in a script or sandbox test, aca trust prints the commands and exits 1 with Not trusted, and the hooks then answer that they are inactive. Cause: aca trust asks a question and cannot ask without a terminal. Fix: aca trust --yes after you reviewed .aca/config.json. A timing test of the hooks done before that measures the untrusted path, which is much faster than the trusted one (edit 109 ms, stop 403 ms, start 718 ms when trusted).

## aca mem handoff replaces whole sections and keeps no backup

Symptom: a short --status wiped the long running Status list in mem/ACTIVE_CONTEXT.md, and --next and --blockers did the same to Next and Blockers. Cause: writeHandoff in src/memory/store.js replaces the whole body of every section whose flag is given and writes with writeAtomic, so there is no backup and no warning (only fields you leave out stay). Fix: read the section first and pass the full new text, or edit the file by hand. Recovery that worked with no git: the Cursor hook log keeps the full text of each edit made through the editor tools (file_path and content in the INPUT of a preToolUse), so the last edit before the handoff was extracted from there. Task T-013 makes the command safe.

## git push says the receiving end does not support the repository's hash algorithm

Symptom: git push -u origin main fails with 'the receiving end does not support this repository's hash algorithm'. Cause: the local repo uses SHA-1 (the git default) and the GitHub repo was created with SHA-256 (git ls-remote or the receive-pack advertisement shows object-format=sha256); the two formats cannot be mixed or converted. Fix: create the GitHub repo again with the default SHA-1 format, or rebuild the local repo with git init --object-format=sha256. Fixed on 2026-12-06 by recreating the remote as SHA-1.

## Claude Code uses PreCompact stdout as instructions for the summary

When a PreCompact hook exits 0 without blocking, Claude Code feeds its stdout to the compaction summary as instructions (docs: code.claude.com/docs/en/hooks). Our compact hook prints {} to keep the one-JSON-object rule. Do not put text there unless you mean to steer the summary, and keep it under 10,000 characters.
