# Upgrading collab

[简体中文](upgrade.zh-CN.md)

## Choose the scope

- “Check collab” runs local `collab.py check --project <project>` and reports only. Contact the remote only for explicit release queries or skill upgrades. Daily work, local audits and regeneration stay offline.
- Project upgrades preserve external personal installations. Omit `--project` for the skill alone. To sync only project rules from an updated local skill, run `collab.py generate --project <project> --dry-run`, review, rerun without `--dry-run`, then run `check`. Compare content even at the same version.
- Identify the loaded skill, project and installation method. List competing project and global copies and ask when the active one is unclear. A global update affects the installer other projects use in future. Regenerate only the named project. Without a protocol, update the skill separately and follow Install.

## Query, preview and apply

Run from the active skill directory with an absolute project path. Requires Python 3.8+ and Git for remote discovery and downloads. For version queries run only the first command.

```bash
python3 scripts/update.py --latest
python3 scripts/update.py --project "$PROJECT" --project-only
python3 scripts/update.py --project "$PROJECT" --project-only --tag collab/v3.0.0 --apply
```

Replace the example tag with the previewed tag. The updater chooses the numerically highest stable `collab/vX.Y.Z` tag from the [official repository](https://github.com/rinova-studio/rinova-skills), including lightweight and annotated tags. It ignores repository-wide tags, other skills and prereleases. It checks out only `skills/collab/` in a temporary directory and verifies the tag object, skill name and script version. Preview runs the candidate's audit and a generation dry run when needed. Report missing stable tags, network errors or verification failures without falling back to development branches. Offline or before publication, use `--source /trusted/path/skills/collab` instead of a remote tag, with the same source for preview and apply. Python code from that directory will run.

Show source, versions, file differences, filled defaults and conflicts first. Stop here for queries. Apply an authorized upgrade, handling the following cases separately.

| Installation | Procedure |
| --- | --- |
| Global or project copy | Update personal installations only in a separate skill upgrade. For older copies without an updater, run `python3 scripts/update.py --source . --target /installed/path/collab --project "$PROJECT" --project-only` from a verified new release. For missing inventories or local edits, review file differences and add `--apply --replace-copy` only after approval for full replacement. Keep and report the backup path. |
| Symlink or source checkout | Leave the shared checkout intact. Use `--project-only` for project rules alone. To upgrade one direct symlink, preview with `--target /installed/path/collab --relink` and add `--apply` after approval. The updater creates an isolated copy beside the link and changes only that link, preserving the previous target. For a direct checkout, use an independent installation. |
| Vendored copy | Include `--project` to render from the external candidate and refresh the configured `vendor`. The vendored updater can initiate this. Local generation from that copy skips copying onto itself. For missing inventories or edits, review differences and use `--replace-vendor` only after approval. This replaces only a recognized vendored copy and keeps a backup. |

## Conflicts and verification

- Project conflicts block writes during preflight. Show differences and preserve project notes and settings. Only with consent use the trusted new `collab.py generate` with `--force` to overwrite conflicts or `--prune` to remove obsolete files. Neither flag belongs to the updater. Refuse downgrades.
- For translations requiring regeneration, save the current translation first. Add `--retranslate --apply` after approval. The updater returns 1 after generating English drafts because work remains. Translate prose, keep markers and JSON, then run the new `stamp` and `check`. Unchanged translations stay intact.
- Verify the skill and project separately. The updater runs `check` after generation. The two updates are separate transactions. On failure explain what changed and what remains. Report versions, changed files, filled defaults, backup location, conflicts and final audit. Read the updated entry point. Do not automatically commit, push or change other tools' settings.

For project upgrades use `--project-only` to preserve personal installations. The new generator migrates old settings once.

### Recovery after interruption

Run `check`, then `generate --dry-run` with the same verified generator. Keep the chosen `--migrate-vendor` option while the legacy block remains. For authorized cleanup, include `--prune` in preview and retry. Neither preview nor audit repairs files.

If the generator verifies the interrupted migration, repeat without `--dry-run`, then run `check`. Keep project notes, the entry, settings, and any `.collab/.migration.json` record intact on mismatch. Report affected paths and reconcile with the user. Never delete the entry or the settings directory to bypass a conflict. Older interrupted runs without a record require manual reconciliation if both sources exist.

### Nonstandard legacy copies

Preview with a verified 3.3.0 script using `python3 scripts/collab.py generate --project "$PROJECT" --dry-run`. Paths such as `.cursor/skills/` require an explicit choice. After the user decides, add `--migrate-vendor none` (no new copy) or `--migrate-vendor shared` (create or refresh only `.agents/skills/collab/`) to preview and application. Drop `--dry-run` to apply. With the new update.py use the same choice for preview and `--apply`. Migration leaves the old installation in place without refreshing it. Check whether tools still load it. Run `check` after migration and omit this option thereafter. Report project note advisories separately.

## Migration scope and document backups

Upgrade directly to 3.3.0 from either build of 3.2.0 or earlier versions. If you updated only the protocol, choose full migration to include previously skipped documents. Preserve 3.2 annotations, existing review fields and prior backups. Skip the backup choice when no documents qualify.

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

Document adaptation runs only on upgrade from before 3.3.0. After protocol-only upgrade, same-version generation will not migrate skipped documents. Full preview shows the count, diffs and which backups will be kept, reused or removed after verification. Skip the backup question when no documents qualify. Discard still writes backups, reads back documents and backups and checks the protocol and vendored copy. Roll back on verification failure. After success remove only document backups created by this run with unchanged identity and contents. Preserve pre-existing matching backups, other backups and leftovers from interrupted runs. Report cleanup failures by path and never delete in bulk. Projects needing translation and stamp must retain backups.

## Existing document acceptance

For upgrades from before 3.3.0, use the 3.1.0 protocol as the reference and inspect the diffs and backup plan in section 12 of the generation guide. Review each flagged item, especially independent evidence for past tests, project-specific requirements and ambiguous references. Record paths, original lines and reasons. Compare results with the preview and any retained backups and preview again to check for duplicate notes. The check command verifies protocol integrity only and cannot establish independence of historical tests. Backups may contain private content. Never commit them automatically. Before restoring individual confirmed files, check the corresponding backup digest and subsequent manual edits.

Older updaters can query with `--latest`. Neither 3.2.0 build accepts the new flags. From a verified 3.3.0 candidate directory preview with `python3 scripts/update.py --source . --project "$PROJECT" --project-only --documents full`, then add the chosen backup option and preview again.
