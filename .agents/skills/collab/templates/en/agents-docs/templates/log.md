# Log template

<!-- @if log.step -->
One log per step. File name `YYYY-MM-DD-HHmm-<author>-<topic>.md`.

```markdown
# <topic>

- Role: <role>
- Author: <git config user.name>
- Branch: <git branch --show-current>
- Status: <state | completed work and evidence | pending work or blocker | next owner and action>
- Time: YYYY-MM-DD HH:mm
<!-- @if has.module -->
- Module: `<module path>`
<!-- @end -->
<!-- @if milestones -->
- Milestone: <nn-topic> (write "none" if there is none)
<!-- @end -->
- Related: <issue / task number; delete this line if none>

## Process

## Changed files

<!-- @if has.checks -->

## Check results
<!-- @end -->
<!-- @if test.self_check -->

## Self-check results
<!-- @end -->
<!-- @if !role.test && test.any -->

## Test results
<!-- @end -->
```
<!-- @end -->
<!-- @if log.merge -->
Merged. File name `YYYY-MM-DD-<author>-<topic>.md`. Write the header once, append a section per step, and never edit earlier sections. Before appending, look for an existing log by `<topic>`.

```markdown
# <topic>

- Role: <role>
- Author: <git config user.name>
<!-- @if has.module -->
- Module: `<module path>`
<!-- @end -->
<!-- @if milestones -->
- Milestone: <nn-topic> (write "none" if there is none)
<!-- @end -->
- Related: <issue / task number; delete this line if none>

## YYYY-MM-DD HH:mm <step summary>

- Branch: <git branch --show-current>
- Status: <state | completed work and evidence | pending work or blocker | next owner and action>

### Process

### Changed files

<!-- @if has.checks -->

### Check results
<!-- @end -->
<!-- @if test.self_check -->

### Self-check results
<!-- @end -->
<!-- @if !role.test && test.any -->

### Test results
<!-- @end -->
```
<!-- @end -->

- Get the time with `TZ={{log.timezone}} date '+%Y-%m-%d %H:%M'`.
<!-- @if git.commit -->
- The log is in the same commit as the step's work and records no commit hashes; find them with `git log --oneline -- <log file>` when needed.
<!-- @end -->
<!-- @if role.develop -->
- "Changed files" lists the files changed in the step; the downstream role uses it as the incremental scope.
<!-- @end -->
<!-- @if role.product || role.design -->
- When the PM or Designer step was skipped, add a header line: `- Skipped: Designer (reason)`.
<!-- @end -->
