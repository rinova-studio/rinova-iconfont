# Generation rules

> 中文：[generate.zh-CN.md](generate.zh-CN.md). Both files say the same thing; keep them in sync.

This document explains how the "Collaboration config" becomes the target project's AGENTS.md and protocol docs. The principle is **trim by config**: generate only what the selected roles and options need, and leave no conditionals in the output, so every line the AI reads applies to this project.

`scripts/collab.py` implements these rules; use it whenever Python 3.8+ is available. This document is its specification, and the procedure to follow by hand when Python is not available.

Protocol version: **3.4.0**

## 1. Which template set

There are two built-in template sets, `templates/zh-CN/` and `templates/en/`. Their files correspond one to one and their conditional blocks are structured identically; only the wording differs.

| Document language `lang.doc` | Templates | File names |
| --- | --- | --- |
| `zh-CN` | `zh-CN` | per `lang.filename`: Chinese (`zh`, default) or English (`en`, via the mapping in section 5) |
| `en` | `en` | English |
| Any other language | `en`, then translate the text into that language | English |

All template paths below are relative to the selected set, written `<locale>/`.

## 2. Outputs

| Output | zh-CN template | en template | Generated when |
| --- | --- | --- | --- |
| `<project root>/AGENTS.md` | `AGENTS.template.md` | `AGENTS.template.md` | always |
| `.collab/settings.json` | — | — | installation, migration or settings version upgrade |
| Roles | `agents-docs/角色与分工.md` | `agents-docs/roles.md` | always |
| Doc structure | `agents-docs/文档结构.md` | `agents-docs/doc-structure.md` | always |
| Workflow | `agents-docs/工作流程.md` | `agents-docs/workflow.md` | always |
| Logs and commits | `agents-docs/日志与提交.md` | `agents-docs/logs-and-commits.md` | always |
| Milestones | `agents-docs/里程碑.md` | `agents-docs/milestones.md` | `milestones` |
| Testing | `agents-docs/测试.md` | `agents-docs/testing.md` | `test.any \|\| role.test` |
| Comments | `agents-docs/注释.md` | `agents-docs/comments.md` | `comments.jsdoc` |
| Log template | `agents-docs/templates/日志模板.md` | `agents-docs/templates/log.md` | always |
| README template | `agents-docs/templates/README模板.md` | `agents-docs/templates/readme.md` | always |
| Milestone README template | `agents-docs/templates/里程碑README模板.md` | `agents-docs/templates/milestone-readme.md` | `milestones` |
| Test report template | `agents-docs/templates/测试报告模板.md` | `agents-docs/templates/test-report.md` | `role.test` |
| Shims | — | — | each file listed in `shims` that does not exist yet |
| Copy of collab | — | — | `vendor` is set: `<vendor>collab/` |

Files under `agents-docs/` are generated into `<agents_dir>/`, keeping their relative paths. A shim contains a marker comment and one line, `@AGENTS.md`. The copy of collab is this skill directory without `scripts/verify.py`.

Except for upgrade backups in section 12, the installer **generates only the files above**. It does not create project documents such as `README.md` or requirements, and it creates no empty directories; each role creates documents as real work needs them.

## 3. Conditional blocks

Templates express conditions as HTML comments. Blocks may nest and may sit inside a single line:

```markdown
<!-- @if role.test && test.unit -->
Kept only when there is a Tester and unit tests are on
<!-- @else -->
Kept otherwise
<!-- @end -->
```

Operators: `!` (not), `&&` (and), `||` (or); parentheses are allowed.

