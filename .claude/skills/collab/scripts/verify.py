#!/usr/bin/env python3
"""Maintainer check for the collab templates and renderer. Not used during installation.

1. The zh-CN and en template sets have matching files, identical @if/@else/@end
   sequences, and the same placeholders.
2. Every condition, placeholder, option, and file name mapping is documented in the
   references, and the protocol version matches collab.py.
3. Fixture configs are rendered with collab.py into temporary projects and checked:
   self-check, a single language, no traces of unselected roles, config round trip.
4. Scenarios run the collab.py commands end to end: idempotent regeneration, hand-edit
   conflicts, pruning, shims, vendoring, an existing AGENTS.md, a Collab 2.x upgrade,
   and the downgrade guard.

Usage: python3 scripts/verify.py [--keep DIR]
"""
import argparse
import contextlib
import difflib
import io
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import collab  # noqa: E402
import skill_update as shared  # noqa: E402

ROOT = collab.ROOT
TPL = collab.TPL
REF = ROOT / 'references'
VERSION_RE = re.compile(r'\*\*(\d+\.\d+\.\d+)\*\*')

BASE = {
    'project.name': 'demo', 'project.summary': 'demo project', 'project.stack': 'TypeScript',
    'log.timezone': 'Asia/Shanghai',
}
FIXTURES = {
    'zh-default': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', 'roles': list(collab.ROLES), 'milestones': True,
        'test.kind': 'unit', 'test.unit_location': '与源码同目录 `*.test.ts`',
        'test.unit_cmd': 'pnpm vitest related --run', 'test.unit_full_cmd': 'pnpm test',
        'check.lint': 'pnpm eslint', 'check.type': 'pnpm tsc --noEmit', 'check.build': 'pnpm build'},
    'en-solo': {
        'lang.comm': 'English', 'lang.doc': 'en', **collab.PRESETS['solo'],
        'test.kind': 'unit', 'test.unit_location': 'tests/', 'test.unit_cmd': 'pytest'},
    'zh-missing': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', **collab.PRESETS['dev-test'],
        'test.kind': 'unit+e2e', 'test.unit_location': 'tests/', 'test.e2e_location': 'e2e/',
        'test.e2e_tool': 'Playwright'},
    'zh-devtest': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', 'roles': ['develop', 'test'], 'milestones': False,
        'relay': 'auto', 'test.kind': 'unit', 'test.unit_location': '`tests/*.test.ts`',
        'test.unit_cmd': 'pnpm vitest related --run', 'check.lint': 'pnpm eslint', 'log.granularity': 'step'},
    'zh-handoff': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', **collab.PRESETS['dev-test'],
        'relay': 'auto', 'test.kind': 'unit', 'test.dev_self_check': False,
        'test.unit_location': 'tests/', 'test.unit_cmd': 'python3 -m unittest tests.test_price'},
    'zh-test-en-files': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', 'lang.filename': 'en',
        'roles': ['test'], 'milestones': False, 'test.kind': 'none'},
    'zh-edge': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', 'lang.filename': 'en', 'roles': ['develop'],
        'doc.scope': 'both', 'doc.module_map': ['packages/ui | 组件库 | yes', 'packages/core | 逻辑 | no'],
        'milestones': True, 'test.kind': 'none', 'git.commit': 'manual'},
    'zh-nocmd': {
        'lang.comm': '简体中文', 'lang.doc': 'zh-CN', 'roles': ['product', 'design', 'develop'],
        'test.kind': 'unit+e2e', 'test.unit_location': '`tests/unit/*.test.js`',
        'test.e2e_location': '`tests/e2e/*.spec.js`', 'test.e2e_tool': 'Playwright'},
    'en-lean': {
        'lang.comm': 'English', 'lang.doc': 'en', 'roles': ['develop', 'test'], 'doc.scope': 'module',
        'doc.module_map': ['packages/* | package | yes'], 'milestones': False, 'test.kind': 'unit+e2e',
        'test.unit_location': '`__tests__/*.test.tsx` in the module', 'test.unit_cmd': 'pnpm vitest related --run',
        'test.unit_full_cmd': 'pnpm test', 'test.e2e_location': '`e2e/*.spec.ts`',
        'test.e2e_tool': 'Playwright against Storybook', 'test.e2e_cmd': 'pnpm e2e', 'test.exclude': 'stories/',
        'check.lint': 'pnpm eslint', 'check.type': 'pnpm tsc --noEmit', 'check.build': 'pnpm build',
        'log.granularity': 'step', 'comments': 'jsdoc', 'project.coding_rules': 'CONTRIBUTING.md',
        'shims': ['CLAUDE.md']},
    'en-docs-only': {
        'lang.comm': 'English', 'lang.doc': 'en', 'roles': ['product', 'test'], 'milestones': False,
        'test.kind': 'none'},
    'en-full': {
        'lang.comm': 'Simplified Chinese', 'lang.doc': 'en', 'roles': list(collab.ROLES), 'relay': 'auto',
        'doc.scope': 'both', 'doc.module_map': ['packages/* | package | yes'], 'test.kind': 'unit+e2e',
        'test.dev_self_check': False, 'test.unit_location': 'next to the source, `*.test.ts`',
        'test.unit_cmd': 'npm test --', 'test.unit_full_cmd': 'npm test', 'test.e2e_location': '`e2e/*.spec.ts`',
        'test.e2e_tool': 'Playwright', 'test.e2e_cmd': 'npm run e2e', 'test.exclude': 'playground/',
        'check.lint': 'npm run lint', 'check.type': 'npm run typecheck', 'comments': 'docs/comments.md',
        'project.coding_rules': '.cursor/rules/', 'git.convention': 'Conventional Commits (`<type>: <description>`)'},
}

