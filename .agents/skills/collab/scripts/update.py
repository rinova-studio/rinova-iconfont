#!/usr/bin/env python3
"""Preview a stable collab update. Write only with --apply."""
import argparse
from pathlib import Path
import subprocess
import sys
import tempfile

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import collab as c  # noqa: E402
import skill_update as shared  # noqa: E402

NAME = 'collab'


def render(source, project, *args):
    cmd = [sys.executable, '-B', str(source / 'scripts/collab.py'), *args, '--project', str(project)]
    return subprocess.run(cmd).returncode


def update(a, source):
    target = a.target.expanduser().resolve()
    project = a.project.resolve() if a.project else None
    if a.source:
        print(f'local source: {source}', flush=True)
    if (source / '.git').exists():
        raise c.CollabError('use the packaged skills/collab subdirectory as source')
    if not c.is_collab_skill(source) or not c.vendored_version(source):
        raise c.CollabError('expected a trusted collab skill directory containing scripts/collab.py')
    if not c.is_collab_skill(target) or not c.vendored_version(target):
        raise c.CollabError(f'not an installed collab skill: {target}')
    old, new = c.vendored_version(target), c.vendored_version(source)
    if c.vt(new) < c.vt(old):
        raise c.CollabError(f'refusing skill downgrade {old} -> {new}', 3)
    incoming = c.package_inventory(source)
    current = c.package_inventory(target)
    changes = shared.differences(incoming, current)
    vendor = None
    if project:
        agents = c.project_path(project, 'AGENTS.md')
        if not agents.is_file():
            raise c.CollabError('no AGENTS.md: omit --project to update only the skill, then install')
        ag = c.Agents(c.read(agents))
        if ag.kind != 'collab':
            raise c.CollabError('install collab in this project first')
        print(f'project: {project} ({ag.version} -> {new})')
        if a.migrate_vendor and not ag.legacy:
            raise c.CollabError('--migrate-vendor requires a legacy project')
        if ag.legacy:
            # The candidate preview reports advisories once the path choice is resolved.
            raw, _ = c.upgrade_config(ag, a.migrate_vendor, None if a.migrate_vendor else project)
        else:
            raw, _ = c.settings(project)
        if a.migrate_vendor:
            # Never replace the installation being retired, even when it runs this updater.
            a.project_only = True
        if raw.get('vendor') and not isinstance(raw['vendor'], str):
            raise c.CollabError('invalid vendor directory')
        if raw.get('vendor'):
            vendor = c.project_path(project, raw['vendor']) / 'collab'
    kind = shared.installation(a.target.expanduser(), project, vendor)
    print(f'{kind}: {target} ({old} -> {new})')
    print('skill differences:', ', '.join(changes) or 'none', flush=True)
    if source != target and (source in target.parents or target in source.parents):
        raise c.CollabError('source and target overlap')
    if project and project not in target.parents and not a.relink:
        # A project operation never replaces a separate personal installation.
        a.project_only = True
    replace = bool(changes) and not a.project_only and target != vendor
    conflicts = []
    if a.relink and kind != 'symlink':
        raise c.CollabError('--relink requires a direct symlink as --target')
    if replace and kind == 'symlink':
        if not a.relink:
            raise c.CollabError('use --relink for an isolated copy or --project-only to preserve the link', 2)
        print('will point only this link at an isolated copy, keeping the old source')
    elif replace:
        if kind == 'checkout':
            raise c.CollabError('keep the shared source intact, use --project-only or an isolated copy', 2)
        if project and (target == project or target in project.parents):
            raise c.CollabError('installation cannot contain the project')
        conflicts = c.vendor_changes(target)
        if conflicts:
            print('local changes or missing inventory:', ', '.join(conflicts), flush=True)
            if a.apply and not a.replace_copy:
                raise c.CollabError('review differences before approving --replace-copy', 2)
    generate = ['generate'] + (['--replace-vendor'] if a.replace_vendor else [])
    if a.documents:
        generate.extend(['--documents', a.documents])
    if a.document_backups:
        generate.extend(['--document-backups', a.document_backups])
    if a.migrate_vendor:
        generate.extend(['--migrate-vendor', a.migrate_vendor])
    pending = False
    if project:
        audit = 1 if ag.legacy else render(source, project, 'check')
        if audit not in (0, 1):
            return audit
        pending = audit != 0
        if pending:
            code = render(source, project, *generate, '--dry-run')
            if code:
                return code
            if raw.get('lang.doc') not in ('zh-CN', 'en') and not a.retranslate:
                print('translation required: preserve the translation and approve --retranslate before applying')
                if a.apply:
                    return 2
    if not a.apply:
        print('preview only, no files changed')
        return 0
    if replace:
        if c.package_inventory(target) != current or c.package_inventory(source) != incoming:
            raise c.CollabError('files changed since preflight, preview again', 2)
        if kind == 'symlink':
            target = shared.relink(NAME, source, a.target.expanduser(), target, c.MANIFEST)
        else:
            c.install_vendor(target, source, keep_backup=bool(conflicts))
        if c.inventory(target) != incoming or c.vendor_changes(target):
            raise c.CollabError(f'post-update inventory mismatch: {target}')
        print(f'updated skill: {target}', flush=True)
    if pending:
        code = render(source, project, *generate)
        if code:
            return code
        if raw.get('lang.doc') not in ('zh-CN', 'en'):
            print('pending translation: translate, stamp, then check')
            return 1
        return render(source, project, 'check')
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    origin = parser.add_mutually_exclusive_group()
    origin.add_argument('--latest', action='store_true', help='compare stable tag only, without downloading')
    origin.add_argument('--source', type=Path, help='trusted local skill directory (offline)')
    origin.add_argument('--tag', help='specific official stable tag, default highest collab/vX.Y.Z')
    parser.add_argument('--target', type=Path, default=Path(__file__).absolute().parent.parent,
                        help='installed skill directory, default this installation')
    parser.add_argument('--project', type=Path, help='also update the protocol in this project')
    parser.add_argument('--project-only', action='store_true', help='skip standalone skill replacement')
    parser.add_argument('--apply', action='store_true', help='write after successful preflight')
    parser.add_argument('--relink', action='store_true', help='point this symlink at an isolated updated copy')
    parser.add_argument('--replace-copy', action='store_true', help='approve replacing a modified or untracked copy')
    parser.add_argument('--migrate-vendor', choices=('none', 'shared'),
                        help='select a project copy policy when retiring a legacy path')
    parser.add_argument('--replace-vendor', action='store_true', help='approve only a recognized vendor replacement')
    parser.add_argument('--retranslate', action='store_true', help='approve regenerating translated files in English')
    c.document_options(parser)
    a = parser.parse_args(argv)
    if (a.documents or a.document_backups) and not a.project:
        parser.error('document migration options require --project')
    if a.migrate_vendor and not a.project:
        parser.error('--migrate-vendor requires --project')
    if a.project_only and not a.project:
        parser.error('--project-only requires --project')
    try:
        c.validate_documents(a)
        if a.latest:
            if a.apply or a.project:
                parser.error('--latest is a read-only skill version query')
            tag, oid = shared.remote(NAME, c.SOURCE + '.git')
            local = c.vendored_version(a.target.expanduser())
            if not local or not c.is_collab_skill(a.target.expanduser()):
                raise c.CollabError('cannot determine installed version')
            state = ('update available' if c.vt(local) < c.vt(shared.tag_version(NAME, tag)) else
                     'local newer' if c.vt(local) > c.vt(shared.tag_version(NAME, tag)) else 'same version')
            print(f'installed {local}, latest {tag} ({oid}): {state}')
            return 0
        with tempfile.TemporaryDirectory() as tmp:
            source = a.source.expanduser().resolve() if a.source else shared.download(NAME, c.SOURCE + '.git', tmp, a.tag)
            return update(a, source)
    except c.CollabError as e:
        print('error:', e, file=sys.stderr)
        return e.code
    except (OSError, ValueError, subprocess.SubprocessError) as e:
        print('error:', e, file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
