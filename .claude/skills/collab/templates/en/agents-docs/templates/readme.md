# README template

The entry document of a doc root is always `README.md`, maintained by the {{owner.readme}}.

```markdown
# <name>

<!-- @if has.module -->
- Location: `<code directory>`
- Kind: with UI / logic only
<!-- @end -->
- Status: in progress / stable / maintenance
<!-- @if milestones -->
- Current milestone: <nn-topic> (write "none" if there is none)
<!-- @end -->
- Last updated: YYYY-MM-DD

## Purpose

<What problem it solves and who uses it.>

## Current state

<Enough to understand everything as it stands. Describe the final state, not the process.>

## Doc index

| Document | Owner |
| --- | --- |
<!-- @if role.product -->
| `requirements.md` | PM |
<!-- @end -->
<!-- @if role.design -->
| `design-spec.md` | Designer |
<!-- @end -->
<!-- @if role.develop -->
| `api-contract.md` | Developer |
| `architecture.md` | Developer |
<!-- @end -->
<!-- @if role.test -->
| `test-cases.md` | Tester |
<!-- @end -->
<!-- @if milestones -->
| `milestones/README.md` (milestone index) | {{owner.readme}} |
<!-- @end -->
```

- List only documents that exist; no empty placeholder files.
<!-- @if milestones -->
- Only the doc index may list `milestones/README.md`; nothing else links to milestones.
<!-- @end -->
