# Upgrading collab

[简体中文](upgrade.zh-CN.md)

## Choose the scope

- “Check collab” runs local `collab.py check --project <project>` and reports only. Contact the remote only for explicit release queries or skill upgrades. Daily work, local audits and regeneration stay offline.
- “Upgrade collab” updates the active skill and the named project's protocol. Omit `--project` for the skill alone. To sync only project rules from an updated local skill, run `collab.py generate --project <project> --dry-run`, review, rerun without `--dry-run`, then run `check`. Compare content even at the same version.
- Identify the loaded skill, project and installation method. List competing project and global copies and ask when the active one is unclear. A global update affects the installer other projects use in future. Regenerate only the named project. Without a protocol, update the skill separately and follow Install.

## Query, preview and apply

Run from the active skill directory with an absolute project path. Requires Python 3.8+ and Git for remote discovery and downloads. For version queries run only the first command.

```bash
python3 scripts/update.py --latest
python3 scripts/update.py --project "$PROJECT"
python3 scripts/update.py --project "$PROJECT" --tag collab/v3.0.0 --apply
```

Replace the example tag with the previewed tag. The updater chooses the numerically highest stable `collab/vX.Y.Z` tag from the [official repository](https://github.com/jove-rina/rinova-skills), including lightweight and annotated tags. It ignores repository-wide tags, other skills and prereleases. It checks out only `skills/collab/` in a temporary directory and verifies the tag object, skill name and script version. Preview runs the candidate's audit and a generation dry run when needed. Report missing stable tags, network errors or verification failures without falling back to development branches. Offline or before publication, use `--source /trusted/path/skills/collab` instead of a remote tag, with the same source for preview and apply. Python code from that directory will run.

Show source, versions, file differences, filled defaults and conflicts first. Stop here for queries. Apply an authorized upgrade, handling the following cases separately.

| Installation | Procedure |
| --- | --- |
| Global or project copy | Defaults to the running installation. For older copies without an updater, run `python3 scripts/update.py --source . --target /installed/path/collab --project "$PROJECT"` from a verified new release. For missing inventories or local edits, review file differences and add `--apply --replace-copy` only after approval for full replacement. Keep and report the backup path. |
| Symlink or source checkout | Leave the shared checkout intact. Use `--project-only` for project rules alone. To upgrade one direct symlink, preview with `--target /installed/path/collab --relink` and add `--apply` after approval. The updater creates an isolated copy beside the link and changes only that link, preserving the previous target. For a direct checkout, use an independent installation. |
| Vendored copy | Include `--project` to render from the external candidate and refresh the configured `vendor`. The vendored updater can initiate this. Local generation from that copy skips copying onto itself. For missing inventories or edits, review differences and use `--replace-vendor` only after approval. This replaces only a recognized vendored copy and keeps a backup. |

## Conflicts and verification

- Project conflicts block writes during preflight. Show differences and preserve project notes and settings. Only with consent use the trusted new `collab.py generate` with `--force` to overwrite conflicts or `--prune` to remove obsolete files. Neither flag belongs to the updater. Refuse downgrades.
- For translations requiring regeneration, save the current translation first. Add `--retranslate --apply` after approval. The updater returns 1 after generating English drafts because work remains. Translate prose, keep markers and YAML, then run the new `stamp` and `check`. Unchanged translations stay intact.
- Verify the skill and project separately. The updater runs `check` after generation. The two updates are separate transactions. On failure explain what changed and what remains. Report versions, changed files, filled defaults, backup location, conflicts and final audit. Read the updated entry point. Do not automatically commit, push or change other tools' settings.
