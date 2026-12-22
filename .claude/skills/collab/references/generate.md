# Generation rules

> 中文：[generate.zh-CN.md](generate.zh-CN.md). Both files say the same thing; keep them in sync.

This document explains how the "Collaboration config" becomes the target project's AGENTS.md and protocol docs. The principle is **trim by config**: generate only what the selected roles and options need, and leave no conditionals in the output, so every line the AI reads applies to this project.

`scripts/collab.py` implements these rules; use it whenever Python 3.8+ is available. This document is its specification, and the procedure to follow by hand when Python is not available.

Protocol version: **3.0.1**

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

The installer **generates only the files above**. It does not create project documents such as `README.md` or requirements, and it creates no empty directories; each role creates documents as real work needs them.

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

`<!-- # ... -->` comments are notes for the installer; remove them when generating. The config block contains no conditional blocks.

Conditional blocks and placeholders inside code fences (` ``` `) are processed too; the directory trees and log templates rely on this.

## 4. Placeholders

`{{key}}` is replaced by the config value; keys are the same as in `options.md`, e.g. `{{doc.root}}`, `{{test.unit_cmd}}`. These derived values depend on the template language:

| Placeholder | zh-CN | en |
| --- | --- | --- |
| `{{version}}` | protocol version | same |
| `{{sha}}` | content hash of the generated block (section 7) | same |
| `{{config_sha}}` | digest of normalized settings (section 7) | same |
| `{{source}}` | where to get collab: `https://github.com/jove-rina/rinova-skills`; with `vendor`, `<vendor>collab/ · ` followed by that URL | same |
| `{{lang.doc}}` | 简体中文 | `English` for `en`; the language name as configured otherwise |
| `{{y:KEY}}` | the value of KEY written as YAML (section 7); only in the config block | same |
| `{{roles.list}}` | selected roles in chain order joined by 「、」; role names 产品、设计、开发、测试 | joined by `, `; role names PM, Designer, Developer, Tester |
| `{{roles.chain}}` | selected roles joined by ` → `; a single role is just its name | same |
| `{{roles.infer}}` | only the selected roles, joined by 「；」: 写需求 → 产品；出视觉稿 → 设计；改代码、写单测 → 开发；执行测试、写 E2E、出报告 → 测试 | joined by `; `: writing requirements → PM; producing mockups → Designer; changing code or writing unit tests → Developer; running tests, writing E2E or test reports → Tester |
| `{{next.product}}` / `{{next.design}}` / `{{next.develop}}` | the next role in the chain; 「用户」 if there is none | the next role's name prefixed with `the`, e.g. `the Designer`; `the user` if there is none |
| `{{owner.readme}}` | 「开发」 if the Developer is selected, otherwise the first role in the chain | same, with English role names |
| `{{roles.dirs}}` | log directories of the selected roles joined by 「、」, e.g. 「`develop`（开发）、`test`（测试）」 | joined by `, `, e.g. `` `develop` (Developer), `test` (Tester) `` |
| `{{doc.base}}` | project: `` `{{doc.root}}` ``; module: `` `<模块>/{{doc.module_dir}}/` ``; both: 「`{{doc.root}}`（项目层）或 `<模块>/{{doc.module_dir}}/`（模块层）」 | project and module as on the left (with `<module>`); both: `` `{{doc.root}}` (project level) or `<module>/{{doc.module_dir}}/` (module level) `` |
| `{{link.X}}` | relative path from the current file to protocol doc X, with X the zh-CN name; e.g. in AGENTS.md `{{link.日志与提交}}` is `docs/agents/日志与提交.md` | X is the en name; e.g. `{{link.logs-and-commits}}` is `docs/agents/logs-and-commits.md` |

Log directory names are always `product`, `design`, `develop`, `test`, in every language.

Command and path values are stored raw in the config, without backticks; the templates add them. Descriptive values (`*_location`, `test.e2e_tool`, `doc.module_map`) may carry their own Markdown.

An empty value renders as 「无」 (zh-CN) or `none` (en). Outside the config block, every line that then contains `` `无` `` or `` `none` `` is deleted, so a command or path that is not set drops its whole line or table row.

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
- The config block uses the same English keys and values in every language; only its comments follow the template language.

## 7. Markers, hashes, and the config block

AGENTS.md has three parts in a fixed order:

1. The generated block, from `<!-- collab:generated <version> sha=<hash> BEGIN… -->` to `<!-- collab:generated END -->`: the generated rules.
2. The config block, from `<!-- collab:config BEGIN… -->` to `<!-- collab:config END -->`: a heading, one sentence, and the config in a ` ```yaml ` fence.
3. "Project notes" (zh-CN: 项目补充): maintained by the project; the installer never touches it.

Replace each block independently, preserving user text before, between and after them. Require one matching pair of each kind from the same generator, generated block first. Stop on incomplete, overlapping, mixed or duplicate markers even with force.

The first line of every file generated in `agents_dir` is a marker in the document language:

- zh-CN: `<!-- 由 collab {{version}} 生成（sha=<hash>）。要改规则，请改 AGENTS.md 的「协作配置」后让 AI 用 collab 重新生成，不要手改本文件。collab：{{source}} -->`
- en: `<!-- Generated by collab {{version}} (sha=<hash>). To change the rules, edit "Collaboration config" in AGENTS.md and ask the AI to regenerate with collab. Do not edit this file by hand. collab: {{source}} -->`

`<hash>` is the first 12 hex digits of the SHA-256 of the UTF-8 text it covers: for AGENTS.md, everything after the BEGIN line up to `<!-- collab:generated END -->`; for a protocol doc, everything after the first line. A file whose hash no longer matches was edited by hand. When generating by hand without a way to compute hashes, write `sha=none`; such files are treated as unverified.

Add ` config_sha=<digest>` after `BEGIN` in the config opening marker. Normalize all settings with defaults, then serialize as compact JSON with sorted keys, UTF-8, unescaped non-ASCII, separators `,` and `:`, and no trailing newline. Use the first 12 hex digits of SHA-256. Use `config_sha=none` when manual hashing is unavailable. Translation and `stamp` preserve this value. In every language `check` recomputes it and requests regeneration for a missing, invalid or mismatched digest.

Append ` source_sha=<digest>` after `config_sha`. Render the selected AGENTS.md and protocol docs including original markers, config and hashes, before inserting this field, user notes, pending directories or translations. Hash the map of relative paths to full rendered text using the same JSON and digest rules above. Use `source_sha=none` if manual hashing is unavailable. Translation and `stamp` preserve the original value. For all languages `check` compares it against a fresh render and requests regeneration if missing or different even at the same version.

Config values are written as YAML: an empty value as nothing after the colon; booleans as `true` / `false`; `doc.module_map` as `- item` lines; other lists as `[a, b]`; a string in double quotes when it starts with a YAML indicator character, contains `: ` or ` #`, or could be read as a boolean, null, or number.

Read a legacy blank `test.kind` as `none` and emit the explicit value `none` on regeneration.

## 8. Steps

What `collab.py generate` does; follow the same steps by hand:

1. **Read the config**: from the file given with `--config`, otherwise from the config block in AGENTS.md. Refuse when the config or the existing generated block is from a newer collab. Fill missing options with defaults and report them. Validate: every key known and every value allowed; required values present; at least one role; a module map for module or both scope; a Developer or Tester when testing is on; a unit test location when unit tests are on; an E2E location and tool when E2E is on. Use project-relative paths without symbolic links for protocol and vendor outputs.
2. **Render** every output in section 2 whose condition holds:
   1. Evaluate conditional blocks, keep the true branches, and remove every `@if` / `@else` / `@end` and `<!-- # -->` comment;
   2. Apply section 5 to template literals and only the file name part of link placeholders.
   3. Expand remaining placeholders and drop empty lines per section 4.
   4. Tidy up: renumber ordered lists and collapse runs of blank lines. Sections and tables that are empty by design for users to fill in stay, such as "Process" in the log template or the "Defects" table in the test report;
   5. Add the marker and hash (section 7).
3. **Assemble AGENTS.md**: replace the generated and config blocks and keep the rest. An AGENTS.md without markers is either kept under "Project notes" (merge) or replaced (overwrite), as the user decides.
4. **Protect hand edits**: a file whose hash does not match, or a file at an output path that collab did not generate, is overwritten only with the user's consent (`--force`). Without consent nothing is written.
5. **Obsolete files**: generated files in `agents_dir`, and in the directories the old generated block linked to, that the config no longer produces; and collab shims no longer listed in `shims`. List them; delete them only with the user's consent (`--prune`). At the end of the config block outside YAML, persist old directories with pending docs as `<!-- collab:pending ["old/"] -->`. Include them in generation and audits until cleanup. Keep entries for retained edits and omit empty lists.
6. **Shims**: create each listed shim that does not exist. Never modify an existing file; ask the user to add `@AGENTS.md` to it instead.
7. **Vendor**. Check `<vendor>collab/.collab-files.json`, a map of relative file paths to full SHA-256 hashes excluding itself, Python caches and .DS_Store. A missing or invalid manifest or any added, missing or changed file requires consent. Use `--replace-vendor` to replace only a recognized collab copy with a backup. Other conflicts still block writes. `--force` covers all conflicts. Reject nested source and destination trees. Skip copying onto the running copy. Stage the new tree and manifest on the same filesystem, move the old tree aside and restore it if the swap fails. Reject replacement of a newer copy with an older one. Even `--force` cannot replace another skill, an unrecognized directory or a shared checkout. External `check` also compares the current skill inventory excluding the maintainer script `verify.py`, reporting content differences even at the same version.
8. **Translate** if the document language is "other", then stamp the hashes.

## 9. Self-check

`collab.py` checks these after rendering and `collab.py check` repeats them on an installed project. When generating by hand, check each one: Before writing, validate the assembled files including user text and pending directories. Report size overruns without truncating user content.

- [ ] No leftover `{{`, `@if`, `@else`, `@end`, or `<!-- #` in the generated files.
- [ ] `AGENTS.md` is at most **8 KB** and each protocol doc at most **12 KB**. If AGENTS.md is too large, move explanations into the protocol docs and keep only hard rules and routing in AGENTS.md.
- [ ] Relative links in AGENTS.md and the protocol docs all resolve.
- [ ] Unselected roles have no responsibilities, write scope, workflow steps, or handoff rows in the output.
- [ ] Disabled options (milestones, unit tests, E2E, comment standard) leave no rules behind.
- [ ] All generated files are in one language (apart from code identifiers and config values), with no wording from the other template set.
- [ ] Commands and paths in the generated text match the config block.
