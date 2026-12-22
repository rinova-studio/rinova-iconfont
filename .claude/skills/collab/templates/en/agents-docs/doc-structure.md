# Doc structure

## Where documents live

<!-- @if scope.project -->
All project documents live in `{{doc.root}}`, called the "doc root" below.
<!-- @end -->
<!-- @if scope.module -->
Documents follow their module and live in `<module>/{{doc.module_dir}}/`, called the "doc root" below. Identify modules from the list below; do not centralize them in `{{doc.root}}`.
<!-- @end -->
<!-- @if scope.both -->
Documents live at two levels with the same internal structure; both are called the "doc root" below:

| Level | Location | Contents |
| --- | --- | --- |
| Project | `{{doc.root}}` | Global rules, cross-module requirements and design, overall architecture, cross-module milestones |
| Module | `<module>/{{doc.module_dir}}/` | Content about that module only |

- When unsure, ask "would this still hold for another module?" If yes, it goes at the project level; if not, at the module level.
- Write each piece of content in one place only; the other level links to it instead of repeating it.
<!-- @if milestones -->
- Milestones follow their scope: a single-module milestone lives at the module level, a cross-module one at the project level.
<!-- @end -->
<!-- @end -->
<!-- @if has.module -->

{{module.list}}

Modules come in two kinds, given by the third column of each module list line (yes means it has a UI):

- **With UI** (components, pages, etc.): <!-- @if role.design -->the Designer joins when the UI changes. <!-- @end --><!-- @if test.e2e -->E2E tests may be written.<!-- @end -->
- **Logic only**: <!-- @if role.design -->no design step. <!-- @end --><!-- @if test.e2e -->no E2E tests.<!-- @end -->

When a submodule has its own `{{doc.module_dir}}/`, its documents live there and the parent module's `README.md` only links to them.
<!-- @end -->

`{{agents_dir}}` holds the collaboration protocol docs. It is not project documentation, and no role edits it.

## Directory tree

Create things only when needed; **no empty placeholder files or directories**. A small project or module may have just a `README.md`.

```
<doc root>/
├── README.md              Entry: purpose, status<!-- @if milestones -->, current milestone<!-- @end -->, doc index   ← {{owner.readme}}
<!-- @if role.product -->
├── requirements.md        Current requirements: scope, business rules, acceptance criteria  ← PM
├── product/               Requirement details (as needed)                ← PM
<!-- @end -->
<!-- @if role.design -->
├── design-spec.md         Current visual and interaction spec             ← Designer
├── design/                Agreed mockups and design details     ← Designer
<!-- @end -->
<!-- @if role.develop -->
├── api-contract.md        Current public contract: APIs, params, events, exports  ← Developer
├── architecture.md        Layers and data flow (only when complex)        ← Developer
├── develop/               Development details (as needed)                 ← Developer
<!-- @end -->
<!-- @if role.test -->
├── test-cases.md          Long-term regression cases                      ← Tester
├── test/                  Test details (as needed)                        ← Tester
│   └── reports/           Reports outside milestones: YYYY-MM-DD-topic.md ← Tester
<!-- @end -->
<!-- @if milestones -->
├── milestones/
│   ├── README.md          Milestone index: number, topic, status, current ← {{owner.readme}}
│   └── <nn-topic>/        One milestone; see the Milestones doc
<!-- @end -->
└── logs/<role>/           Process logs<!-- @if milestones --> (work outside milestones)<!-- @end -->            ← every role
```

<!-- @if test.any -->
Test files do not live in the doc root; see the testing guide for their location.
<!-- @end -->

## Main documents and role folders

<!-- @if engineering -->
Engineering roles use the following summaries and detail folders.

| Role | Main document | Role folder |
| --- | --- | --- |
<!-- @if role.product -->
| PM | `requirements.md` | `product/` |
<!-- @end -->
<!-- @if role.design -->
| Designer | `design-spec.md` | `design/` |
<!-- @end -->
<!-- @if role.develop -->
| Developer | `api-contract.md`, `architecture.md` | `develop/` |
<!-- @end -->
<!-- @if role.test -->
| Tester | `test-cases.md` | `test/` |
<!-- @end -->
<!-- @end -->
<!-- @if has.specs -->
Organize custom role documents by assigned write scopes and deliverables.
<!-- @end -->

- **Main documents summarize**: scope, general rules, shared rules, overview tables, and an index of details. Reading one gives the full picture.
- **Role folders hold details**: itemized content (a single field, a single API, a group of cases, one mockup), one item or one category per file.
- **No details, no folder**: anything that fits in a sentence goes straight into the main document.
- **No duplication**: each detail is written once; the main document keeps the overview table and links to it.
- Role folders may have subfolders by category, named in English. When a detail maps one-to-one to code, it may be named after the code identifier for easy lookup.

## Current baseline

<!-- @if milestones -->
Documents in the doc root (outside `milestones/` and `logs/`) are the **current baseline**:

- They describe the current **final state**; reading them gives the full picture. They do not describe any milestone's process and never hold two conflicting versions.
- They **never link to or cite milestone documents**; whatever is needed is written into the baseline. The only exception: the doc index in `README.md` may list `milestones/README.md`.
- There is no decision log; the reason behind a decision is written next to the conclusion.
- Exception: `test/reports/` is a process record; reports are added one by one and never edited.
<!-- @else -->
- Formal documents describe the current **final state**: no process, never two conflicting versions. The process goes into logs.
- The reason behind a decision is written next to the conclusion, not in a separate document.
<!-- @end -->

## Writing conventions

- Documents are written in {{lang.doc}}; code identifiers stay as they are.
<!-- @if !filename.en -->
- File names use the document language; the entry document is always `README.md`; folder names are in English.
<!-- @else -->
- File names use English kebab-case; the entry document is always `README.md`; folder names are in English.
<!-- @end -->
- Use the file names given here; do not add numbered files<!-- @if milestones --> (except milestone directory numbers)<!-- @end -->.
- Headings start at level 1 (the document name). The top of `README.md` states the location, status<!-- @if milestones -->, current milestone<!-- @end -->, and last update; see the [README template](templates/readme.md).
<!-- @if role.design -->
- Optional mockups and images go in `design/` at the matching level and are referenced by relative path.
<!-- @end -->
- Existing documents that do not follow this structure need not be migrated. If you migrate them, do it in a separate commit and fix the links in that same commit.
