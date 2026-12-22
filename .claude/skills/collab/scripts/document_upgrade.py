"""Plan conservative, one-time adaptations of existing Collab project Markdown."""
import os
import re

from advisories import PAST, REFERENCE

GUIDES = set('readme requirements design-spec api-contract architecture test-cases tasks decisions '
             '需求文档 设计规范 接口契约 架构设计 测试用例 开发任务 决策记录'.split())
MARK = '<!-- collab:docs-3.3 -->'
MIGRATED = ('<!-- collab:docs-3.2 -->', MARK)
CONFIG = re.compile(r'(?:`AGENTS\.md`|AGENTS\.md)(?:\s*中的?)?\s*'
                    r'(?:「协作配置」|“协作配置”|协作配置|配置块|["“]?collaboration config(?:uration)?["”]?)', re.I)
MODE = re.compile(r'^- (?:验收方式：\s*|Acceptance mode:\s*)(.*)', re.I)
VISUAL = re.compile(r'必须(?:产出|提供)视觉稿|must (?:produce|provide) (?:a )?visual mockup', re.I)
REVIEW = re.compile(r'独立验收|独立复核|independent (?:acceptance|review)', re.I)


def candidates(project, cfg, boundary):
    roots = [project / cfg['doc.root']]
    if cfg['doc.scope'] in ('module', 'both'):
        roots += [project / item.split('|')[0].strip() / cfg['doc.module_dir']
                  for item in cfg['doc.module_map']]
    yield project / 'README.md', ()
    seen = set()
    for root in roots:
        if ((project not in root.parents and root != project) or '..' in root.parts
                or root.resolve() != root or boundary(project, root)):
            continue
        for folder, dirs, files in os.walk(root):
            here = root / os.path.relpath(folder, root)
            dirs[:] = sorted(d for d in dirs if not d.startswith('.') and d not in
                             ('node_modules', 'vendor', 'dist', 'build', 'examples', 'fixtures', 'templates')
                             and not (here / d).is_symlink() and here / d != project / cfg['agents_dir']
                             and not boundary(project, here / d))
            for name in sorted(files):
                path = here / name
                if (name.endswith('.md') and path not in seen and path != project / 'README.md'
                        and project / cfg['agents_dir'] not in path.parents):
                    seen.add(path)
                    yield path, here.relative_to(root).parts


def prose(lines):
    """Ignore examples, block quotes, comments, front matter and raw HTML blocks."""
    end = None
    for i, line in enumerate(lines):
        s = line.strip()
        if end:
            if end.search(s):
                end = None
            continue
        fence = re.match(r'^(`{3,}|~{3,})', s)
        if fence:
            token = fence[1]
            end = re.compile('^' + token[0] + '{%d,}$' % len(token))
        elif not i and s == '---':
            end = re.compile(r'^(---|\.\.\.)$')
        elif '<!--' in s:
            if '-->' not in s:
                end = re.compile('-->')
        elif re.match(r'<(pre|code|script|style|details)\b', s, re.I):
            if '</' not in s:
                end = re.compile(r'</(?:pre|code|script|style|details)>', re.I)
        elif not line.startswith(('    ', '\t')) and not s.startswith(('>', '<', '|')):
            yield i, line.rstrip('\r\n')


def active_milestone(path, parts):
    if 'milestones' not in parts:
        return False
    index = parts.index('milestones') + 1
    if index >= len(parts):
        return False
    readme = path.parents[len(parts) - index - 1] / 'README.md'
    if readme.is_symlink() or not readme.is_file() or readme.stat().st_size > 256 * 1024:
        return False
    header = readme.read_bytes().decode('utf-8', errors='replace').splitlines()[:10]
    return any(re.fullmatch(r'- (?:状态：\s*进行中|Status: in progress)', line, re.I)
               for _, line in prose(header))


