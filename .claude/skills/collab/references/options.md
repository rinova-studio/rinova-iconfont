# Options

> 中文：[options.zh-CN.md](options.zh-CN.md). Both files say the same thing; keep them in sync.

Discuss choices in natural language. The AI maintains the sole configuration source in `.collab/settings.json`. Day-to-day work uses generated rules alone.

## Presets

Combine assignments, workflow and module stacks independently. Activate, skip or add roles such as an architecture reviewer for one task without writing settings. Persist only on explicit requests for future tasks.

All presets default to `relay: ask`, `log.granularity: merge` and `test.dev_self_check: true`. Only `solo` defaults to auto-commit. Both `dev-test` and `team` use manual commits.

| Preset | Roles | Milestones | Fits |
| --- | --- | --- | --- |
| `solo` | Developer | off | One person working with an AI; the AI codes, tests if testing is on, and logs |
| `dev-test` | Developer, Tester | off | An AI that writes code and then verifies it as the Tester, or a developer plus QA |
| `team` | PM, Designer, Developer, Tester | on | A real team, or the full chain from requirements to test reports |

## How to interview

Apply the user decision rule in the protocol core below during installation and reconfiguration. Carry forward choices the user has already made.

1. **Probe first, then ask**: look at what the repository already has (layout, `package.json` / `pyproject.toml` / `go.mod` / `Makefile`, test framework, lint config, commitlint, any existing AGENTS.md and `docs/`, `.claude/` and `.gemini/`, `git config user.name`) and use it to fill in defaults.
2. **Preset and document language first**: they select the defaults and the templates.
3. **Draft**: run `collab.py draft --project . --preset <preset> --lang <lang>` into a temporary file outside the project, and fill in the probed values (edit the file, or pass `--set key=value`).
4. **Confirm a summary** covering Ask items, handoffs, commit mode, AI attribution for automatic commits (off by default), milestones, commands and output paths. Bundle known choices and ask about gaps or conflicts. Show full JSON on request.
5. **Missing commands**. Leave unresolved commands empty after asking. Record unrun checks and never guess commands.

## Config format

Use a flat JSON object with nulls and arrays of strings. Merge this fragment into a draft. Role IDs start with a lowercase letter and allow lowercase letters, digits and hyphens. Trim the engineering preset or use only custom roles. Permissions must respect the protocol core. First matching handoff wins. Comma-separated reviewers must all approve, including after revisions.

```json
{
  "roles": ["develop", "audit", "test"],
  "role_specs": ["audit | Auditor | Review contracts | audit/ | Findings"],
  "routes": ["develop | API change | audit,test | develop"],
  "modules": ["api | Python | PEP 257 | Ruff | pytest"]
}
```

Use `draft --project <directory>` to probe manifests. Combine stacks per directory, preferring the closest module. Cross-check workspaces, source, lockfiles, CI and conventions. Correct detection and override suggestions manually. JS/TS uses JSDoc/TSDoc, ESLint/tsc and Vitest/Jest. Python uses PEP 257, Ruff/mypy and pytest/unittest. Rust uses rustdoc, rustfmt/Clippy and cargo test. Java uses Javadoc, Checkstyle and JUnit. Go uses Go doc, gofmt/go vet and go test. Java manifests containing spring-cloud add HTTP/RPC contract comments, BOM checks and Spring Cloud Contract. Recommend available code review, API documentation or browser testing skills per module without installing them. Fill check and test options using confirmed project commands. Suggestions grant no execution permission.

### Evidence, suggestions and inherited settings

- `probe --project .` prints read-only JSON. Review each module’s `evidence` for manifests, recognized dependencies and scoped names, simple declared versions, package manager and adjacent locks, script names and recognized leading tools. Keep names when versions are unclear. A namespace cannot establish ownership. Avoid copying script bodies, dependency URLs or credentials.
- Treat stacks, tools and commands in `suggestions` as candidates. Resolve conflicting manager evidence using `warnings` and CI before choosing commands. Confirm arguments, authorization and incremental versus full scope. Drafts take stack and module suggestions only. Explicit `--set` values win. Confirm commands separately.
- Upgrades inherit existing settings and fill missing defaults without probing or applying candidates. Preserve explicit choices and explain any proposed changes individually.

## All options

