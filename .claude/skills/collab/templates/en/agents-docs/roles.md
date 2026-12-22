# Roles

Roles in this project: {{roles.list}}. Chain: {{roles.chain}}.

Below, "doc root" means {{doc.base}}.

<!-- @if engineering -->
## Responsibilities and write scope

The table assigns ownership. See General rules for limited sync edits. Document paths are relative to the doc root.

| Role | Responsibilities | Write scope |
| --- | --- | --- |
<!-- @if role.product -->
| PM | Gathers requirements; writes business rules, interaction flows, and acceptance criteria; nothing at the code level | `requirements.md`, `product/`<!-- @if milestones --> (root and milestones)<!-- @end -->, `logs/product/` |
<!-- @end -->
<!-- @if role.design -->
| Designer | Decides when to clarify or explore, designs UI and interactions, and checks agreed criteria | `design-spec.md`, `design/`<!-- @if milestones --> (root and milestones)<!-- @end -->, `logs/design/` |
<!-- @end -->
<!-- @if role.develop -->
| Developer | Breaks down tasks and implements features<!-- @if test.unit -->; writes unit tests<!-- @end --><!-- @if !role.test && test.e2e -->; writes E2E tests<!-- @end --><!-- @if role.test && !test.self_check -->; **does not run tests or do test acceptance**<!-- @end --><!-- @if test.self_check -->; may run affected existing and new unit tests as a self-check, but does no test acceptance<!-- @end --> | Code, `README.md`, `api-contract.md`, `architecture.md`, `develop/`<!-- @if milestones --> (root and milestones), `milestones/README.md`, milestone `README.md`, `tasks.md`, `decisions.md`<!-- @end --><!-- @if test.unit -->, unit test files<!-- @end --><!-- @if !role.test && test.e2e -->, E2E scripts<!-- @end -->, `logs/develop/` |
<!-- @end -->
<!-- @if role.test -->
| Tester | <!-- @if test.unit --><!-- @if !role.develop -->Writes unit tests and runs them when configured.<!-- @else -->Runs unit tests when configured.<!-- @end --> <!-- @end --><!-- @if test.e2e -->writes E2E tests and runs them once configured, <!-- @end --><!-- @if !test.any -->verifies changes manually against the acceptance criteria; <!-- @end -->writes test cases and test reports; logs defects | `test-cases.md`, `test/`<!-- @if milestones --> (root and milestones), milestone `test-report.md`<!-- @end --><!-- @if test.e2e -->, E2E scripts<!-- @end --><!-- @if !role.develop && test.unit -->, unit test files<!-- @end -->, `logs/test/` |
<!-- @end -->

<!-- @if !role.develop -->
The {{owner.readme}} maintains `README.md`<!-- @if milestones --> and `milestones/README.md`<!-- @end -->.
<!-- @end -->
<!-- @if role.develop && role.test && test.unit && !test.self_check -->
The split for unit tests is fixed: **the Developer writes them, the Tester runs them**. The Developer only runs configured developer checks, never tests.
<!-- @end -->
<!-- @if test.self_check -->
The split for unit tests: **the Developer writes them and may run affected existing and new unit tests as a self-check**, recording the results under "Self-check results" in the developer log. The Tester owns formal runs, reports, and re-tests; test reports count only the Tester's own runs.
<!-- @end -->

## Handoffs

<!-- # One row per pair of adjacent roles in the chain; defects found by the Tester go back to the Developer. -->
| From | To | What is handed over |
| --- | --- | --- |
<!-- @if role.product -->
| PM | {{next.product}} | `requirements.md` (with acceptance criteria) |
<!-- @end -->
<!-- @if role.design -->
| Designer | {{next.design}} | Agreed design deliverables, results and limitations. If human review is required, obtain approval before handoff |
<!-- @end -->
<!-- @if role.develop -->
| Developer | {{next.develop}} | Developer log: changed files<!-- @if has.checks -->, developer check results<!-- @end --><!-- @if test.self_check -->, self-check results<!-- @end --><!-- @if !role.test && test.any -->, test results<!-- @end --> |
<!-- @end -->
<!-- @if role.test && role.develop -->
| Tester | Developer | Defects in the test report; after the Developer fixes them, the Tester re-tests |
<!-- @end -->
<!-- @if role.test && !role.develop -->
| Tester | {{next.test}} | Test report |
<!-- @end -->

<!-- @if !role.product || !role.design || !role.develop || !role.test -->
## Missing roles

<!-- @if !role.product -->
- **No PM**: requirements come from user instructions or issues; no requirements document is written.<!-- @if role.develop --> The Developer records a requirements summary in <!-- @if milestones -->`tasks.md`<!-- @else -->the developer log<!-- @end -->.<!-- @end -->
<!-- @end -->
<!-- @if !role.design -->
- **No Designer**: there is no mockup step. UI changes follow the existing look and feel; note this in the log.
<!-- @end -->
<!-- @if !role.test && test.any -->
- **No Tester**: the Developer uses configured commands for affected tests, logs results and reasons for omissions, and summarizes them on request.
<!-- @end -->
<!-- @if !role.test && !test.any -->
- **No Tester**: delivery is <!-- @if has.checks -->judged by the developer checks (configured checks only) and <!-- @end -->accepted by the user.
<!-- @end -->
<!-- @if !role.develop -->
- **No Developer**: leave application code untouched.<!-- @if test.any --> The Tester may maintain enabled test scripts.<!-- @end -->
<!-- @end -->
<!-- @end -->

<!-- @end -->
## General rules

- Correct links, names or obvious typos affected by this task and log files and reasons. Never edit others’ logs, acceptance decisions or archives.
- Hand off changes in meaning, responsibility or acceptance criteria. Record evidence, proposal and owner. Resolve ambiguous requirements with the user first.
- Logs record the process; they do not replace formal documents.
<!-- @if roles.multi -->
- One AI may cover several roles in turn within a session (see "Steps" in AGENTS.md for when to switch), but each piece of work still follows the write scope and log directory of the role it was done under.
<!-- @end -->


Switching roles within one AI is self-checking. Independent review requires another person or a separate isolated AI to assess acceptance criteria independently. Record reviewer, evidence and gaps.<!-- @if role.test --> Preserve testing ownership.<!-- @end -->
<!-- @if role.test -->
After acceptance hand off to {{next.test}}.
<!-- @end -->
<!-- @if has.specs -->

## Project assignments

Hard rules take priority over these assignments, which replace preset defaults. Log by role ID and deliver in entry-point order.

| ID | Name | Responsibility | Write scope | Deliverable |
| --- | --- | --- | --- | --- |
{{specs.rows}}
<!-- @end -->
<!-- @if has.routes -->

## Conditional handoffs

Use the first match before default sequencing, respecting relay consent. Reviewers work in parallel, read-only. Resume after the final reviewer only on unanimous approval. Consolidate objections with evidence, return for revision and repeat review. Pause on absence or conflict.

| From | Condition | Reviewers | Return to |
| --- | --- | --- | --- |
{{routes.rows}}
<!-- @end -->