def adapt(text, stem, parts, review, active):
    lines = text.splitlines(keepends=True)
    nl = '\r\n' if '\r\n' in text else '\n'
    report = stem in ('测试报告', 'test-report') or parts[-2:] == ('test', 'reports')
    history = (report or 'logs' in parts or ('milestones' in parts and not active)
               or stem in ('决策记录', 'decisions'))
    known = history or stem in GUIDES
    notes = []
    visible = dict(prose(lines))
    if report and any(re.match(r'^- (复核者及独立证据|Reviewer and independent evidence)', line)
                      for line in visible.values()):
        for i, line in visible.items():
            if MODE.match(line):
                review(i, 'existing review fields retained')
        return text
    for i, line in visible.items():
        zh = bool(re.search('[一-鿿]', line))
        mode = MODE.match(line)
        if report and mode:
            if not re.match(r'^(同会话(?!自检)|same session(?! self-check))(?=$|[（( ，,。])', mode[1], re.I):
                review(i, 'verify acceptance mode and reviewer')
                continue
            # Preserve the original qualification, including any parenthesized detail.
            label = '同会话自检' if zh else 'same session self-check'
            field = ('- 复核者及独立证据：旧记录未单列，待核实，不据此认定独立复核。'
                     if zh else '- Reviewer and independent evidence: not separately recorded. Verify before claiming independent review.')
            lines[i] = line[:mode.start(1)] + re.sub(r'^(同会话|same session)', label, mode[1], flags=re.I) + nl + field + (
                nl if lines[i].endswith('\n') else '')
            review(i, 'historical evidence unverified')
            continue
        if PAST.search(line) or '.collab/settings.json' in line:
            continue
        plain = re.sub(r'`+[^`]*`+', '', line.replace('`AGENTS.md`', 'AGENTS.md'))
        ref = (CONFIG.search(plain) or REFERENCE.search(plain) or '协作配置' in plain
               or re.search(r'AGENTS\.md`? 中的 `(?:comments|check\.\w+|test\.\w+):', line))
        visual = VISUAL.search(plain)
        if not history and REVIEW.search(plain) and re.search(r'同会话|同一 AI|same session|same AI', plain, re.I):
            review(i, 'check independence requirement')
        if history and REVIEW.search(plain):
            review(i, 'verify independent reviewer and evidence')
            notes.append((i, '同一 AI 切换角色仍属自检，独立复核者及证据待核实。' if zh else
                          'Role switching is self-check only. Verify the independent reviewer and evidence.'))
        if not known:
            if ref or visual:
                review(i, 'ambiguous reference or example')
            continue
        if history:
            if ref and 'logs' not in parts and 'milestones' in parts and stem not in GUIDES:
                review(i, 'verify historical settings reference')
            if ref:
                notes.append((i, '原配置记录保留。现行配置在 `.collab/settings.json`，修改后用 Collab 重新生成 `AGENTS.md`。'
                              if zh else 'Original settings record retained. Edit `.collab/settings.json` and regenerate `AGENTS.md` with Collab.'))
            if visual:
                notes.append((i, visual_rule(zh)))
            continue
        if ref:
            action = re.match(r'^\s{0,3}(?:[-*]\s+|\d+\.\s+)?(?:请)?'
                              r'(?:更新|修改|编辑|查看|见|参阅|edit |update |see )\s*', line, re.I)
            if action and CONFIG.match(line, action.end()):
                lines[i] = CONFIG.sub('`.collab/settings.json`', lines[i], count=1)
            else:
                review(i, 'check legacy settings reference')
        if stem == 'test-cases' and 'test-report.md' in line and 'round, acceptance mode, baseline' in plain:
            lines[i] = lines[i].replace('round, acceptance mode, baseline',
                                        'round, acceptance mode, reviewer and independent evidence, baseline')
        if stem == '测试用例' and '测试报告.md' in line and '轮次、验收方式、基线' in plain:
            lines[i] = lines[i].replace('轮次、验收方式、基线', '轮次、验收方式（独立上下文或同会话自检）、复核者及独立证据、基线')
        if visual:
            review(i, 'confirm project-specific design requirement')
    if notes:
        # References use original line numbers in the byte-for-byte backup.
        lines.append(nl + nl + MARK + nl + '### Collab 3.3' + nl + nl)
        for i, note in notes:
            lines.append(f'- L{i+1} · {note}{nl}')
    return ''.join(lines)


def visual_rule(zh):
    return ('现行协议仅在新界面、明显视觉变化或用户要求时要求视觉稿。' if zh else
            'Current rules require mockups for new UI, significant visual changes or explicit requests.')


def plan(project, cfg, boundary):
    for path, parts in candidates(project, cfg, boundary):
        rel = path.relative_to(project).as_posix()
        if (path.is_symlink() or not path.is_file()
                or path.name.upper() in ('AGENTS.MD', 'CLAUDE.MD', 'SKILL.MD', 'AGENT.MD', 'GEMINI.MD')):
            continue
        if path.stat().st_size > 256 * 1024:
            print(f'review {rel}: exceeds 256 KiB')
            continue
        try:
            before = path.read_bytes().decode('utf-8')
        except UnicodeDecodeError:
            print(f'review {rel}: not UTF-8')
            continue
        if any(marker in before for marker in MIGRATED) or '\0' in before or re.match(r'<!-- .*?collab \d+\.', before):
            continue

        def review(i, reason):
            print(f'review {rel}:{i+1}: {reason}')

        after = adapt(before, path.stem.lower(), parts, review, active_milestone(path, parts))
        if after != before:
            yield rel, before, after
