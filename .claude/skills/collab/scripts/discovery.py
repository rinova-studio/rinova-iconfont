"""Read local manifests only. No script execution, project imports or settings reads."""
import json
import os
from pathlib import Path
import re

STACKS = {
    'JS/TS': ('JSDoc/TSDoc', 'ESLint, tsc', 'Vitest/Jest'),
    'Python': ('PEP 257', 'Ruff, mypy', 'pytest/unittest'),
    'Rust': ('rustdoc', 'rustfmt, Clippy', 'cargo test'),
    'Java': ('Javadoc', 'Checkstyle', 'JUnit'),
    'Go': ('Go doc', 'gofmt, go vet', 'go test'),
}
MANIFESTS = {'package.json': 'JS/TS', 'tsconfig.json': 'JS/TS', 'pyproject.toml': 'Python',
             'requirements.txt': 'Python', 'setup.py': 'Python', 'Cargo.toml': 'Rust',
             'pom.xml': 'Java', 'build.gradle': 'Java', 'build.gradle.kts': 'Java', 'go.mod': 'Go'}
LOCKS = {'pnpm-lock.yaml': 'pnpm', 'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm',
         'yarn.lock': 'yarn', 'bun.lock': 'bun', 'bun.lockb': 'bun'}
LIBRARIES = {'vue': 'Vue', 'react': 'React', 'typescript': 'TypeScript', 'vite': 'Vite',
             'element-plus': 'Element Plus', 'nuxt': 'Nuxt', 'next': 'Next.js'}
CHECKS = {'eslint': 'ESLint', 'vue-tsc': 'vue-tsc', 'typescript': 'tsc', '@biomejs/biome': 'Biome'}
TESTS = {'vitest': 'Vitest', 'jest': 'Jest', '@playwright/test': 'Playwright',
         'playwright': 'Playwright', 'cypress': 'Cypress'}
SCOPED = re.compile(r'@[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+')
SCRIPT = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9_.:-]*')
VERSION = re.compile(r'[~^]?\d+(?:\.(?:\d+|x)){0,2}(?:-[\w.-]+)?')


def mapping(value):
    return value if isinstance(value, dict) else {}


def package_evidence(folder, names, warnings):
    result = {}
    package = {}
    if 'package.json' in names:
        try:
            package = json.loads((folder / 'package.json').read_text(encoding='utf-8-sig'))
            if not isinstance(package, dict):
                raise ValueError
        except (ValueError, OSError):
            warnings.append('unreadable or invalid package.json')
            package = {}
    # Keep names and simple versions only. URLs, environment variables and script bodies stay local.
    for section in ('dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'):
        deps = mapping(package.get(section))
        found = {}
        for key, value in sorted(deps.items()):
            if key in LIBRARIES or key in CHECKS or key in TESTS or SCOPED.fullmatch(key):
                found[key] = value if isinstance(value, str) and VERSION.fullmatch(value) else None
        if found:
            result[section] = found
    scripts = mapping(package.get('scripts'))
    result['scripts'] = sorted(k for k, v in scripts.items() if SCRIPT.fullmatch(k) and isinstance(v, str))
    tools = {}
    for name in result['scripts']:
        command = scripts[name].strip().split()
        if command and command[0] in {'vitest', 'jest', 'playwright', 'cypress', 'eslint', 'tsc', 'vue-tsc', 'vite'}:
            tools[name] = command[0]
    if tools:
        result['scriptTools'] = tools
    declared = package.get('packageManager')
    if isinstance(declared, str):
        match = re.fullmatch(r'(npm|pnpm|yarn|bun)(?:@(\d+(?:\.\d+){0,2})(?:[-+][\w.+-]+)?)?', declared)
        if match:
            result['packageManager'] = declared.split('+')[0].split('-')[0]
        else:
            warnings.append('unrecognized packageManager')
    result['lockfiles'] = sorted(names.intersection(LOCKS))
    return result