| Key | Option | Values | Default | Interview |
| --- | --- | --- | --- | --- |
| `version` | Protocol version | written by collab | current version | — |
| `project.name` | Project name | text | repository directory name | Confirm |
| `project.summary` | One-line summary | text | taken from the README | Confirm |
| `project.stack` | Stack | text | probed from dependency manifests | Confirm |
| `project.coding_rules` | Where existing coding standards live | paths / empty | probe `.cursor/rules/`, `CONTRIBUTING.md`, etc. | Confirm |
| `lang.comm` | Language for talking to the user | any language | the language the user is using | Confirm |
| `lang.doc` | Language for documents and logs; also selects the templates | `zh-CN` / `en` / another language name | same as `lang.comm` | **Ask** |
| `lang.filename` | Language of document file names (only when `lang.doc` is `zh-CN`) | `zh` / `en` | `zh` | Confirm when `zh-CN` |
| `roles` | Ordered IDs | preset or custom, at least one | per preset | Ask |
| `role_specs` | Assignments | pipe-separated ID, name, responsibility, write scope, deliverable | [] | Custom roles |
| `routes` | Handoffs | pipe-separated source, condition, reviewers, return role | [] | Branches |
| `modules` | Engineering rules | pipe-separated directory, stack, comments, checks, tests | [] | Verify per module |
| `relay` | When one AI covers several roles: stop at each handoff, or continue in the next role | `ask` / `auto` | `ask` | Confirm when there is more than one role |
| `doc.scope` | Doc scope | `project` / `module` / `both` | `project` | **Ask** |
| `doc.root` | Project doc root | path | `docs/` | — |
| `doc.module_dir` | Module doc directory name | directory name | `__docs__` | Confirm when module or both |
| `doc.module_map` | Module map | lines of `<directory> \| <kind> \| yes/no` (has UI) | drafted from the layout | **Ask** when module or both |
| `milestones` | Use milestones | `true` / `false` | per preset | Confirm |
| `test.kind` | Testing | `none` / `unit` / `e2e` / `unit+e2e` | `unit` if a test framework is found, otherwise `none` | **Ask** |
| `test.dev_self_check` | With a Tester, the Developer may run affected existing and new unit tests as a self-check | `true` / `false` | `true` | Confirm when Developer, Tester, and unit tests are all on |
| `test.unit_location` | Unit test location and naming | e.g. next to the source `*.test.ts`; `__tests__/` in the module | probed from existing tests | Confirm when unit tests are on |
| `test.unit_cmd` | Incremental unit test command (only tests related to the change) | command / empty | inferred from the framework | Confirm when unit tests are on |
| `test.unit_full_cmd` | Full unit test command | command / empty | e.g. the `test` script in `package.json` | Confirm when unit tests are on |
| `test.e2e_location` | E2E location and naming | path | probed | Confirm when E2E is on |
| `test.e2e_tool` | E2E tool and target | e.g. Playwright against the dev server | probed | Confirm when E2E is on |
| `test.e2e_cmd` | E2E run command | command / empty | probed | Confirm when E2E is on |
| `test.exclude` | Directories without tests | paths / empty | empty | Confirm when testing is on |
| `check.lint` | Lint command for changed files | command / empty | probed | Confirm when there is a Developer |
| `check.type` | Type check command | command / empty | probed | Confirm when there is a Developer |
| `check.build` | Build command | command / empty | probed | Confirm when there is a Developer |
| `log.granularity` | Log granularity | `step` / `merge` | `merge` | **Ask** |
| `log.timezone` | Log time zone | time zone name | the machine's time zone | — |
| `git.commit` | Whether the AI commits on its own | `auto` / `manual` | `manual` (`auto` for solo) | Confirm |
| `git.ai_attribution` | Include AI attribution in automatic commit messages | `true` / `false` | `false` | For automatic commits, enable only on explicit opt-in |
| `git.convention` | Commit message convention | text | follow commitlint config if present, otherwise Conventional Commits | Confirm |
| `comments` | Code comment standard | `none` / `jsdoc` / path to a project file | `none` | — |
| `agents_dir` | Protocol docs directory | path | `docs/agents/` | — |
| `shims` | Extra entry files that import AGENTS.md | any of `CLAUDE.md`, `GEMINI.md` / empty | empty; suggest the matching one when `.claude/` or `.gemini/` exists | Confirm |
| `vendor` | Directory for a copy of collab inside the project | `.agents/skills/` / empty | empty | Confirm for teams |

## Notes on each option

### Language `lang.*`

- `zh-CN` uses the zh-CN templates and `en` uses the en templates; both are complete built-in sets.
- Any other language (Japanese, for example) is generated from the en templates, translated by the AI, and then re-hashed with `collab.py stamp`; file names stay in English.
- The conversation language and the document language may differ, for example talking to the user in Chinese while writing documents in English.

### Roles `roles` and relay `relay`

- Follow the order in `roles`.
- With a single role, handoff and boundary rules shrink, but write scopes and logging still apply.
- `relay` matters when one AI covers several roles in a session. `ask` (default): after a step in one role, stop and say who it goes to; continue in the next role only once the user agrees. `auto`: continue in the next role right away until the chain is done. Stop on blockers, decisions or two failed fixes for one issue. Preserve the working state.