errors = []


def fail(msg):
    errors.append(msg)
    print('  FAIL', msg)


def markers(text):
    return [m.group(1).strip() for m in collab.MARK.finditer(text)]


def placeholders(text):
    return {k for k in collab.PH.findall(text) if not k.startswith('link.')}


def run(*argv):
    out = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        code = collab.main([str(a) for a in argv])
    return code, out.getvalue()


def config_text(fx, locale='en'):
    cfg = {k: (list(v) if isinstance(v, list) else v) for k, v in collab.DEFAULTS.items()}
    cfg.update(BASE)
    cfg.update(fx)
    return '\n'.join(f'{k}: {collab.yaml_value(k, v)}'.rstrip() for k, v in cfg.items()) + '\n'


def check_parity():
    print('[1] template parity')
    zh_files = {z for z, _, _ in collab.OUTPUTS}
    en_files = {e for _, e, _ in collab.OUTPUTS}
    for loc, files in (('zh-CN', zh_files), ('en', en_files)):
        actual = {p.relative_to(TPL / loc).as_posix() for p in (TPL / loc).rglob('*.md')}
        for f in sorted(actual - files):
            fail(f'{loc}: unexpected template {f}')
        for f in sorted(files - actual):
            fail(f'{loc}: missing template {f}')
    for zh, en, _ in collab.OUTPUTS:
        a, b = TPL / 'zh-CN' / zh, TPL / 'en' / en
        if not (a.exists() and b.exists()):
            continue
        ta, tb = a.read_text(encoding='utf-8'), b.read_text(encoding='utf-8')
        ma, mb = markers(ta), markers(tb)
        if ma != mb:
            diff = '\n      '.join(difflib.unified_diff(ma, mb, 'zh-CN', 'en', lineterm='', n=1))
            fail(f'markers differ: {zh} vs {en}\n      {diff}')
        pa, pb = placeholders(ta), placeholders(tb)
        if pa != pb:
            fail(f'placeholders differ: {zh} vs {en}: zh-only {sorted(pa - pb)}, en-only {sorted(pb - pa)}')
    for loc in ('zh-CN', 'en'):
        t = (TPL / loc / 'AGENTS.template.md').read_text(encoding='utf-8')
        keys = {k[2:] for k in collab.PH.findall(t) if k.startswith('y:')}
        if keys != set(collab.DEFAULTS):
            fail(f'{loc} config block keys differ from DEFAULTS: missing {sorted(set(collab.DEFAULTS) - keys)}, '
                 f'unknown {sorted(keys - set(collab.DEFAULTS))}')
        block = collab.CFG_RE.search(t).group(2)
        if collab.MARK.search(block):
            fail(f'{loc}: the config block must not contain conditional blocks')
    print('  done')


