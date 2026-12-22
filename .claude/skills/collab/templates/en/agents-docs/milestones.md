# Milestones

A milestone is one coherent iteration, such as building a new <!-- @if has.module -->module<!-- @else -->project<!-- @end -->, a set of features, or a refactor. Below, "doc root" means {{doc.base}}.

## When to open one

- **Open**: when <!-- @if has.module -->creating a module, <!-- @end -->adding features, or when a change spans several tasks.
- **Don't open**: for a single bug fix or a small tweak. Logs for that kind of work go in the doc root's `logs/<role>/`<!-- @if role.test -->, and test reports go in `test/reports/`<!-- @end -->.

## Naming and status

- Directory name `<two-digit number>-<short English topic>` (kebab-case), e.g. `01-init`, `02-batch-confirm`; numbers increase.
- The **current milestone** is whatever `milestones/README.md` says. A <!-- @if has.module -->module<!-- @else -->project<!-- @end --> has only one milestone in progress at a time.

## Layout

Create things only when needed; no empty placeholders.

```
milestones/<nn-topic>/
├── README.md         Goal, scope, status, completion date, summary   ← {{owner.readme}}
<!-- @if role.product -->
├── requirements.md   This milestone's requirements (optional)        ← PM
├── product/          Requirement details (as needed)                 ← PM
<!-- @end -->
<!-- @if role.design -->
├── design-spec.md    This milestone's visual changes (optional)      ← Designer
├── design/           Optional mockups and design details                      ← Designer
<!-- @end -->
<!-- @if role.develop -->
├── tasks.md          Task breakdown: goal, scope, deps, order; no code ← Developer
├── decisions.md      Open or in-progress trade-offs (optional)       ← Developer
├── develop/          Development details (as needed)                 ← Developer
<!-- @end -->
<!-- @if role.test -->
├── test-cases.md     This milestone's test cases                     ← Tester
├── test-report.md    This milestone's test report, rounds appended   ← Tester
├── test/             Test details (as needed)                        ← Tester
<!-- @end -->
└── logs/<role>/      This milestone's process logs                   ← every role
```

See the [milestone README template](templates/milestone-readme.md) for `README.md`. Work belonging to the milestone is logged only in its `logs/<role>/`.

## Closing

<!-- @if role.test -->
1. The Tester finishes this milestone's `test-report.md` with a verdict of "pass" or "pass with conditions".
<!-- @else -->
1. Confirm that this milestone's delivery <!-- @if test.any || has.checks -->has passed <!-- @if test.any -->the tests run by the Developer<!-- @end --><!-- @if test.any && has.checks --> and <!-- @end --><!-- @if has.checks -->the developer checks<!-- @end -->, and <!-- @end -->has been accepted by the user.
<!-- @end -->
2. Every role merges this milestone's changes into the root baseline, rewritten as the **final state**: no process wording such as "added in this milestone" or "previously xx", and no links back to the milestone.
<!-- @if role.product -->
   - The PM updates `requirements.md` and `product/`;
<!-- @end -->
<!-- @if role.design -->
   - The Designer updates `design-spec.md` and `design/` as needed;
<!-- @end -->
<!-- @if role.develop -->
   - The Developer updates `api-contract.md`, `architecture.md`, `develop/`, and `README.md`;
<!-- @end -->
<!-- @if role.test -->
   - The Tester adds the cases worth keeping for regression to the root `test-cases.md` and `test/`.
<!-- @end -->
<!-- @if role.develop -->
3. Clean up this milestone's `decisions.md`: write implemented decisions into the baseline and remove them; delete the file once empty; carry unimplemented ones to the next milestone.
<!-- @end -->
4. The {{owner.readme}} marks the milestone `README.md` as done with the completion date and a summary<!-- @if role.test --> (based on the test report)<!-- @end -->, and updates the status in `milestones/README.md`. That completes the archive.

## Archived milestones are reference only

- Archived milestone documents are **never edited** and are **not a current source of truth**; later work always follows the root baseline.
- To reuse something from an archive, its owner writes it into the baseline or the current milestone's documents; it only takes effect once written there. A link alone does not count.
- Leftover issues go into the next milestone or a new one.
