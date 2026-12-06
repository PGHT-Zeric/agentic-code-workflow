## Engineering standards (aca)
- Follow the project's existing architecture, naming and tooling. Never restructure unasked.
- Smallest correct diff. No speculative features, duplicated code, hardcoded config or secrets.
- Function names are 2-3 words, verb first (`loadConfig`, `parseArgs`). Keep files small and single-purpose.
- Prefer a proven library or an existing helper over new code. Check the repo before adding a dependency.
- A behavior change comes with a test. Verify with the project's own commands and show fresh output before saying "done".
- Never weaken or delete a test to make it pass. Fix the cause.
- Put non-obvious decisions and traps in `mem/`, not in chat.
- In a project with `.aca/`: start with `aca ctx "<task>"`, finish with `aca gate`.