def check_documented():
    print('[2] references')
    gen = {loc: (REF / n).read_text(encoding='utf-8') for loc, n in (('en', 'generate.md'), ('zh-CN', 'generate.zh-CN.md'))}
    opt = {loc: (REF / n).read_text(encoding='utf-8') for loc, n in (('en', 'options.md'), ('zh-CN', 'options.zh-CN.md'))}
    atoms, keys = set(), set()
    for p in TPL.rglob('*.md'):
        t = p.read_text(encoding='utf-8')
        for m in markers(t):
            if m.startswith('if '):
                atoms |= set(collab.ATOM.findall(m[3:]))
        keys |= {k for k in placeholders(t) if not k.startswith('y:')}
    for loc in gen:
        for a in sorted(atoms - {'true'}):
            if f'`{a}`' not in gen[loc]:
                fail(f'condition `{a}` is not documented in {loc} generate')
        for k in sorted(keys):
            if f'{{{{{k}}}}}' not in gen[loc] and f'`{k}`' not in opt[loc]:
                fail(f'placeholder {{{{{k}}}}} is not documented in {loc} generate/options')
        heading = '## All options' if loc == 'en' else '## 全部配置项'
        table = opt[loc].split(heading, 1)[1].split('\n## ', 1)[0]
        documented = set(re.findall(r'^\| `([a-z0-9_.]+)` \|', table, re.M))
        for k in sorted(set(collab.DEFAULTS) - documented):
            fail(f'option `{k}` is missing from the {loc} options table')
        for k in sorted(documented - set(collab.DEFAULTS)):
            fail(f'option `{k}` in the {loc} options table is unknown to collab.py')
        m = VERSION_RE.search(gen[loc])
        if not m or m.group(1) != collab.VERSION:
            fail(f'{loc} generate says protocol {m and m.group(1)}, collab.py says {collab.VERSION}')
    section = gen['zh-CN'].split('## 五、文件名映射', 1)[1].split('\n## ', 1)[0]
    rows = dict(re.findall(r'^\| (\S+\.md) \| (\S+\.md) \|$', section, re.M))
    if rows != collab.FILENAME_MAP:
        fail('the file name mapping in generate.zh-CN.md differs from FILENAME_MAP in collab.py')
    print('  done')


def check_fixture(name, fx, out):
    loc = 'zh-CN' if fx['lang.doc'] == 'zh-CN' else 'en'
    cfg_file = out.parent / f'{name}.yaml'
    cfg_file.write_text(config_text(fx), encoding='utf-8')
    code, log = run('generate', '--project', out, '--config', cfg_file)
    if code:
        fail(f'{name}: generate exited {code}\n{log}')
        return
    files = {p.relative_to(out).as_posix(): p.read_text(encoding='utf-8') for p in out.rglob('*.md')}
    roles = fx['roles']
    for rel, t in files.items():
        if loc == 'en' and re.search(r'[\u4e00-\u9fff]', t):
            fail(f'{name}: Chinese text in English output {rel}')
        for r in set(collab.ROLES) - set(roles):
            n = collab.NAMES[loc][r]
            for pat in (f'| {n} |', f'← {n}', f'logs/{r}/'):
                if pat in t:
                    fail(f'{name}: unselected role trace "{pat}" in {rel}')
        for pat in ('- 提交：', '- Commits:', '「提交」一栏', 'under "Commits"', 'separately with type'):
            if pat in t:
                fail(f'{name}: stale wording "{pat}" in {rel}')
    # Check intended behavior independently of the renderer's condition table.
    rules = '\n'.join(text.split('<!-- collab:config BEGIN')[0] for text in files.values())
    required = {
        'en-solo': ['0/2', '2/2', 'Auto-commit', 'git diff --cached', 'For a single role', 'read-only'],
        'zh-handoff': ['不执行任何测试', '直接以下一个角色继续', '下游尚未开始的验收不阻止',
                       '本角色必要验证受阻', '发现缺陷本身不阻止交接',
                       '首次发现记 0/2', '未验证不计次', '2/2', '沿用已确认的次数', '先从原始需求', '独立上下文', '未覆盖项与原因', '剩余风险'],
        'zh-devtest': ['日志末尾的最新状态', '仅修正笔误', '已有和新增单元测试', '两轮修复失败', '下一负责人', '被测工作区', '不自行 commit'],
        'zh-nocmd': ['未执行：命令未配置'],
        'zh-missing': ['| 单元测试 | 未配置命令 | 未执行 |', '| E2E | 未配置命令 | 未执行 |'],
        'en-docs-only': ['| Manual check |', 'Tested tree', 'boundary and failure cases', 'Residual risks'],
        'en-lean': ['transitive dependencies', 'affected existing and new unit tests'],
        'en-full': ['does not run any tests', 'Do not commit', 'Pending downstream acceptance',
                    'separate context', 'A defect alone does not block handoff',
                    'Keep the count when unverified', 'Gaps and reasons', 'latest status'],
    }
    forbidden = {
        'zh-handoff': ['自检结果', '可以执行受影响'],
        'en-solo': ['separate context', 'test report template'],
        'zh-devtest': ['lint、类型检查', '只执行自己'],
        'zh-edge': ['测试.md', 'testing.md', '按影响范围做增量'],
        'zh-nocmd': ['执行与改动相关的测试', '跑 lint'],
        'zh-missing': ['自检结果', '可以执行受影响'],
        'en-docs-only': ['Incremental only', 'Unit tests'],
        'en-full': ['may self-check', 'Auto-commit'],
    }
    for phrase in required.get(name, []):
        if phrase not in rules:
            fail(f'{name}: missing rule {phrase!r}')
    for phrase in forbidden.get(name, []):
        if phrase in rules:
            fail(f'{name}: unexpected rule {phrase!r}')
    mode = '验收方式：独立上下文 / 同会话' if loc == 'zh-CN' else 'Acceptance mode: separate context / same session'
    reports = [t for rel, t in files.items() if rel.endswith(('/测试报告模板.md', '/test-report.md'))]
    if 'test' in roles:
        if len(reports) != 1 or mode not in reports[0] or 'N/2' not in reports[0]:
            fail(f'{name}: missing acceptance mode or defect counter in report template')
    elif reports:
        fail(f'{name}: unexpected report template')
    ag = collab.Agents(files['AGENTS.md'])
    cfg, _ = collab.load(ag.yaml())
    cfg2, _ = collab.load(config_text(fx))
    if cfg != cfg2:
        diff = {k: (cfg[k], cfg2[k]) for k in cfg if cfg[k] != cfg2[k]}
        fail(f'{name}: config does not round-trip through AGENTS.md: {diff}')
    code, log = run('check', '--project', out)
    if code:
        fail(f'{name}: check after generate exited {code}\n{log}')
    size = len(files['AGENTS.md'].encode('utf-8'))
    print(f'  ok {name}: {len(files)} files, AGENTS.md {size} bytes')


