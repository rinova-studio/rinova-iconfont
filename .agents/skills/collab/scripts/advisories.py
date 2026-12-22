"""Read-only hints for user-owned notes. Findings never authorize edits."""
import posixpath
import re

REFERENCE = re.compile(r'AGENTS\.md.{0,48}(?:协作配置|collaboration config|config(?:uration)? block|配置块)'
                       r'|(?:协作配置|collaboration config|config(?:uration)? block|配置块).{0,48}AGENTS\.md'
                       r'|(?:见|参阅|参考|see|refer to)\s*[「“"`]?\s*(?:协作配置|collaboration config)'
                       r'|collab:config\b', re.I)
PAST = re.compile(r'已(?:删除|移除|迁移|废弃)|不再|不要再|removed|no longer|deprecated|migrated from', re.I)
SELF = re.compile(r'自检|增量|改动文件|self[- ]check|incremental|changed files', re.I)
COMMAND = re.compile(r'\b(?P<pm>pnpm|npm|yarn|bun)\s+(?:run\s+)?(?P<name>[\w][\w.:-]*)')
SCOPED = re.compile(r'[:.-](?:changed|affected|incremental|staged|diff|local|self[-:]?check)$', re.I)


def note_sources(project, ag, directory):
    if not ag:
        return
    # Mask managed blocks without shifting line numbers.
    text = ag.text
    if ag.gen and ag.cfg:
        for block in (ag.cfg, ag.gen):
            text = text[:block.start()] + '\n' * block.group().count('\n') + text[block.end():]
    yield 'AGENTS.md', text
    targets = set(re.findall(r'\]\(([^)#:\s]+\.md)(?:#[^)]*)?\)', text))
    if isinstance(directory, str) and directory:
        for name in ('项目补充.md', 'project-notes.md', 'Project notes.md'):
            targets.add(posixpath.join(directory, name))
    for rel in sorted({posixpath.normpath(t) for t in targets}):
        if posixpath.isabs(rel):
            continue
        path = project / rel
        if path == project / 'AGENTS.md' or project not in path.parents or '..' in path.parts:
            continue
        try:
            if path.resolve() != path or not path.is_file() or path.stat().st_size > 256 * 1024:
                continue
            body = path.read_text(encoding='utf-8')
        except (OSError, UnicodeError, RuntimeError):
            continue
        if not re.match(r'<!-- .*?collab \d+\.\d+\.\d+ ', body):
            yield rel, body


def hints(project, ag, cfg):
    checks = []
    for key in ('check.type', 'check.lint', 'check.build'):
        value = cfg.get(key)
        command = COMMAND.fullmatch(value) if isinstance(value, str) else None
        if command:
            checks.append((key, command))
    zh = cfg.get('lang.doc') in ('zh-CN', 'zh', '简体中文', '中文')
    for rel, text in note_sources(project, ag, cfg.get('agents_dir', 'docs/agents/')):
        fence = None
        for number, line in enumerate(text.splitlines(), 1):
            mark = re.match(r'^\s*(`{3,}|~{3,})', line)
            if mark:
                if not fence:
                    fence = mark.group(1)[0]
                elif mark.group(1)[0] == fence:
                    fence = None
                continue
            if fence or PAST.search(line) or line.lstrip().startswith('<!--'):
                continue
            location = f'{rel}:{number}'
            if REFERENCE.search(line):
                advice = ('旧配置块引用。日常命令请改指测试和工作流程细则，配置维护见 .collab/settings.json。'
                          if zh else 'Legacy config reference. Link daily commands to Testing and Workflow. '
                          'Maintain settings in .collab/settings.json.')
                yield f'{location} [legacy-reference] {advice}'
            if not SELF.search(line):
                continue
            for found in COMMAND.finditer(line):
                for key, configured in checks:
                    name = found['name']
                    if (found['pm'] == configured['pm'] and name != configured['name']
                            and SCOPED.sub('', name) == configured['name']):
                        detail = (f'自检 {found.group()} 与项目检查 {key}={configured.group()} 范围可能不同。'
                                  '可保留分层，请注明各自适用范围。' if zh else
                                  f'Self-check {found.group()} may differ in scope from project check '
                                  f'{key}={configured.group()}. Document when each applies. Both may be valid.')
                        yield f'{location} [check-scope] {detail}'
