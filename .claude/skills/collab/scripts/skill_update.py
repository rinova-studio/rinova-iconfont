"""Shared release and installation helpers. Edit scripts/skill_update.py at repo root."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

NAME = r'[a-z0-9]+(?:-[a-z0-9]+)*'
NUMBER = r'(?:0|[1-9][0-9]*)'
VERSION = rf'{NUMBER}\.{NUMBER}\.{NUMBER}'


class UpdateError(Exception):
    def __init__(self, msg, code=1):
        super().__init__(msg)
        self.code = code


def vt(v):
    return tuple(int(x) for x in v.split('.'))


def identity(root):
    entry = root / 'SKILL.md'
    if not entry.is_file() or entry.is_symlink():
        return None
    parts = (entry.read_text(encoding='utf-8') + '\n').split('\n---\n', 1)
    if len(parts) != 2 or not parts[0].startswith('---\n'):
        return None
    names = re.findall(r'^name:[ \t]*(.*)$', parts[0], re.M)
    if len(names) == 1:
        name = names[0].strip().strip('"\'')
        if re.fullmatch(NAME, name):
            return name
    return None


def version(root, name):
    """Use a VERSION file or the skill's existing Python version constant."""
    path = root / 'VERSION'
    if path.is_file():
        value = path.read_text(encoding='utf-8').strip()
        return value if re.fullmatch(VERSION, value) else None
    script = root / 'scripts' / (name + '.py')
    if script.is_file():
        match = re.search(r"""^VERSION = ['"](""" + VERSION + r""")['"]$""", script.read_text(encoding='utf-8'), re.M)
        return match[1] if match else None
    return None


def tag_version(name, tag):
    prefix = name + '/v'
    if not tag.startswith(prefix) or not re.fullmatch(VERSION, tag[len(prefix):]):
        raise UpdateError(f'expected a stable {name}/vX.Y.Z tag')
    return tag[len(prefix):]


def release(name, refs, tag=None):
    if tag:
        tag_version(name, tag)
    tags = {}
    for line in refs.splitlines():
        match = re.fullmatch(r'([0-9a-f]{40,64})\s+refs/tags/(' + re.escape(name) + '/v' + VERSION + ')', line)
        if match:
            tags[match[2]] = match[1]
    if not tags or (tag and tag not in tags):
        raise UpdateError(f'no matching {name}/vX.Y.Z tag, use a trusted --source for unpublished builds')
    selected = tag or max(tags, key=lambda t: vt(tag_version(name, t)))
    return selected, tags[selected]


def git(*args):
    return subprocess.run(['git', *args], check=True, stdout=subprocess.PIPE, text=True,
                          env=dict(os.environ, GIT_TERMINAL_PROMPT='0'), timeout=90).stdout.strip()


def remote(name, url, tag=None):
    return release(name, git('ls-remote', '--tags', '--refs', url, f'refs/tags/{name}/v*'), tag)


def download(name, url, tmp, tag=None):
    selected, oid = remote(name, url, tag)
    print(f'official release: {selected} {oid}', flush=True)
    ref = 'refs/tags/' + selected
    git('init', '-q', tmp)
    git('-C', tmp, 'fetch', '-q', '--depth=1', '--no-tags', url, ref + ':' + ref)
    if git('-C', tmp, 'rev-parse', ref) != oid:
        raise UpdateError('release tag changed during download, preview again')
    git('-C', tmp, 'checkout', '-q', ref, '--', 'skills/' + name)
    source = Path(tmp).resolve() / 'skills' / name
    if (source.resolve() != source or identity(source) != name
            or version(source, name) != tag_version(name, selected)):
        raise UpdateError('release path, skill name or version does not match tag')
    return source


def alternate_eol_hash(data):
    # Only accept a reversible whole-file conversion of UTF-8 text.
    if b'\0' in data or b'\n' not in data:
        return None
    try:
        data.decode('utf-8')
    except UnicodeDecodeError:
        return None
    lf = data.replace(b'\r\n', b'\n')
    if b'\r' in lf:
        return None
    crlf = lf.replace(b'\n', b'\r\n')
    if data not in (lf, crlf):
        return None
    return hashlib.sha256(crlf if data == lf else lf).hexdigest()