### Doc scope `doc.scope`

| Value | Meaning | Fits |
| --- | --- | --- |
| project | All documents live under `doc.root`; no module doc directories | Small projects, single apps, documentation for the project as a whole |
| module | Documents follow their module, in `<module>/<doc.module_dir>/` | Component libraries, large repos whose modules iterate independently |
| both | Project-wide and cross-module content at the project level; single-module content at the module level | Projects with both global planning and independent modules |

### Testing `test.*`

- `none`: no testing rules appear in the output. With a Tester, the Tester verifies changes manually against the acceptance criteria and writes reports.
- With a Tester, the Tester owns formal test runs, test reports, and re-tests, and writes and runs E2E tests. The Developer writes unit tests. The Tester writes them when there is no Developer.
  - `test.dev_self_check: true` (default): the Developer may run affected existing and new unit tests with a configured incremental command, as a self-check. The results go into the developer log, not the test report.
  - `test.dev_self_check: false`: the Developer runs no tests at all.
- Without a Tester: the Developer writes and runs unit tests, and also writes and runs E2E tests if enabled.
- Use configured incremental commands. Follow transitive dependencies for shared changes. Ask about full coverage if impact is unclear. Record baseline, working tree, tested files and related logs per round. Mark missing required checks unverified.

### Steps, logs, and commits

- A **step** ends at completion of a change request or at handoff. Record state, evidence, remaining work or blocker, next owner and action at handoff or interruption. Reconcile recent logs with actual changes when resuming.
- `log.granularity`:

  | Value | Meaning |
  | --- | --- |
  | step | Start a new log for every finished step |
  | merge | Work by the same role on the same topic (same task, defect, or feature) goes into one log, with a section appended per step; the AI first looks for an existing log with the same topic in the file name |

- `git.commit: auto`: the log goes into the same commit as the step's work, and logs record no commit hashes (`git log -- <log file>` finds them). `manual`: the AI does not commit; the user commits the work and the log together. Check staged and working diffs first. Skip auto-commit for prior staged files, inseparable changes, blockers or missing required checks.
- `git.ai_attribution` applies only to automatic commit messages. All presets and older configs missing this key default to off. Past commits do not imply consent. When enabled, use the current tool’s actual attribution once. This setting leaves Git identity, human co-authors, tool settings and commit history untouched.

### Shims `shims` and vendoring `vendor`

- Some tools read `CLAUDE.md` or `GEMINI.md` instead of AGENTS.md. A shim is a two-line file whose content imports AGENTS.md (`@AGENTS.md`). Shims are created only when the file does not exist; an existing file is never modified, and the AI asks the user to add the import line instead.
- `vendor` copies this skill (without `scripts/verify.py`) to `<vendor>collab/`, so teammates without the skill can still regenerate. External refresh checks the manifest. Missing inventories and local edits require consent to replace the whole copy. Clearing `vendor` does not delete an existing copy.

## Non-configurable protocol core

These rules are what the protocol rests on; there is no switch for them:

- Ask only when existing rules require a user decision. Do not add confirmation steps. For choices, prefer native clickable options. If unavailable, number the same choices and accept a number alone. Mark a recommendation only when justified and briefly explain why. Allow free-form additions and accept text answers to open questions. Recommendations and defaults grant no authorization. Until the user answers explicitly, pause at the decision point without switching roles or proceeding.
- Respect ownership. Log necessary cross-role corrections to links, names and typos. Hand semantic changes to the owner and ask the user about requirement choices.
- With a Tester, formal test runs, test reports, and re-tests belong to the Tester; the Developer runs at most the self-check that `test.dev_self_check` allows, plus configured developer checks.
- Testing is incremental only, unless the user explicitly asks for a full run.
- Pushing always requires the user's consent. Work on the current branch; never switch or create branches on your own.
- Structural changes (move, rename, split, merge; no behavior change) and behavioral changes (features, bug fixes) are committed separately.
- With milestones on: root-level documents describe only the current final state and never link to milestones; archived milestones are never edited and are not a current source of truth.
- Read-only requests leave files, logs and commits untouched. Tiny nonbehavioral edits without a handoff allow brief entries. Log other changes and handoffs in full. Include the log with the work when auto-committing.
- Folder names are in English; log file names use only lowercase letters, digits, and `-`.

## Upgrading to 3.1

Preserve existing settings including explicit `git.commit`. A missing value defaults to `manual`. Explain read-only and minor edit exceptions, single-paragraph solo logs, limited sync edits, impact-based self-checks, independent acceptance, resumption records and relay stop conditions. Review local differences before replacing an older copy without an inventory. Existing project docs and historical logs need no migration.
