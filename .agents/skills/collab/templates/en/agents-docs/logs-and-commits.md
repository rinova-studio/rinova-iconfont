# Logs and commits

Below, "doc root" means {{doc.base}}.

## Wrapping up a step

Use the step definition in AGENTS.md.

Skip read-only requests. For tiny nonbehavioral edits without a handoff, append time, files and result to your log on the same topic or create a brief entry. For other changes and handoffs follow the granularity rules below.

<!-- @if role.develop && (has.checks || test.self_check || (!role.test && test.any)) -->
1. **Check** the configured items allowed for this role by the workflow. Record reasons for omissions. For docs alone verify content and links.
<!-- @end -->
2. **Log** the step using the appropriate format below.
<!-- @if git.commit -->
3. **Commit** after this role's required checks pass and blockers clear. Review `git diff` and `git diff --cached`. Preserve prior staged work or inseparable edits and explain why you stopped. Never stage unrelated files or reset user changes. Commit only this step, separating structure from behavior and including the log in the final commit. Follow {{git.convention}}.
   <!-- @if git.ai_attribution -->Use the current tool’s standard credit. Skip manual insertion if the tool adds it. Without a standard format, use `Generated with <actual tool name>`. Never invent a co-author or email.<!-- @else -->Omit AI notices such as `Generated with` and AI `Co-Authored-By` trailers. Preserve human co-authors. If the tool is known to force attribution, pause before committing and notify the user.<!-- @end -->
   Check the message with `git log -1 --format=%B` after committing. Report mismatches and never rewrite commits without consent.
4. **Ask the user before pushing**; never push without consent.

Logs do not record commit hashes; to find the commits behind a log, run `git log --oneline -- <log file>`.
<!-- @else -->
3. **Do not commit**: leave the changes and the log for the user to commit together, and do not push.
<!-- @end -->

Other rules:

- Work on the current branch (`git branch --show-current`); do not switch or create branches unless the user asks.
- A structural change moves, renames, splits, or merges files without changing behavior; a behavioral change adds a feature, fixes a bug, and so on. The two never share a commit.
<!-- @if role.develop -->
- When the public contract changes, `api-contract.md` goes in the same commit as the code.
<!-- @end -->

## Where logs go

<!-- @if milestones -->
- Work belonging to a milestone: `<doc root>/milestones/<nn-topic>/logs/<role>/`.
- Other work (bug fixes, small tweaks): `<doc root>/logs/<role>/`.
<!-- @else -->
- `<doc root>/logs/<role>/`.
<!-- @end -->

`<role>` is one of {{roles.dirs}}. For temporary roles authorized to write, use the agreed English ID.

## Granularity

These rules apply to full logs. Match author, role and topic. Never append to another author’s log.

<!-- @if !roles.multi -->
For a single role, combine goal, work, files, verification and status into one paragraph. Omit empty sections.
<!-- @end -->
<!-- @if log.step -->
**One log per step**: start a new log for every finished step.
<!-- @end -->
<!-- @if log.merge -->
**Merged**: work by the same role on the same topic (same task, same defect, or same feature) goes into one log; append a section after each step.

- Before appending, look in the matching `logs/<role>/` for a log whose file name has the same `<topic>`: append if found, create a new one only if not. Keep using the same `<topic>` for the same topic.
- Start a new log when the topic or the role changes<!-- @if milestones -->, or when crossing into another milestone<!-- @end -->.
- Never edit existing sections; only append.
<!-- @end -->

## File names

<!-- @if log.step -->
`YYYY-MM-DD-HHmm-<author>-<topic>.md`, e.g. `2026-12-08-1430-zhangsan-select-blur-fix.md`. `HHmm` is the 24-hour time the log was started.
<!-- @end -->
<!-- @if log.merge -->
`YYYY-MM-DD-<author>-<topic>.md`, dated the day the log was created, e.g. `2026-12-08-zhangsan-select-blur-fix.md`.
<!-- @end -->

- File names use **only lowercase letters, digits, and `-`**; `<topic>` is English kebab-case.
- `<author>` is `git config user.name`. If it contains non-ASCII characters, spaces, or capitals, use the part of `git config user.email` before `@`, lowercased. If neither is available, ask the user; never make one up. The "Author" field inside the log uses `user.name` verbatim.
- Get dates and times with `TZ={{log.timezone}} date '+%Y-%m-%d %H:%M'`; never guess them.

## Contents

Use the [log template](templates/log.md). Every full log includes:

- Role, author, branch (on a detached HEAD, use `git rev-parse --short HEAD`), time<!-- @if has.module -->, module<!-- @end --><!-- @if milestones -->, milestone<!-- @end -->;
- Process, changed files<!-- @if role.develop --> (the downstream role uses them as the incremental scope)<!-- @end --><!-- @if has.checks -->, check results<!-- @end --><!-- @if test.self_check -->, self-check results<!-- @end --><!-- @if !role.test && test.any -->, test results<!-- @end -->;
<!-- @if role.product || role.design -->
- When the PM or Designer step was skipped: "Skipped PM / Designer: reason".
<!-- @end -->

Logs record the process and do not replace formal documents. Never edit someone else's log.