def inventory(root, manifest, expected=None):
    files = {}
    for path in root.rglob('*'):
        rel = path.relative_to(root).as_posix()
        if path.is_symlink():
            raise UpdateError(f'cannot replace a tree containing a symbolic link: {rel}')
        if path.is_file() and rel != manifest and '__pycache__' not in path.parts and path.name != '.DS_Store':
            data = path.read_bytes()
            raw = hashlib.sha256(data).hexdigest()
            wanted = expected.get(rel) if expected else None
            if wanted and wanted != raw and path.suffix in ('.md', '.py') and alternate_eol_hash(data) == wanted:
                raw = wanted
            files[rel] = raw
    return files


def differences(left, right):
    return sorted(k for k in left.keys() | right.keys() if left.get(k) != right.get(k))


def local_changes(dest, manifest):
    path = dest / manifest
    if path.is_symlink():
        raise UpdateError(f'cannot replace a tree containing a symbolic link: {manifest}')
    if not path.is_file():
        inventory(dest, manifest)  # Reject symlinks even for unmanaged copies.
        return ['missing file inventory (older or unmanaged copy)']
    try:
        saved = json.loads(path.read_text(encoding='utf-8'))
    except ValueError:
        saved = None
    if not isinstance(saved, dict) or not saved or any(
            not isinstance(v, str) or not re.fullmatch('[0-9a-f]{64}', v) for v in saved.values()):
        inventory(dest, manifest)
        return ['invalid inventory']
    return differences(inventory(dest, manifest, saved), saved)


def installation(path, project=None, vendor=None):
    target = path.resolve()
    if path.is_symlink():
        return 'symlink'
    if (target / '.git').exists() or (target.exists() and target.parent.name == 'skills'
                                     and (target.parent.parent / '.git').exists()):
        return 'checkout'
    if vendor == target:
        return 'vendor'
    return 'project copy' if project in target.parents else 'shared copy'


def install(name, source, dest, manifest, keep_backup=False, verify=None):
    if identity(source) != name or (dest.exists() and identity(dest) != name):
        raise UpdateError(f'refusing to replace a different skill or unrecognized directory: {dest}', 2)
    if installation(dest) in ('symlink', 'checkout'):
        raise UpdateError('cannot replace a symlink or source checkout', 2)
    if source == dest or source in dest.parents or dest in source.parents:
        raise UpdateError('source and target overlap')
    inventory(source, manifest)
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=str(dest.parent)) as tmp:
        stage = Path(tmp) / 'new'
        shutil.copytree(source, stage, ignore=shutil.ignore_patterns('__pycache__', 'verify.py', '.DS_Store', manifest))
        contents = json.dumps(inventory(stage, manifest), indent=2, sort_keys=True)
        (stage / manifest).write_text(contents + '\n', encoding='utf-8')
        backup = Path(tmp + '.old')
        if keep_backup:
            backup = backup.with_name(f'.{name}-backup-' + backup.name)
        if dest.exists():
            dest.rename(backup)
        try:
            stage.rename(dest)
            if verify:
                try:
                    verify()
                except Exception:
                    dest.rename(stage)
                    raise
        except Exception:
            if backup.exists():
                backup.rename(dest)
            raise
        if backup.exists():
            if keep_backup:
                print(f'backup: {backup}')
            else:
                shutil.rmtree(backup)


def relink(name, source, link, original, manifest):
    """Retarget one direct symlink, without writing to its shared checkout."""
    parent = link.parent.resolve()
    if original == parent or original in parent.parents:
        raise UpdateError('installation cannot contain its own link')
    with tempfile.TemporaryDirectory(dir=str(parent)) as tmp:
        pending = Path(tmp) / 'link'
        release_dir = Path(tempfile.mkdtemp(prefix=f'.{name}-release-', dir=str(parent)))
        dest = release_dir / name
        try:
            install(name, source, dest, manifest)
            pending.symlink_to(dest, target_is_directory=True)
            if not link.is_symlink() or link.resolve() != original:
                raise UpdateError('link changed during update', 2)
            pending.replace(link)
        except (OSError, UpdateError):
            shutil.rmtree(release_dir)
            raise
    print(f'previous link target preserved: {original}')
    return dest
