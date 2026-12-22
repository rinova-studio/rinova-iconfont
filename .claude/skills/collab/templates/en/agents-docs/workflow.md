# Workflow

Chain: **{{roles.chain}}**. Below, "doc root" means {{doc.base}}.

## Resume and hand off

- <!-- @if role.test -->As Tester, derive cases first as described in Tester step 1. <!-- @end -->Read the latest status and linked evidence at the end of each relevant role log for this issue. Consult older entries only for gaps or conflicts. Compare task documents with actual changes, acceptance criteria and open work. Follow current user instructions and clarify conflicts.
- Before a handoff or interruption, append one line to the step log with status, completed work and evidence, outstanding work or blocker, next owner and action. Use in progress, awaiting verification, needs fixes, blocked or done. Append new states on resumption to preserve history.
- Only checks assigned to the current role are required for this step. <!-- @if roles.multi -->Pending downstream acceptance does not block a configured handoff<!-- @if git.commit --> or an eligible step commit<!-- @end -->. List pending checks and owners at handoff. <!-- @end -->Claim task completion only after all required acceptance checks pass.

## Failures and blockers

- **Failed** means a completed check found a defect. Record evidence and withhold the commit. Have the owner fix it and recheck the result.<!-- @if roles.multi --> Follow `relay` for handoffs<!-- @if role.test && role.develop --> (the Tester returns the defect to the Developer, then retests the fix)<!-- @end -->. A defect alone does not block handoff.<!-- @end -->
- **Unverified** means the environment or command is missing or the result cannot be reproduced. Record why and continue independent work. If a required check for this role is blocked or a decision is needed, stop automatic handoffs, withhold the commit and ask the user with evidence.
- **Failed rechecks** start at 0/2 on discovery. Count each distinct fix once if its recheck fails, regardless of reruns. Track by defect ID or root cause even if the error changes. Keep the count when unverified and reset on a pass. Append counts and evidence to the log and verify them when resuming across sessions. At 2/2 stop automatic fixes, handoffs and commits. Show evidence and ask the user to decide.

<!-- @if role.product || role.design -->
## Upstream steps are not gates

Not every task has to go through the whole chain:

<!-- @if role.product -->
- When the requirement is already written in the task, issue, or user instruction, no requirements document is needed; downstream roles can start right away.
<!-- @end -->
<!-- @if role.design -->
- Changes without UI impact (logic fixes, refactors, API changes) skip design<!-- @if has.module -->; logic-only modules never go through design<!-- @end -->.
- For new UI or visible visual changes with a Designer assigned, the Designer delivers mockups first and the Developer implements them.
<!-- @end -->
- Whichever step is skipped, the downstream role writes one line in its log: "Skipped PM / Designer: reason".
<!-- @end -->

<!-- @if role.product -->
## PM

1. Read the doc root `README.md`<!-- @if milestones --> and the current milestone's `README.md`<!-- @end -->, plus the existing `requirements.md`.
2. Write requirements: business rules, interaction flows, acceptance criteria. <!-- @if milestones -->This milestone's requirements go in the milestone's `requirements.md`; <!-- @end -->itemized details go in `product/`.
3. Do not write code-level content (field types, API implementation, etc.).
4. Write the log, finish the step (see "Steps" in AGENTS.md), and hand off to {{next.product}}.
<!-- @end -->

<!-- @if role.design -->
## Designer

1. Read the requirements<!-- @if role.product --> (`requirements.md` and `product/`)<!-- @end --> and the existing `design-spec.md`.
2. **Mockups are mandatory**: SVG, or an HTML demo that opens directly, placed in `design/`.
3. Summarize visual and interaction rules in <!-- @if milestones -->this milestone's <!-- @end -->`design-spec.md`; put details in `design/`.
4. Write the log, finish the step, and hand off to {{next.design}}.
<!-- @end -->

<!-- @if role.develop -->
## Developer

1. Read the doc root `README.md`<!-- @if milestones --> and the current milestone's `README.md`<!-- @end --><!-- @if role.product -->, `requirements.md`<!-- @end --><!-- @if role.design -->, `design-spec.md`<!-- @end -->; look up details in the role folders via each main document's index.
<!-- @if milestones -->
2. For milestone work, break it down in the milestone's `tasks.md`: goal, scope, dependencies, order; no code. When a task's design is complex, put the details in this milestone's `develop/`.
<!-- @end -->
3. Implement.<!-- @if has.coding_rules --> Follow `{{project.coding_rules}}`.<!-- @end --><!-- @if comments.jsdoc --> Write comments per [Comments](comments.md).<!-- @end -->
<!-- @if test.unit -->
4. Write or extend unit tests for the changed logic; see [Testing](testing.md) for location and naming.
<!-- @end -->
<!-- @if role.test && !test.self_check -->
5. <!-- @if has.checks -->Run only configured developer checks. <!-- @end -->**Do not run any tests**; testing belongs to the Tester.
<!-- @end -->
<!-- @if test.self_check -->
5. <!-- @if has.checks -->Run only configured developer checks. <!-- @end -->Run affected existing and new unit tests as a self-check. See [Testing](testing.md). Formal testing belongs to the Tester.
<!-- @end -->
<!-- @if !role.test && (has.checks || test.any) -->
5. <!-- @if has.checks -->Run only configured developer checks. <!-- @end --><!-- @if test.any -->Verify affected paths using configured commands and record missing ones as not run; see [Testing](testing.md).<!-- @end -->
<!-- @end -->
6. If the public contract changes, update `api-contract.md` alongside the code.
7. Write the developer log: changed files<!-- @if has.checks -->, check results<!-- @end --><!-- @if test.self_check -->, self-check results<!-- @end --><!-- @if !role.test && test.any -->, test results<!-- @end -->. Finish the step<!-- @if git.commit --> (log and code in the same commit)<!-- @end --> and hand off to {{next.develop}}.
<!-- @end -->

<!-- @if role.test -->
## Tester

When supported and authorized, acceptance may use a separate context. Supply the original requirements, protocol and workspace location. Confirm access to the same uncommitted changes. Otherwise verify independently in this session using the same sequence.

1. Derive normal, boundary and failure cases from the original requirements and acceptance criteria first. Then compare actual diffs, handoff records and existing cases. Gather fresh evidence for this round.
<!-- @if test.any -->
2. Follow [Testing](testing.md) for configured runs. Record results and verification gaps.
<!-- @else -->
2. This project has no automated tests. Verify the change manually (run it, walk through it) against the acceptance criteria.
<!-- @end -->
3. Add to <!-- @if milestones -->this milestone's <!-- @end -->`test-cases.md`; when there are many cases, group them into files under `test/`.
4. Write a test report using the [test report template](templates/test-report.md): <!-- @if milestones -->changes inside a milestone go in that milestone's `test-report.md`; everything else goes in <!-- @end -->`test/reports/YYYY-MM-DD-topic.md`.
5. Log defects by severity<!-- @if role.develop --> and hand them back to the Developer; after the fix, re-test and append a new round to the report<!-- @end -->.
6. Write the test log and finish the step.
<!-- @end -->

## Parallel work

Tasks that do not conflict can run in parallel. A finished task can move to the next step without waiting for the rest.