def javascript(evidence, warnings):
    deps = {key: value for section in ('optionalDependencies', 'peerDependencies', 'devDependencies', 'dependencies')
            for key, value in evidence.get(section, {}).items()}
    labels = []
    for key, label in LIBRARIES.items():
        if key in deps:
            if key in ('vue', 'react') and deps[key]:
                label += ' ' + re.search(r'\d+', deps[key]).group()
            labels.append(label)
    if 'tsconfig.json' in evidence['manifests'] and 'typescript' not in deps:
        labels.append('TypeScript')
    scoped = [k for k in evidence.get('dependencies', {}) if SCOPED.fullmatch(k) and k not in TESTS and k not in CHECKS]
    labels.extend(scoped[:8])
    if len(scoped) > 8:
        warnings.append('additional scoped dependencies listed in evidence')
    managers = {LOCKS[k] for k in evidence['lockfiles']}
    declared = evidence.get('packageManager', '').partition('@')[0]
    if declared:
        managers.add(declared)
    if len(managers) > 1:
        warnings.append('package manager evidence disagrees; confirm before running commands')
    elif managers:
        labels.append(next(iter(managers)))
    executables = set(evidence.get('scriptTools', {}).values())
    rules = list(STACKS['JS/TS'])
    for index, tools in ((1, CHECKS), (2, TESTS)):
        matches = list(dict.fromkeys(label for key, label in tools.items()
                                     if key in deps or key in executables or (key == 'typescript' and 'tsc' in executables)))
        if matches:
            rules[index] = ', '.join(matches)
    candidates = []
    if len(managers) == 1 and 'unrecognized packageManager' not in warnings:
        manager = next(iter(managers))
        for name in evidence['scripts']:
            if re.match(r'^(?:test|lint|typecheck|type-check|ts:check|check|e2e|build)(?:$|[:.-])', name):
                candidates.append(f'{manager} run {name}')
    return ['JS/TS'] + labels, rules, candidates


def discover(project):
    root = Path(project).resolve()
    modules = []
    for directory, dirs, files in os.walk(root):
        dirs[:] = sorted(d for d in dirs if not d.startswith('.') and
                         d not in {'vendor', 'node_modules', 'target', 'dist', 'build', '__pycache__'})
        folder = Path(directory)
        names = {f for f in files if (f in MANIFESTS or f in LOCKS) and not (folder / f).is_symlink()
                 and (folder / f).is_file()}
        manifests = sorted(names.intersection(MANIFESTS))
        if not manifests:
            continue
        stacks = sorted({MANIFESTS[f] for f in manifests})
        evidence = {'manifests': manifests}
        warnings, labels, candidates, rules = [], [], [], []
        for stack in stacks:
            if stack == 'JS/TS':
                evidence.update(package_evidence(folder, names, warnings))
                js, tools, candidates = javascript(evidence, warnings)
                labels.extend(js)
                rules.append(tools)
            else:
                labels.append(stack)
                rules.append(STACKS[stack])
        for f in manifests:
            if MANIFESTS[f] == 'Java':
                try:
                    cloud = 'spring-cloud' in (folder / f).read_text(encoding='utf-8').lower()
                except (ValueError, OSError):
                    warnings.append('unreadable Java manifest')
                    continue
                if cloud:
                    evidence['spring-cloud'] = f
                    labels.append('Spring Cloud')
                    rules.append(('HTTP/RPC', 'BOM', 'Spring Cloud Contract'))
                    break
        hints = [', '.join(items) for items in zip(*rules)]
        modules.append({'directory': folder.relative_to(root).as_posix(), 'evidence': evidence,
                        'suggestions': {'stack': ' + '.join(labels), 'comments': hints[0],
                                        'checks': hints[1], 'tests': hints[2], 'commands': candidates},
                        'warnings': warnings})
    return modules


def probe(project):
    rows = []
    for module in discover(project):
        hints = module['suggestions']
        rows.append(' | '.join([module['directory']] + [hints[k] for k in ('stack', 'comments', 'checks', 'tests')]))
    return rows
