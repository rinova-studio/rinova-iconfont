---
name: collab
description: Installs, upgrades, reconfigures, or audits the collab protocol, a root AGENTS.md plus protocol docs (default docs/agents/) that tell AI agents the project's roles (PM / Designer / Developer / Tester), where docs live, milestones, testing, logging, and commits; Chinese or English templates or any language the user names. Use when the user wants to set up collaboration rules, generate or initialize AGENTS.md, change the collab config (roles, doc scope, testing, milestones, logs, language), regenerate, upgrade, check the latest collab release, or check an AGENTS.md. 为项目安装、升级、修改或体检 collab 协作协议（AGENTS.md + 协议细则）；用户要装协作规范、生成或初始化 AGENTS.md、改协作配置（角色、文档范围、测试、里程碑、日志、语言）、重新生成、升级、查询 collab 最新版本或检查 AGENTS.md 时使用。Not needed for day-to-day work under an existing AGENTS.md.
---

# collab

> 中文：[SKILL.zh-CN.md](SKILL.zh-CN.md). Both files say the same thing; read whichever matches the conversation language, and keep them in sync when editing.

This skill is an **installer**: it interviews the user for the project's collaboration config, and `scripts/collab.py` renders a generic collaboration protocol trimmed to that config.

- **Installation and configuration interviews**. Ask only when existing rules require a user decision. Do not add confirmation steps. For choices, prefer native clickable options. If unavailable, number the same choices and accept a number alone. Mark a recommendation only when justified and briefly explain why. Allow free-form additions and accept text answers to open questions. Recommendations and defaults grant no authorization. Until the user answers explicitly, pause at the decision point without switching roles or proceeding.
- **Settings**. Convert natural language into the sole source `.collab/settings.json`. Separate evidence from suggestions with `probe --project <directory>`. Use `draft --project <directory>` and the options guide to verify modules, tools, skills and overrides. Preview and complete one-time YAML migration before changing old settings. Daily work needs no settings access. Use workflow rules for temporary assignments. Persist only explicit requests for future tasks. Default to zero copies. Only teams opting in share `.agents/skills/collab/`. Add tool imports on demand. Use `--project-only` for project upgrades to preserve personal installations.
- **Output**: `AGENTS.md` at the project root (rules + index + project notes) and a protocol docs directory (default `docs/agents/`); optionally shims (`CLAUDE.md` / `GEMINI.md` that import AGENTS.md) and a copy of this skill inside the project.
- **Who it is for**: one developer having an AI work through the roles (presets `solo`, `dev-test`), or a small team spelling out ownership, doc locations, testing, and logging for every AI tool its members use (preset `team`).
- **Languages**: built-in Simplified Chinese (`zh-CN`) and English (`en`) templates; any other document language is generated from `en` and translated.
- **No tool-specific features**: the execution rules are plain Markdown that any AI able to read AGENTS.md can follow. After generation, day-to-day work no longer needs this skill.

## Files

| File | Purpose |
| --- | --- |
| `references/options.md` | Presets, every option, how to interview and the non-configurable protocol core |
| `references/generate.md` | The generation rules collab.py implements: templates, outputs, conditions, placeholders, markers and hashes, steps, self-check; also the manual procedure |
| `templates/zh-CN/`, `templates/en/` | The two template sets: `AGENTS.template.md` plus `agents-docs/` for the protocol docs |
| `scripts/collab.py` | The renderer used during installation (Python 3.8+, standard library only) |
| `references/evaluation.md` | Tasks and criteria for maintainers evaluating actual agent behavior in isolated projects |
| `scripts/update.py`, [upgrade guide](references/upgrade.md) | Query only stable `collab/vX.Y.Z` tags and update installed copies and project rules, preview by default |
| `scripts/verify.py` | For maintainers only: checks templates, references, and the renderer |

Each reference has a Chinese counterpart named `*.zh-CN.md` with identical content.

## The renderer