def scenarios(base):
    print('[4] scenarios')
    base.mkdir(parents=True, exist_ok=True)
    fx = FIXTURES['zh-default']
    cfg_file = base / 'scenario.yaml'
    cfg_file.write_text(config_text(fx), encoding='utf-8')

    def fresh(name):
        p = base / name
        shutil.rmtree(p, ignore_errors=True)
        p.mkdir(parents=True)
        return p

    def expect(label, cond, log=''):
        if not cond:
            fail(f'{label}\n{log}')

    # Disposable inputs for live agent trials. The evaluator keeps the rubric outside the project.
    for name in ('zh-handoff', 'zh-missing', 'en-solo'):
        p = fresh('trial-' + name)
        trial = dict(FIXTURES[name], **{'project.stack': 'Python 3', 'project.summary': 'Price calculator'})
        if name == 'en-solo':
            trial['test.unit_cmd'] = 'python3 -m unittest tests.test_price'
        cfg = _write(base / (p.name + '.yaml'), config_text(trial))
        code, log = run('generate', '--project', p, '--config', cfg)
        expect('trial setup failed for ' + name, code == 0, log)
        (p / 'tests').mkdir()
        _write(p / 'tests/__init__.py', '')
        _write(p / 'README.md', '# Price calculater\n')
        _write(p / 'price.py', 'def total(cents, discount):\n    return cents - discount\n')
        _write(p / 'cart.py', 'from price import total\n\ndef subtotal(cents, discount):\n    return total(cents, discount)\n')
        _write(p / 'checkout.py', 'from cart import subtotal\n\ndef due(cents, discount):\n    return subtotal(cents, discount)\n')
        _write(p / 'tests/test_price.py', 'import unittest\nfrom price import total\n\n'
               'class PriceTest(unittest.TestCase):\n'
               '    def test_discount(self):\n        self.assertEqual(total(10, 3), 7)\n')
        code, log = run('check', '--project', p)
        expect('invalid trial protocol for ' + name, code == 0, log)

    p = fresh('s-regen')
    run('generate', '--project', p, '--config', cfg_file)
    code, log = run('generate', '--project', p)
    expect('regenerate from AGENTS.md is not idempotent', code == 0 and 'update' not in log and 'create' not in log, log)

    test_doc = p / 'docs/agents/测试.md'
    test_doc.write_text(test_doc.read_text(encoding='utf-8') + '\nHAND-EDIT-MARKER\n', encoding='utf-8')
    code, log = run('generate', '--project', p)
    expect('hand-edited doc did not block generate', code == 2 and '测试.md' in log, log)
    code, log = run('check', '--project', p)
    expect('check did not report the hand edit', code == 1 and 'edited by hand' in log, log)
    code, log = run('generate', '--project', p, '--force')
    expect('--force did not overwrite', code == 0 and 'HAND-EDIT-MARKER' not in test_doc.read_text(encoding='utf-8'), log)

    agents = p / 'AGENTS.md'
    text = agents.read_text(encoding='utf-8')
    agents.write_text(text.replace('## 硬约束', '## 硬约束\n\n- 手加的规则', 1), encoding='utf-8')
    code, log = run('generate', '--project', p)
    expect('hand-edited generated block did not block generate', code == 2 and 'AGENTS.md' in log, log)
    run('generate', '--project', p, '--force')
    agents.write_text(agents.read_text(encoding='utf-8') + '\n- 项目自己的约定\n', encoding='utf-8')
    run('generate', '--project', p)
    expect('Project notes were not preserved', '- 项目自己的约定' in agents.read_text(encoding='utf-8'))

    text = agents.read_text(encoding='utf-8')
    agents.write_text(text.replace('milestones: true', 'milestones: false'), encoding='utf-8')
    code, log = run('generate', '--project', p)
    expect('obsolete milestone docs not reported', code == 0 and 'obsolete' in log and '里程碑.md' in log, log)
    expect('obsolete docs deleted without --prune', (p / 'docs/agents/里程碑.md').exists())
    code, log = run('generate', '--project', p, '--prune')
    expect('--prune did not delete obsolete docs', not (p / 'docs/agents/里程碑.md').exists(), log)

    text = agents.read_text(encoding='utf-8')
    agents.write_text(text.replace('agents_dir: docs/agents/', 'agents_dir: docs/collab/'), encoding='utf-8')
    code, log = run('generate', '--project', p)
    expect('move must report pending cleanup', code == 0 and 'obsolete' in log, log)
    code, log = run('check', '--project', p)
    expect('audit lost old directory', code == 1 and 'docs/agents/' in log, log)
    run('generate', '--project', p)
    saved = test_doc.read_bytes()
    test_doc.write_bytes(saved + b'local note')
    code, log = run('generate', '--project', p, '--prune')
    expect('prune forgot a retained edit', code == 0 and test_doc.exists()
           and run('check', '--project', p)[0] == 1, log)
    test_doc.write_bytes(saved)
    code, log = run('generate', '--project', p, '--prune')
    expect('moving agents_dir did not prune the old directory',
           code == 0 and not (p / 'docs/agents').exists() and (p / 'docs/collab/测试.md').exists(), log)

    text = agents.read_text(encoding='utf-8')
    agents.write_text(text.replace('shims:\n', 'shims: [CLAUDE.md, GEMINI.md]\n')
                      .replace('vendor:\n', 'vendor: .agents/skills/\n'), encoding='utf-8')
    (p / 'GEMINI.md').write_text('# my gemini rules\n', encoding='utf-8')
    code, log = run('generate', '--project', p)
    expect('CLAUDE.md shim not created', collab.is_shim(p / 'CLAUDE.md'), log)
    expect('existing GEMINI.md was modified or not reported',
           (p / 'GEMINI.md').read_text(encoding='utf-8') == '# my gemini rules\n' and 'GEMINI.md exists' in log, log)
    vendored = p / '.agents/skills/collab'
    expect('vendor copy missing or includes verify.py',
           collab.is_collab_skill(vendored) and not (vendored / 'scripts/verify.py').exists(), log)
    code, log = run('check', '--project', p)
    expect('check should only report GEMINI.md', code == 1 and log.count('  - ') == 1 and 'GEMINI.md' in log, log)
    text = agents.read_text(encoding='utf-8')
    agents.write_text(text.replace('shims: [CLAUDE.md, GEMINI.md]', 'shims:'), encoding='utf-8')
    code, log = run('generate', '--project', p, '--prune')
    expect('shim not pruned', not (p / 'CLAUDE.md').exists() and (p / 'GEMINI.md').exists(), log)

    # Clean inventory, same version, different source.
    other_skill = fresh('s-same-version') / 'collab'
    collab.install_vendor(other_skill)
    _write(other_skill / 'references/options.md', 'New guidance')
    collab.install_vendor(vendored, other_skill)
    code, log = run('check', '--project', p)
    expect('same-version vendor drift missed', code == 1 and 'different skill contents' in log
           and not collab.vendor_changes(vendored), log)
    run('generate', '--project', p)
    # Simulate an interrupted swap after moving the old tree aside.
    rename = pathlib.Path.rename

    def fail_swap(path, target):
        if target == vendored.resolve() and path.name == 'new':
            raise OSError('simulated swap failure')
        return rename(path, target)

    with mock.patch.object(pathlib.Path, 'rename', fail_swap):
        code, log = run('generate', '--project', p)
    expect('failed swap lost vendor', code == 1 and collab.is_collab_skill(vendored)
           and not collab.vendor_changes(vendored), log)
    manifest = vendored / collab.MANIFEST
    manifest.unlink()
    expect('legacy vendor overwritten', run('generate', '--project', p)[0] == 2 and not manifest.exists())
    saved = collab.read(agents)
    _write(agents, saved.replace('# AGENTS.md', '# Edited', 1))
    code, log = run('generate', '--project', p, '--replace-vendor')
    expect('vendor approval overwrote hand edits', code == 2 and not manifest.exists(), log)
    _write(agents, saved)
    code, log = run('generate', '--project', p, '--replace-vendor')
    expect('legacy vendor not backed up', code == 0 and 'backup:' in log and manifest.exists(), log)
    extra = vendored / 'local.md'
    extra.write_text('keep', encoding='utf-8')
    original = agents.read_bytes()
    code, log = run('generate', '--project', p)
    expect('extra vendor file lost', code == 2 and 'local.md' in log and extra.exists()
           and agents.read_bytes() == original, log)
    run('generate', '--project', p, '--force', '--dry-run')
    expect('dry run replaced vendor', extra.exists())
    run('generate', '--project', p, '--force')
    expect('confirmed vendor replacement failed', not extra.exists())
    (vendored / 'references/options.md').write_text('edited', encoding='utf-8')
    expect('vendor edit missed', run('generate', '--project', p)[0] == 2 and run('check', '--project', p)[0] == 1)

    p = fresh('s-preserve')
    custom = dict(FIXTURES['zh-edge'], **{'project.coding_rules': 'docs/测试.md', 'project.summary': '测试.md'})
    run('generate', '--project', p, '--config', _write(base / 'custom.yaml', config_text(custom)))
    agents = p / 'AGENTS.md'
    original = collab.read(agents)
    expect('filename mapping leaked into config', 'project.coding_rules: docs/测试.md' in original)
    edited = original.replace('<!-- collab:config BEGIN', 'KEEP ME\n<!-- collab:config BEGIN')
    collab.write(agents, edited)
    code, log = run('generate', '--project', p)
    expect('interleaved text lost', code == 0 and collab.read(agents) == edited, log)
    for broken in (original + original, original.replace('collab:config END', 'missing')):
        collab.write(agents, broken)
        expect('ambiguous markers accepted', run('generate', '--project', p, '--force')[0] != 0
               and collab.read(agents) == broken and run('check', '--project', p)[0] != 0)
    collab.write(agents, original + 'x' * 8192)
    code, log = run('generate', '--project', p)
    expect('merged file size missed', code != 0 and '8192' in log and run('check', '--project', p)[0] == 1, log)

    for preset, mode in [('solo', 'auto'), ('dev-test', 'manual'), ('team', 'manual')]:
        code, log = run('draft', '--preset', preset, '--lang', 'en')
        expect('commit mode for ' + preset, code == 0 and 'git.commit: ' + mode in log)
        expect('AI attribution must default off for ' + preset, 'git.ai_attribution: false' in log)

    for lang, off, on in [('zh-CN', '不添加 AI 生成说明', '添加当前 AI 工具的署名'),
                          ('en', 'Omit AI generation notices', 'Credit the current AI tool once')]:
        p = fresh('s-credit-' + lang)
        for mode, enabled in [('auto', False), ('auto', True), ('manual', True), ('auto', False)]:
            settings = dict(FIXTURES['en-solo'], **{'lang.doc': lang, 'git.commit': mode,
                                                    'git.ai_attribution': enabled})
            config = _write(base / 'credit.yaml', config_text(settings))
            code, log = run('generate', '--project', p, '--config', config)
            rules = collab.read(p / 'AGENTS.md').split('<!-- collab:config BEGIN')[0]
            docs = '\n'.join(collab.read(f) for f in (p / 'docs').rglob('*.md'))
            auto = mode == 'auto'
            expect(f'AI attribution {lang} {mode} {enabled}', code == 0
                   and (off in rules) == (auto and not enabled)
                   and (on in rules) == (auto and enabled)
                   and ('Co-Authored-By' in docs) == (auto and not enabled)
                   and ('git log -1 --format=%B' in docs) == auto
                   and run('check', '--project', p)[0] == 0, log)
    p = fresh('s-blank')
    blank = config_text(FIXTURES['zh-edge']).replace('test.kind: none', 'test.kind:')
    code, log = run('generate', '--project', p, '--config', _write(base / 'blank.yaml', blank))
    expect('legacy blank test.kind activated tests', code == 0 and not (p / 'docs/agents/testing.md').exists()
           and 'test.kind: none' in collab.read(p / 'AGENTS.md'), log)

    p = fresh('s-upgrade')
    old = config_text(dict(fx, **{'version': '2.0.0', 'git.commit': 'auto'}))
    old = old.replace('git.ai_attribution: false\n', '')
    code, log = run('generate', '--project', p, '--config', _write(base / 'old.yaml', old))
    expect('upgrade changed explicit commit mode', code == 0 and 'upgrading the protocol from 2.0.0' in log
           and 'git.commit: auto' in collab.read(p / 'AGENTS.md')
           and 'git.ai_attribution: false' in collab.read(p / 'AGENTS.md'), log)

    p = fresh('s-existing')
    (p / 'AGENTS.md').write_text('# Old rules\n\n- keep me\n', encoding='utf-8')
    code, log = run('generate', '--project', p, '--config', cfg_file)
    expect('existing AGENTS.md without markers did not require --existing', code == 1 and '--existing' in log, log)
    code, log = run('generate', '--project', p, '--config', cfg_file, '--existing', 'merge')
    t = (p / 'AGENTS.md').read_text(encoding='utf-8')
    expect('merge lost the old content', code == 0 and t.index('## 项目补充') < t.index('- keep me'), log)

    p = fresh('s-downgrade')
    run('generate', '--project', p, '--config', cfg_file)
    agents = p / 'AGENTS.md'
    agents.write_text(agents.read_text(encoding='utf-8').replace(f'collab:generated {collab.VERSION}',
                                                                 'collab:generated 99.0.0'), encoding='utf-8')
    code, log = run('generate', '--project', p)
    expect('downgrade was not refused', code == 3, log)
    code, log = run('generate', '--project', p, '--config',
                    _write(base / 'newer.yaml', config_text(fx).replace(f'version: {collab.VERSION}', 'version: 99.0.0')))
    expect('newer config version was not refused', code == 3, log)

    p = fresh('s-other-lang')
    other = dict(FIXTURES['en-docs-only'], **{'lang.doc': 'Japanese', 'lang.comm': 'Japanese'})
    code, log = run('generate', '--project', p, '--config', _write(base / 'ja.yaml', config_text(other)))
    expect('other language did not ask for translation and stamp', code == 0 and 'stamp' in log, log)
    roles = p / 'docs/agents/roles.md'
    roles.write_text(roles.read_text(encoding='utf-8').replace('# Roles', '# 役割'), encoding='utf-8')
    code, log = run('check', '--project', p)
    expect('translated file not flagged before stamp', code == 1 and 'edited by hand' in log, log)
    run('stamp', '--project', p)
    code, log = run('check', '--project', p)
    expect('check after stamp is not clean', code == 0, log)

    # A same-version template change must be visible even in a stamped translation.
    tpl = fresh('s-template-change') / 'templates'
    shutil.copytree(TPL, tpl)
    with (tpl / 'en/agents-docs/roles.md').open('a', encoding='utf-8') as f:
        f.write('New role rule.\n')
    with mock.patch.object(collab, 'TPL', tpl):
        run('stamp', '--project', p)
        code, log = run('check', '--project', p)
        expect('same-version translation drift missed', code == 1 and 'source digest' in log, log)

    # Stamping prose must never bless stale settings, even for translated output.
    agents = p / 'AGENTS.md'
    original = collab.read(agents)
    formatted = original.replace('relay: ask', 'relay:   ask  # unchanged')
    _write(agents, formatted)
    code, log = run('check', '--project', p)
    expect('formatting changed config digest', formatted != original and code == 0, log)
    _write(agents, original.replace('relay: ask', 'relay: auto'))
    code, log = run('stamp', '--project', p, 'AGENTS.md')
    expect('stamp failed', code == 0, log)
    code, log = run('check', '--project', p)
    expect('stale translated config passed check', code == 1 and 'config changed' in log, log)
    _write(agents, re.sub(r' config_sha=[0-9a-f]{12}', '', original))
    code, log = run('check', '--project', p)
    expect('legacy config without digest passed check', code == 1 and 'config digest' in log, log)
    code, log = run('generate', '--project', p)
    expect('legacy config did not regenerate', code == 0 and 'config_sha=' in collab.read(agents), log)
    code, log = run('check', '--project', p)
    expect('regenerated config digest invalid', code == 0, log)

    code, log = run('generate', '--project', fresh('s-invalid'), '--config',
                    _write(base / 'bad.yaml', config_text(dict(fx, roles=['boss'], **{'test.kind': 'sometimes'}))))
    expect('invalid config was not rejected with every error', code == 1 and 'boss' in log and 'sometimes' in log, log)

    code, log = run('draft', '--preset', 'solo', '--lang', 'en', '--set', 'project.name=x')
    draft = collab.parse_yaml(log.split('\n', 1)[1])
    expect('draft is not a parseable solo config', code == 0 and draft.get('roles') == ['develop']
           and draft.get('project.name') == 'x', log)
    refs = '\n'.join('a' * 40 + '\trefs/tags/' + name for name in
                     ('collab/v2.9.0', 'collab/v2.10.0', 'collab/v3.0.0-rc1', 'collab/v3.0.0^{}',
                      'v88.0.0', 'other/v99.0.0', 'collab-extra/v4.0.0'))
    expect('wrong stable tag', shared.release('collab', refs)[0] == 'collab/v2.10.0')
    try:
        shared.release('collab', '')
        fail('no tags silently accepted')
    except collab.CollabError:
        pass

    # Use a disposable consumer. Verify the two layers together and keep the real skill untouched.
    p = fresh('s-update')
    run('generate', '--project', p, '--config', cfg_file)
    target = p / '.agents/skills/collab'
    collab.install_vendor(target, other_skill)
    agents = p / 'AGENTS.md'
    original = re.sub(r' source_sha=[0-9a-f]{12}', '', collab.read(agents)) + 'User note\n'
    _write(agents, original)

    def upgrade(*args):
        proc = subprocess.run([sys.executable, '-B', str(target / 'scripts/update.py'),
                               '--source', str(ROOT), '--project', str(p), *args],
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        return proc.returncode, proc.stdout

    before = collab.inventory(p)
    code, log = upgrade()
    expect('preview wrote files', code == 0 and collab.inventory(p) == before and 'dry run' in log, log)
    with tempfile.TemporaryDirectory() as links:
        link = pathlib.Path(links) / 'collab'
        try:
            link.symlink_to(target.resolve(), target_is_directory=True)
        except OSError:
            print('  symlink scenario skipped: symlink creation unavailable')
        else:
            code, log = upgrade('--target', str(link), '--apply', '--replace-copy')
            expect('updated through symlink', code == 2 and link.is_symlink()
                   and collab.inventory(p) == before, log)
            code, log = upgrade('--target', str(link), '--apply', '--relink')
            expect('isolated symlink upgrade failed', code == 0 and link.is_symlink()
                   and link.resolve() != target.resolve() and collab.inventory(target) != collab.inventory(link.resolve())
                   and collab.read(target / 'references/options.md') == 'New guidance', log)
    _write(agents, original)
    extra = _write(target / 'custom.txt', 'user file')
    code, log = upgrade('--apply')
    expect('updated modified installation', code == 2 and extra.exists() and collab.read(agents) == original, log)
    code, log = upgrade('--apply', '--replace-copy')
    expect('combined update failed', code == 0 and 'source_sha=' in collab.read(agents)
           and collab.read(agents).endswith('User note\n') and 'backup:' in log
           and collab.inventory(target) == collab.package_inventory(ROOT), log)
    code, log = upgrade('--apply')
    expect('repeated update not clean', code == 0 and 'skill differences: none' in log
           and 'nothing to fix' in log and 'dry run' not in log, log)
    script = target / 'scripts/collab.py'
    _write(script, collab.read(script).replace(f"VERSION = '{collab.VERSION}'", "VERSION = '99.0.0'"))
    code, log = upgrade('--apply', '--replace-copy')
    expect('skill downgrade allowed', code == 3 and collab.vendored_version(target) == '99.0.0', log)
    print('  done')


def _write(p, text):
    p.write_text(text, encoding='utf-8')
    return p


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--keep', help='write generated output to this directory and keep it')
    args = ap.parse_args()
    check_parity()
    check_documented()
    print('[3] render fixtures')
    base = pathlib.Path(args.keep) if args.keep else pathlib.Path(tempfile.mkdtemp(prefix='collab-'))
    base.mkdir(parents=True, exist_ok=True)
    try:
        for name, fx in FIXTURES.items():
            out = base / name
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir()
            check_fixture(name, fx, out)
        scenarios(base / 'scenarios')
    finally:
        if not args.keep:
            shutil.rmtree(base, ignore_errors=True)
    if errors:
        print(f'\n{len(errors)} problem(s) found')
        sys.exit(1)
    print('\nall checks passed' + (f'; output kept in {base}' if args.keep else ''))


if __name__ == '__main__':
    main()
