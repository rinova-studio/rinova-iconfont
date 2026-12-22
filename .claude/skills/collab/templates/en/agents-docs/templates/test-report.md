# Test report template

<!-- @if milestones -->
Changes inside a milestone go in that milestone's `test-report.md`, appending rounds; changes outside milestones go in `test/reports/YYYY-MM-DD-topic.md`.
<!-- @else -->
Write to `test/reports/YYYY-MM-DD-topic.md`.
<!-- @end -->

```markdown
# <topic> test report

- Tester: <git config user.name>
- Branch: <git branch --show-current>
<!-- @if milestones -->
- Milestone: <nn-topic> (write "none" if there is none)
<!-- @end -->
- Scope: incremental (list the changed files and affected callers) / full (state who asked for it)

## Round N (YYYY-MM-DD)

- Acceptance mode: separate context / same session self-check
- Reviewer and independent evidence:
- Baseline: <git rev-parse --short HEAD or no baseline>
- Tested tree: <clean or summary of staged, unstaged and untracked changes>
- Tested files and related logs: <paths>
- Direct and indirect impact: <callers, modules and user journeys>
- Actual coverage: <verified paths>
- Gaps and reasons: <paths and limitations>
- Residual risks: <impact and follow-up>

| Type | Command / case | Result |
| --- | --- | --- |
<!-- @if test.unit -->
<!-- @if has.unit_cmd -->
| Unit tests | `{{test.unit_cmd}} ...` | passed N / failed N |
<!-- @else -->
| Unit tests | No command configured | Not run |
<!-- @end -->
<!-- @end -->
<!-- @if test.e2e -->
<!-- @if has.e2e_cmd -->
| E2E | Case ID | pass / fail / skipped: reason |
<!-- @else -->
| E2E | No command configured | Not run |
<!-- @end -->
<!-- @end -->
<!-- @if !test.any -->
| Manual check | Acceptance item | pass / fail |
<!-- @end -->

### Defects

| ID | Severity | Description | Status | Failed rechecks in a row (N/2) | Evidence |
| --- | --- | --- | --- | --- | --- |

## Verdict

pass / pass with conditions / fail / unverified
```

- Scope defaults to incremental; a full run must state who asked for it.
- Append a section per round; never edit earlier rounds.
