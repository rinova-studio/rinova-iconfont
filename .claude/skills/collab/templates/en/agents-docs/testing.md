# Testing

<!-- @if test.any -->
## Who does what

| Task | Owner |
| --- | --- |
<!-- @if test.unit -->
| Write unit tests | <!-- @if role.develop -->Developer<!-- @else -->Tester<!-- @end --> |
| Run unit tests | <!-- @if role.test -->Tester<!-- @if test.self_check --> (the Developer may self-check)<!-- @end --><!-- @else -->Developer<!-- @end --> |
<!-- @end -->
<!-- @if test.e2e -->
| Write and run E2E tests | <!-- @if role.test -->Tester<!-- @else -->Developer<!-- @end --> |
<!-- @end -->
<!-- @if role.test -->
| Test cases, test reports, defect logging | Tester |
<!-- @end -->

<!-- @if role.develop && role.test && !test.self_check -->
The Developer **does not run any tests**, including the unit tests they wrote; the Developer only runs configured developer checks.
<!-- @end -->
<!-- @if test.self_check -->
The Developer may run affected existing and new unit tests with the incremental command as a self-check, recording the results under "Self-check results" in the developer log, not in the test report. Formal runs, reports, and re-tests belong to the Tester. The Developer never runs the full suite<!-- @if test.e2e --> or E2E tests<!-- @end -->.
<!-- @end -->

## Incremental only

- Start with changed files and direct callers. For shared libraries, public types, schema or build changes, follow transitive dependencies to affected modules and user journeys. If scope is unclear, describe the risks and request approval for a full run.
- For each formal run record direct and indirect impact, actual coverage, gaps with reasons and residual risks in the <!-- @if role.test -->report<!-- @else -->developer log<!-- @end -->. Mark unknown scope explicitly.
<!-- @if role.test -->
- Reconcile handoff logs with the working tree. Independently verify acceptance criteria and failure paths each round.
<!-- @end -->
- Never run the full suite unless the user explicitly asks.
<!-- @if has.exclude -->
- No tests are written for `{{test.exclude}}`; exclude it when defining the scope.
<!-- @end -->

<!-- @if test.unit -->
## Unit tests

- Location and naming: {{test.unit_location}}.
- Incremental run: `{{test.unit_cmd}}`
- Full run: `{{test.unit_full_cmd}}` (only when the user explicitly asks)
<!-- @if !has.unit_cmd -->
- **No run command is configured yet**: once a test framework is set up, add the command to "Collaboration config" in AGENTS.md and ask the AI to regenerate. Until then, keep writing unit tests but do not run them, and record "not run: no command configured" as the test result in the <!-- @if role.test -->report<!-- @else -->log<!-- @end -->.
<!-- @end -->
<!-- @end -->

<!-- @if test.e2e -->
## E2E

- Location and naming: {{test.e2e_location}}.
- Tool and target: {{test.e2e_tool}}.
- Run: `{{test.e2e_cmd}}`
<!-- @if !has.e2e_cmd -->
- **No run command is configured yet**: once the E2E environment is set up, add the command to "Collaboration config" in AGENTS.md and ask the AI to regenerate. Until then, keep writing E2E tests but do not run them, and record "not run: no command configured" as the test result in the <!-- @if role.test -->report<!-- @else -->log<!-- @end -->.
<!-- @end -->
- Cover critical paths only<!-- @if has.module -->, and only for modules with UI<!-- @end -->.
- Record skipped paths and reasons for unavailable environments or persistent timeouts. Block delivery if a required acceptance check remains unverified.
<!-- @end -->
<!-- @end -->

<!-- @if role.test -->
<!-- @if !test.any -->
This project has no automated tests. The Tester verifies changes manually (run them, walk through them) against the acceptance criteria and writes a test report.
<!-- @end -->

## Test reports

- Record the actual acceptance mode each round. Keep defect IDs stable and record recheck counts and evidence per the workflow.
- At each run record the baseline from `git rev-parse --short HEAD`, `git status --short`, tested files and related logs. Summarize staged, unstaged and untracked changes, adding a diff hash if needed. Note when there is no baseline.
- Write <!-- @if milestones -->milestone reports to the current `test-report.md` and other reports <!-- @end -->to `test/reports/YYYY-MM-DD-topic.md`.
- Use the [test report template](templates/test-report.md). Append a section per round; never edit earlier rounds.
- Use pass, pass with conditions, fail or unverified. Missing required evidence prevents a pass.

## Defect severity

| Severity | Meaning | Handling |
| --- | --- | --- |
| Blocker | Main path unusable, data loss, or testing cannot continue | Must be fixed<!-- @if milestones --> before the milestone can close<!-- @end --> |
| Major | Affects a key scenario | Fix in this round, or explicitly defer |
| Minor | Experience or consistency issue | Record in the report; does not block |

<!-- @if role.develop -->
Defects go back to the Developer to fix<!-- @if test.unit --> and cover with unit tests<!-- @end -->; the Tester re-runs the affected cases and appends the results to the report.
<!-- @end -->
<!-- @end -->
