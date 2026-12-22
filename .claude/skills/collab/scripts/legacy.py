"""One-time import of Collab 2.x and 3.0 settings."""
import json
import re

from skill_update import UpdateError as CollabError


# ---------------------------------------------------------------- config (YAML subset)

def _strip_comment(line):
    quote, i = None, 0
    while i < len(line):
        ch = line[i]
        if quote:
            if ch == '\\' and quote == '"':
                i += 1
            elif ch == quote:
                quote = None
        elif ch in '\'"' and (i == 0 or line[i - 1] in ' \t[,:-'):
            quote = ch
        elif ch == '#' and (i == 0 or line[i - 1] in ' \t'):
            return line[:i]
        i += 1
    return line


def _scalar(s, where):
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] == '"':
        try:
            return json.loads(s)
        except ValueError:
            raise CollabError(f'{where}: bad double-quoted string {s}')
    if len(s) >= 2 and s[0] == s[-1] == "'":
        return s[1:-1].replace("''", "'")
    return None if s in ('', '~', 'null') else s


def _split_flow(inner, where):
    items, cur, quote = [], '', None
    for ch in inner:
        if quote:
            quote = None if ch == quote else quote
        elif ch in '\'"':
            quote = ch
        elif ch == ',':
            items.append(cur)
            cur = ''
            continue
        cur += ch
    items.append(cur)
    out = [_scalar(i, where) for i in items]
    return [i for i in out if i is not None]


def parse_yaml(text):
    """Parse the flat config: `key: value`, `key: [a, b]`, `key:` + `  - item` lines, `#` comments."""
    cfg, list_key = {}, None
    for n, raw in enumerate(text.split('\n'), 1):
        line = _strip_comment(raw).rstrip()
        if not line.strip():
            continue
        where = f'config line {n}'
        stripped = line.lstrip()
        if stripped == '-' or stripped.startswith('- '):
            if list_key is None:
                raise CollabError(f'{where}: list item without a key')
            if not isinstance(cfg[list_key], list):
                cfg[list_key] = []
            item = _scalar(stripped[1:], where)
            if item is not None:
                cfg[list_key].append(item)
            continue
        if line[0] in ' \t':
            raise CollabError(f'{where}: unexpected indentation')
        key, sep, val = line.partition(':')
        key = key.strip()
        if not sep or not key:
            raise CollabError(f'{where}: expected "key: value"')
        if key in cfg:
            raise CollabError(f'{where}: duplicate key {key}')
        val = val.strip()
        if val.startswith('['):
            if not val.endswith(']'):
                raise CollabError(f'{where}: unclosed [')
            cfg[key], list_key = _split_flow(val[1:-1], where), None
        else:
            cfg[key] = _scalar(val, where)
            list_key = key if cfg[key] is None else None
    return cfg


def read_embedded(block):
    matches = re.findall(r'```ya?ml\n(.*?)```', block, re.S)
    if len(matches) != 1:
        raise CollabError('expected one legacy YAML block')
    return parse_yaml(matches[0])