| Condition | True when |
| --- | --- |
| `role.product` / `role.design` / `role.develop` / `role.test` | PM / Designer / Developer / Tester is selected |
| `roles.multi` | more than one role is selected |
| `relay.auto` | `relay` is `auto` |
| `scope.project` / `scope.module` / `scope.both` | `doc.scope` is exactly project / module / both |
| `has.module` | `doc.scope` is module or both |
| `milestones` | milestones are on |
| `test.unit` / `test.e2e` | unit tests / E2E are on |
| `test.any` | `test.kind` is not `none` |
| `test.self_check` | Developer and Tester are selected, unit tests are on with a configured command, and `test.dev_self_check` is true |
| `log.step` / `log.merge` | log granularity is `step` / `merge` |
| `git.commit` | `git.commit` is `auto` |
| `git.ai_attribution` | AI attribution enabled. Use only inside the `git.commit` condition |
| `comments.jsdoc` / `comments.file` | the comment standard is JSDoc / a project file |
| `filename.en` | generated file names are English (always true for en; true for zh-CN when `lang.filename` is `en`) |
| `has.coding_rules` | `project.coding_rules` is set |
| `has.exclude` | `test.exclude` is set |
| `has.checks` | at least one of `check.lint`, `check.type`, `check.build` is set |
| `has.unit_cmd` / `has.e2e_cmd` | `test.unit_cmd` / `test.e2e_cmd` is set |

`<!-- # ... -->` comments are notes for the installer; remove them when generating. The state block contains no conditional blocks.