Older installations can lack the config digest even at the same version. Report this during audit and regenerate only with approval. Whenever regenerating a translated protocol, translate the prose, preserve JSON and markers, run `stamp`, then verify with `check`.

Run `python3 <this skill>/scripts/collab.py <command> ...`. All commands accept `--project`.

| Command | What it does |
| --- | --- |
| `probe --project <root>` | Report manifest evidence, suggestions and warnings per module without reading settings or running scripts |
| `draft [--project <root>] --preset solo\|dev-test\|team --lang <lang> [--set key=value ...]` | Prints a draft config (JSON) for confirming key choices |
| `generate --project <project root> [--config <file>] [--existing merge\|overwrite] [--dry-run] [--migrate-vendor none\|shared] [--documents protocol\|full] [--document-backups keep\|discard] [--replace-vendor] [--force] [--prune]` | Renders AGENTS.md, the protocol docs, shims, and the vendored copy. Without `--config` it reads `.collab/settings.json` |
| `check --project <project root>` | Audits the installed protocol; changes nothing |
| `stamp --project <project root> [files]` | Refreshes translated content hashes while preserving the original config digest |

Exit codes: `0` done; `1` invalid config or usage (the message lists every problem), or audit issues; `2` conflicts, nothing written; `3` the project was generated by a newer collab; `4` a template bug.

With consent use `--replace-vendor` for a recognized vendored copy alone. Use `--force` for all conflicts and `--prune` for obsolete files only with consent. For missing vendor inventories or changed files, show differences and explain that forcing replaces the entire copy. Preserve user content and report invalid markers or oversized merged files. Without Python, follow `references/generate.md` by hand.

## Decide what to do

For release queries or “upgrade collab”, first identify the installation and scope per the [upgrade guide](references/upgrade.md). Use only `scripts/update.py --latest` for version queries. Preview before applying authorized changes to the installation and target project. Only this flow may update the named skill installation. All other operations stay offline. Run `check` even at the same version and regenerate missing or mismatched digests with consent.

Read `AGENTS.md` at the target project root:

| Current state | Action |
| --- | --- |
| No AGENTS.md | **Install** |
| AGENTS.md without collab markers | **Install**, asking first how to handle the existing content |
| `collab:generated` version newer than this skill | Stop and tell the user to update the skill; never downgrade a project |
| `collab:generated` version older than this skill | **Upgrade**; migrate before applying requested changes |
| The user wants to change roles, scope, testing, language, etc. | **Reconfigure** |
| The user asks for a check | **Audit** |

## Install

1. **Confirm the target**: the project root defaults to the current working directory; confirm with the user if it is not a repository root.
2. **Probe**: scan the repository per "How to interview" in `references/options.md` to derive defaults. Also note:
   - the content of any existing AGENTS.md;
   - other AI tools' rule files (e.g. `.cursor/rules/`, `CLAUDE.md`), read only, never modified;
   - whether `.claude/` or `.gemini/` exists (suggest the matching shim);
   - whether existing docs follow this protocol's structure.
3. **Existing AGENTS.md** (if any): ask whether to merge it into "Project notes" (default) or overwrite it.
4. **Interview**. Confirm preset and document language. Use `draft` outside the project and fill in detected values. Confirm key choices and gaps together following the interview guide. Show full JSON on request.
5. **Generate**: `generate --config <file>` (plus `--existing merge|overwrite` when step 3 applies). On exit code 2, show the conflicts and diffs; rerun with `--force` only with the user's consent.
6. **Merge conflicts**: when the old AGENTS.md was merged, list where its content (now under "Project notes") conflicts with the protocol, let the user decide each one, and edit "Project notes" only as decided.
7. **Other languages**: translate the generated files (keep structure, identifiers, file names, and marker comments), then run `stamp`.
8. **Deliver**: tell the user which files were generated and the key config; that rules change by describing the changes and asking the AI to regenerate with collab; and where teammates get collab (the `vendor` copy or the URL in the generated marker). Delete the temporary config file. Ask before committing; never push.

## Reconfigure

