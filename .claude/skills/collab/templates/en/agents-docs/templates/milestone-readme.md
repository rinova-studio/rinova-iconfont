# Milestone README template

Maintained by the {{owner.readme}}. Fill in the status, completion date, and summary when closing.

```markdown
# <nn-topic> <topic>

- Status: in progress / done
- Completed: YYYY-MM-DD (write "—" if not done)
- Summary: <!-- @if role.test --><based on the test report; write "pending test report" until it exists><!-- @else --><delivery and acceptance outcome><!-- @end -->

## Goal

## Scope

- In:
- Out:

## Documents

| Document | Owner |
| --- | --- |
<!-- @if role.product -->
| `requirements.md` (optional) | PM |
<!-- @end -->
<!-- @if role.design -->
| `design-spec.md` (optional) | Designer |
<!-- @end -->
<!-- @if role.develop -->
| `tasks.md` | Developer |
| `decisions.md` (optional) | Developer |
<!-- @end -->
<!-- @if role.test -->
| `test-cases.md` | Tester |
| `test-report.md` | Tester |
<!-- @end -->
```