Conditional blocks and placeholders inside code fences (` ``` `) are processed too; the directory trees and log templates rely on this.

## 4. Placeholders

Enable `engineering` for any selected engineering preset role. Nonempty `role_specs`, `routes`, `modules` enable `has.specs`, `has.routes`, `has.modules` respectively. Wrap each line as a table row in `{{specs.rows}}`, `{{routes.rows}}`, `{{modules.rows}}`. Join module map entries with semicolons for `{{module.list}}`. Use the role after testing or the user for `{{next.test}}`.

`{{key}}` is replaced by the config value; keys are the same as in `options.md`, e.g. `{{doc.root}}`, `{{test.unit_cmd}}`. These derived values depend on the template language:

| Placeholder | zh-CN | en |
| --- | --- | --- |
| `{{version}}` | protocol version | same |
| `{{sha}}` | content hash of the generated block (section 7) | same |
| `{{config_sha}}` | digest of normalized settings (section 7) | same |
| `{{source}}` | where to get collab: `https://github.com/rinova-studio/rinova-skills`; with `vendor`, `<vendor>collab/ · ` followed by that URL | same |
| `{{lang.doc}}` | 简体中文 | `English` for `en`; the language name as configured otherwise |

| `{{roles.list}}` | selected roles in chain order joined by 「、」; role names 产品、设计、开发、测试 | joined by `, `; role names PM, Designer, Developer, Tester |
| `{{roles.chain}}` | selected roles joined by ` → `; a single role is just its name | same |
| `{{roles.infer}}` | only the selected roles, joined by 「；」: 写需求 → 产品；界面或交互设计 → 设计；改代码、写单测 → 开发；执行测试、写 E2E、出报告 → 测试 | joined by `; `: writing requirements → PM; UI or interaction design → Designer; changing code or writing unit tests → Developer; running tests, writing E2E or test reports → Tester |
| `{{next.product}}` / `{{next.design}}` / `{{next.develop}}` | the next role in the chain; 「用户」 if there is none | the next role's name prefixed with `the`, e.g. `the Designer`; `the user` if there is none |
| `{{owner.readme}}` | 「开发」 if the Developer is selected, otherwise the first role in the chain | same, with English role names |
| `{{roles.dirs}}` | log directories of the selected roles joined by 「、」, e.g. 「`develop`（开发）、`test`（测试）」 | joined by `, `, e.g. `` `develop` (Developer), `test` (Tester) `` |
| `{{doc.base}}` | project: `` `{{doc.root}}` ``; module: `` `<模块>/{{doc.module_dir}}/` ``; both: 「`{{doc.root}}`（项目层）或 `<模块>/{{doc.module_dir}}/`（模块层）」 | project and module as on the left (with `<module>`); both: `` `{{doc.root}}` (project level) or `<module>/{{doc.module_dir}}/` (module level) `` |
| `{{link.X}}` | relative path from the current file to protocol doc X, with X the zh-CN name; e.g. in AGENTS.md `{{link.日志与提交}}` is `docs/agents/日志与提交.md` | X is the en name; e.g. `{{link.logs-and-commits}}` is `docs/agents/logs-and-commits.md` |

Log directory names are always `product`, `design`, `develop`, `test`, in every language.

Command and path values are stored raw in the config, without backticks; the templates add them. Descriptive values (`*_location`, `test.e2e_tool`, `doc.module_map`) may carry their own Markdown.

An empty value renders as 「无」 (zh-CN) or `none` (en). Outside the state block, every line that then contains `` `无` `` or `` `none` `` is deleted, so a command or path that is not set drops its whole line or table row.

## 5. File name mapping

For Chinese templates with English file names, map template literals and link targets using this table. Take output names from the corresponding English template paths. Preserve user values, directory prefixes and project notes verbatim.

| Chinese | English |
| --- | --- |
| 需求文档.md | requirements.md |
| 设计规范.md | design-spec.md |
| 接口契约.md | api-contract.md |
| 架构设计.md | architecture.md |
| 测试用例.md | test-cases.md |
| 开发任务.md | tasks.md |
| 决策记录.md | decisions.md |
| 测试报告.md | test-report.md |
| 角色与分工.md | roles.md |
| 文档结构.md | doc-structure.md |
| 工作流程.md | workflow.md |
| 日志与提交.md | logs-and-commits.md |
| 里程碑.md | milestones.md |
| 测试.md | testing.md |
| 注释.md | comments.md |
| 日志模板.md | log.md |
| README模板.md | readme.md |
| 里程碑README模板.md | milestone-readme.md |
| 测试报告模板.md | test-report.md |

Replace longer names first: `README模板.md` is part of `里程碑README模板.md`, so the latter must be replaced first.

The entry document is always `README.md` and folder names are always English. Project document names in the en templates are the right-hand column.

## 6. Language

- `lang.doc` selects the template set (section 1). For any other language, generate from the en templates, then translate the text into that language; keep the structure, rules, code identifiers, file names, and marker comments unchanged. Then run `collab.py stamp` so the hashes match the translated text.
- `lang.comm` becomes the first instruction in AGENTS.md.
- Store settings separately as JSON.

## 7. Markers, hashes, and the state block

AGENTS.md has three parts in a fixed order:

1. The generated block, from `<!-- collab:generated <version> sha=<hash> BEGIN… -->` to `<!-- collab:generated END -->`: the generated rules.
2. `<!-- collab:state BEGIN… -->` … `<!-- collab:state END -->` holds only digests and pending directories.
3. "Project notes" (zh-CN: 项目补充): maintained by the project; the installer never touches it.

Replace each block independently, preserving user text before, between and after them. Require one matching pair of each kind from the same generator, generated block first. Stop on incomplete, overlapping, mixed or duplicate markers even with force.

The first line of every file generated in `agents_dir` is a marker in the document language:

- zh-CN: `<!-- 由 collab {{version}} 生成（sha=<hash>）。要改规则，请改项目配置后让 AI 用 collab 重新生成，不要手改本文件。collab：{{source}} -->`
- en: `<!-- Generated by collab {{version}} (sha=<hash>). To change the rules, edit project settings and ask the AI to regenerate with collab. Do not edit this file by hand. collab: {{source}} -->`

`<hash>` is the first 12 hex digits of the SHA-256 of the UTF-8 text it covers: for AGENTS.md, everything after the BEGIN line up to `<!-- collab:generated END -->`; for a protocol doc, everything after the first line. A file whose hash no longer matches was edited by hand. When generating by hand without a way to compute hashes, write `sha=none`; such files are treated as unverified.

Add ` config_sha=<digest>` after `BEGIN` in the config opening marker. Normalize all settings with defaults, then serialize as compact JSON with sorted keys, UTF-8, unescaped non-ASCII, separators `,` and `:`, and no trailing newline. Use the first 12 hex digits of SHA-256. Use `config_sha=none` when manual hashing is unavailable. Translation and `stamp` preserve this value. In every language `check` recomputes it and requests regeneration for a missing, invalid or mismatched digest.

Append ` source_sha=<digest>` after `config_sha`. Render the selected AGENTS.md and protocol docs including original markers, digests and hashes, before inserting this field, user notes, pending directories or translations. Hash the map of relative paths to full rendered text using the same JSON and digest rules above. Use `source_sha=none` if manual hashing is unavailable. Translation and `stamp` preserve the original value. For all languages `check` compares it against a fresh render and requests regeneration if missing or different even at the same version.

The only settings source is `.collab/settings.json`. Seed it from a JSON draft and edit in place thereafter. Only migration reads the single YAML fence in legacy `collab:config`. Preserve explicit values. Preview and validate all outputs. Stop on conflicting edits or competing settings, including under `--force`.

**Interrupted migration**. After writing the protocol docs, atomically publish a temporary `.collab/.migration.json` record before publishing settings and then AGENTS.md. It holds the version and SHA-256 fingerprints of the project identity (resolved path, device and inode), original entry, intended entry and serialized JSON. It contains no settings or instructions. Remove it after verification.

On restart, `check` reports the record and `stamp` stops. Preview with `generate --dry-run`. The generator recalculates the intended output and checks the project, entry, protocol docs and settings against the interruption state. With the original entry intact, finish the recorded migration only if JSON is absent or matches exactly. If the new entry was already published, verify it and its JSON before clearing the record. Preserve everything on a mismatch. Never infer a migration from matching settings alone. Without the generator, stop and reconcile any interrupted or dual-source state manually.

Read a legacy blank `test.kind` as `none` and emit the explicit value `none` on regeneration.

## 8. Steps

What `collab.py generate` does; follow the same steps by hand:

1. Read settings per section 7. Refuse when the config or the existing generated block is from a newer collab. Fill missing options with defaults and report them. Validate: every key known and every value allowed; required values present; at least one role; a module map for module or both scope; a Developer or Tester when testing is on; a unit test location when unit tests are on; an E2E location and tool when E2E is on. Use project-relative paths without symbolic links for protocol and vendor outputs.
2. **Render** every output in section 2 whose condition holds:
   1. Evaluate conditional blocks, keep the true branches, and remove every `@if` / `@else` / `@end` and `<!-- # -->` comment;
   2. Apply section 5 to template literals and only the file name part of link placeholders.
   3. Expand remaining placeholders and drop empty lines per section 4.
   4. Tidy up: renumber ordered lists and collapse runs of blank lines. Sections and tables that are empty by design for users to fill in stay, such as "Process" in the log template or the "Defects" table in the test report;
   5. Add the marker and hash (section 7).
3. **Assemble AGENTS.md**: replace the generated and state blocks and keep the rest. An AGENTS.md without markers is either kept under "Project notes" (merge) or replaced (overwrite), as the user decides.
4. **Protect hand edits**: a file whose hash does not match, or a file at an output path that collab did not generate, is overwritten only with the user's consent (`--force`). Without consent nothing is written.
5. **Obsolete files**. In `agents_dir`, previously linked directories and pending directories, consider only files with a Collab header at the relative paths from section 2 in either language. Include the project's own `templates/`. List outputs no longer produced and removed Collab shims. Show the deletion plan with `--dry-run --prune` and delete only with consent. Retain hand edits unless `--force` was approved. Record old directories still needing cleanup at the end of the state block as `<!-- collab:pending ["old/"] -->`. Omit empty lists.
   - **Project boundaries**. Traverse top down. Skip subtrees with their own `.collab/`, `AGENTS.md` or `.git` file or directory. Check ancestors even for directly recorded old paths. Use the same boundaries for preview, generation, `check` and `stamp`. Reject explicit cross-project writes or stamp targets even with force.
   - **Publication and rollback**. Preflight changed files, deletion targets and parent directories, including on migration and cleanup previews. Stage each file beside its destination, flush, sync and atomically replace it, preserving existing permissions and project notes. On retry, only discard a matching staging file whose bytes are a prefix of the expected output. For caught failures, roll back writes and deletions together, restoring missing parents, files and modes. Report any unresolved paths.
   - **Interrupted cleanup**. Publish the old directories in `collab:pending` before deleting anything. Clear completed entries only after verifying deletion. After a forced stop, `check` reports the remaining obsolete files. Preview again, retry authorized cleanup and run `check`. This supports process interruption without promising power-loss recovery.
6. **Shims**: create each listed shim that does not exist. Never modify an existing file; ask the user to add `@AGENTS.md` to it instead.
7. **Vendor**. Check `<vendor>collab/.collab-files.json`, a map of relative file paths to full SHA-256 hashes excluding itself, Python caches and .DS_Store. Keep raw hashes. For manifest and package comparisons, also accept an exact hash match after converting uniform LF to CRLF or vice versa in UTF-8 .md and .py files without NUL or lone CR. A missing or invalid manifest or any added, missing or changed file requires consent. Use `--replace-vendor` to replace only a recognized collab copy with a backup. Other conflicts still block writes. `--force` covers all conflicts. Reject nested source and destination trees. Skip copying onto the running copy. Stage the new tree and manifest on the same filesystem, move the old tree aside and restore it if the swap fails. Reject replacement of a newer copy with an older one. Even `--force` cannot replace another skill, an unrecognized directory or a shared checkout. External `check` also compares the current skill inventory excluding the maintainer script `verify.py`, reporting content differences even at the same version.
8. **Translate** if the document language is "other", then stamp the hashes.

## 9. Self-check

`collab.py` checks these after rendering and `collab.py check` repeats them on an installed project. When generating by hand, check each one: Before writing, validate the assembled files including user text and pending directories. Report size overruns without truncating user content.

- [ ] No leftover `{{`, `@if`, `@else`, `@end`, or `<!-- #` in the generated files.
- [ ] `AGENTS.md` is at most **8 KB** and each protocol doc at most **12 KB**. If AGENTS.md is too large, move explanations into the protocol docs and keep only hard rules and routing in AGENTS.md.
- [ ] Relative links in AGENTS.md and the protocol docs all resolve.
- [ ] Unselected roles have no responsibilities, write scope, workflow steps, or handoff rows in the output.
- [ ] Disabled options (milestones, unit tests, E2E, comment standard) leave no rules behind.
- [ ] All generated files are in one language (apart from code identifiers and config values), with no wording from the other template set.
- [ ] Commands and paths in the generated text match settings.json.

Render relay rules regardless of default role count to cover temporary assignments. Workflow includes read-only defaults for added roles, temporary handoffs, review limits and developer checks on separate lines.

Require unique project-relative module paths. Reviewers must be unique and exclude the initiating role. All endpoints must be active. Verify the migrated entry and settings before swapping the shared copy.

## 10. Discovery and read-only advisories

1. Combine manifests by directory for `probe` and `draft --project`. Inspect dependencies, devDependencies, peerDependencies and optionalDependencies in package.json. Identify simple framework majors such as Vue, TypeScript, Vite, Element Plus and scoped names. Preserve package identifiers without assigning ownership. Include up to eight direct scoped dependencies in stack summaries and keep the full evidence list. Compare packageManager with adjacent lockfiles. Suggest commands from scripts names only for a known, consistent manager. Report only recognized leading tools and never run scripts. Generation and migration do not read these suggestions.
2. Only nonstandard legacy YAML vendor paths require `--migrate-vendor none` or `--migrate-vendor shared`, mapping to null or `.agents/skills/`. Without a choice, exit 2 even under force. Leave old directories intact. Legacy audit requests migration and returns 1.
3. Preview, generation and audit scan text outside managed entry blocks, directly linked local Markdown and project notes in the protocol directory (up to 256 KiB, excluding symlinks and generated files). Flag legacy references and possible check scope differences such as project `pnpm typecheck` versus self-check `pnpm typecheck:changed`. Skip fenced code and removal notices. File and line advisories preserve the original text and exit code. Review complex commands and multiline descriptions manually.
4. When a shared copy has a valid inventory and matches the incoming package file by file, skip installation and preserve manifest and file timestamps.

## 11. User decisions

Always include the core user decision rule before the starting steps in AGENTS.md for every scenario, role and preset. Retain it across tools, role counts and relay modes without promising a particular interface. It governs existing decision points only. With `ask`, wait for consent before switching roles. With `auto`, continue automatic handoffs when no blocker or decision is pending. Add no handoff or confirmation for a single role. Preserve these constraints in translation.

## 12. Upgrade existing project documents

Upgrade directly to 3.3.0 from either build of 3.2.0 or earlier versions. If you updated only the protocol, choose full migration to include previously skipped documents. Preserve 3.2 annotations, existing review fields and prior backups. Skip the backup choice when no documents qualify.

For full migration run once before publishing the receipt and entry when migrating YAML or upgrading an entry older than 3.3.0. Ordinary generation leaves project documents alone. Inspect the root README and UTF-8 Markdown up to 256 KiB each under the documentation root and enabled module documentation directories. Skip protocol, nested project, symlink, example and template paths. Exclude fenced and indented code, quotes, comments and front matter. Report oversized or undecodable documents for review.

- In standard current guides and explicitly active milestone tasks, redirect clear instructions to edit or consult the AGENTS.md collaboration config to .collab/settings.json. Add reviewer and independent evidence to report fields in test cases. Leave project-specific mockup requirements for review.
- Preserve logs, decisions and milestones with closed or unknown status. Append Collab 3.3 notes with original line numbers for legacy settings, mandatory mockups or independent acceptance claims. Role switching by one AI is self-check only.
- In old test reports label same-session rounds as self-checks. Preserve qualifications, outcomes and coverage. Mark reviewer and independent evidence as unverified. Preserve existing review fields or unclear modes and flag them for review. See scripts/document_upgrade.py for matching rules. When working manually only adapt clear matches.
- Preview per-file diffs and review line numbers without writing. Before applying, back up original bytes at .collab/backups/docs-3.3/<SHA-256>/<relative path>.bak. Reuse identical backups and stop on conflicts. Roll back backups and document writes with generation. Retry interrupted upgrades as usual, skipping annotated records.

`update.py` and `collab.py generate` share these options. Use `--documents protocol` without a backup option for protocol only. Use `--documents full` with `--document-backups keep` or `--document-backups discard` for full migration. The CLI is noninteractive and defaults to full migration with backups retained. Cancel by skipping the write. Use identical options for preview and application, toggling only `--apply` or `--dry-run`. Check both scripts with `--help`. If the installed updater lacks these options, run from a verified candidate directory supporting them.

Document adaptation runs only on upgrade from before 3.3.0. After protocol-only upgrade, same-version generation will not migrate skipped documents. Full preview shows the count, diffs and which backups will be kept, reused or removed after verification. Skip the backup question when no documents qualify. Discard still writes backups, reads back documents and backups and checks the protocol and vendored copy. Roll back on verification failure. After success remove only document backups created by this run with unchanged identity and contents. Preserve pre-existing matching backups, other backups and leftovers from interrupted runs. Report cleanup failures by path and never delete in bulk. Projects needing translation and stamp must retain backups.

## 13. Design decisions

Render design judgment and handoff requirements only for `role.design`. Accept direct user requests and, when enabled, PM handoffs. Use direction, existing guidelines, authority, risk and rework cost to decide whether to proceed or clarify. Explore only when useful. Distinguish direction selection from delivery acceptance. Required human review blocks even automatic relay until approved. Otherwise add no approval step. Projects choose option count, preview format, documents and reviewers. The demo process is illustrative only. Add no settings or persistent preferences and preserve write scopes, required reviews and role switching rules.