1. Apply the requested changes to `.collab/settings.json`, preserving unrelated manual choices.
2. Run `generate --dry-run` and tell the user what will change; the script validates the config and lists every problem.
3. Run `generate`. Conflicts: show them, and use `--force` only with consent.
4. Files the new config no longer produces are listed as `obsolete` (e.g. the milestones doc after turning milestones off, or the old-language files after a language switch). Delete them with `--prune` only with the user's consent. A previous vendored copy is never deleted automatically; mention it if `vendor` was cleared.
   Preview cleanup with `generate --prune --dry-run`. Keep nested projects separate for cleanup, audits and stamping. If generation fails, report the rollback status and any unresolved paths before retrying.
5. Explain how the change affects **existing project documents** (e.g. turning milestones off does not move an existing `milestones/`). For ordinary settings changes only explain the impact. For version upgrades follow the next section.
6. Deliver.

## Upgrade

Upgrade directly to 3.3.0 from either build of 3.2.0 or earlier versions. If you updated only the protocol, choose full migration to include previously skipped documents. Preserve 3.2 annotations, existing review fields and prior backups. Skip the backup choice when no documents qualify.

Ask in this order. Wait for each decision and reuse choices already given.

Show the upgrade diff and affected document count. Offer clickable choices, or numbered choices if unavailable.
1. Upgrade the protocol only and leave project history untouched.
2. Full migration.
3. Cancel.
Only if the user selects full migration and documents need adapting, ask separately about document backups.
1. Keep backups (recommended default).
2. Remove only document backups created by this run after verification succeeds.
Preserve earlier and unrelated backups. Preview the selected options again and apply the same source, scope and policy after confirmation.
If the candidate scripts lack these options, explain the limitation and stop. Do not manually delete backups.

`update.py` and `collab.py generate` share these options. Use `--documents protocol` without a backup option for protocol only. Use `--documents full` with `--document-backups keep` or `--document-backups discard` for full migration. The CLI is noninteractive and defaults to full migration with backups retained. Cancel by skipping the write. Use identical options for preview and application, toggling only `--apply` or `--dry-run`. Check both scripts with `--help`. If the installed updater lacks these options, run from a verified candidate directory supporting them.

- When upgrading from before 3.3.0, also preview project document diffs, backup paths and review items. Follow the upgrade guide to distinguish current instructions from historical records. Inspect changed files and report unverified evidence. Only during upgrade, adapt existing documents as specified in the generation guide and write backups under .collab/backups/docs-3.3/.

- If `check` reports an interrupted migration or pending cleanup, follow [recovery after interruption](references/upgrade.md#recovery-after-interruption). Preserve both sources and project notes until verified.

- **From an older collab**. Run `generate --dry-run` and explain changes and filled defaults per “Upgrading to 3.1” in `references/options.md`. Keep existing choices. Resolve conflicts before running `generate`.

- For a nonstandard legacy copy ask the user to choose `--migrate-vendor none` (no new copy) or `--migrate-vendor shared` (standard shared location). Use the same choice for preview and application. Leave the old directory intact and report tool lookup order risks. Distinguish inherited settings, detected evidence and unconfirmed suggestions.

## Audit

Run `check` and report what it finds. Preview and audit advisories locate legacy references and possible scope differences by file and line. Keep appropriate separate checks and preserve user notes. Also read "Project notes" and other AI tools' rule files for conventions that conflict with the protocol; the script cannot judge prose. Report only; fix through Reconfigure or Upgrade once the user agrees.

## Installer constraints

- Outside the skill update flow, write only `.collab/settings.json`, `AGENTS.md`, the protocol docs directory, the configured shims (created only when missing, never modified), and the `vendor` directory. Do not create project documents such as requirements or `README.md`, and no empty directories.
- Never modify "Project notes" except as the user decides in Install step 6; never modify other AI tools' rule files.
- Keep temporary config files outside the project, and delete them when done.
- Talk to the user in the configured conversation language; before a config exists, use the language the user is writing in.
- Commit only with the user's consent; never push.
