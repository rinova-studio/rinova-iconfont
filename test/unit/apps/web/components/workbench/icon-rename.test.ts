import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ICON_DISPLAY_NAME_MAX_LENGTH,
  ICON_SLUG_MAX_LENGTH,
  buildIndependentRenamePayload,
  isDisplayNameChanged,
  isIconSlugChanged,
  normalizeIconDisplayName,
  normalizeIconSlug,
  resolveCommitDisplayName,
  resolveIconDisplayName,
  validateIconSlugEdit,
} from '@src/web/components/workbench/icon-rename';

const currentDir = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../../apps/web/src/components/workbench');
const renameControlSource = readFileSync(resolve(currentDir, 'IconRenameControl.vue'), 'utf8');
const inspectorSource = readFileSync(resolve(currentDir, 'IconInspectorPanel.vue'), 'utf8');
const aiWorkspaceSource = readFileSync(resolve(currentDir, 'AiWorkspace.vue'), 'utf8');
const aiWorkspaceCssSource = readFileSync(resolve(currentDir, 'ai-workspace.css'), 'utf8');
const workbenchViewSource = readFileSync(resolve(currentDir, '../../views/ProjectWorkbenchView.vue'), 'utf8');

describe('icon-rename helpers', () => {
  it('trims whitespace and enforces the 40-character limit for displayName', () => {
    expect(normalizeIconDisplayName('  首页图标  ')).toBe('首页图标');
    expect(normalizeIconDisplayName('   ')).toBe('');
    const over = 'a'.repeat(55);
    expect(normalizeIconDisplayName(over)).toHaveLength(ICON_DISPLAY_NAME_MAX_LENGTH);
  });

  it('resolves display name with fallback when empty or whitespace-only', () => {
    expect(resolveIconDisplayName('首页', 'home')).toBe('首页');
    expect(resolveIconDisplayName('  搜索  ', 'search')).toBe('搜索');
    expect(resolveIconDisplayName('', 'home')).toBe('home');
    expect(resolveIconDisplayName('   ', 'home')).toBe('home');
    expect(resolveIconDisplayName(null, 'home')).toBe('home');
  });

  it('detects real display name changes without false dirty state on empty saved names', () => {
    expect(isDisplayNameChanged('', '')).toBe(false);
    expect(isDisplayNameChanged('   ', '')).toBe(false);
    expect(isDisplayNameChanged('首页', '首页')).toBe(false);
    expect(isDisplayNameChanged(' 首页 ', '首页')).toBe(false);
    expect(isDisplayNameChanged('主页', '首页')).toBe(true);
    expect(isDisplayNameChanged('', '首页')).toBe(true);
    expect(isDisplayNameChanged('首页', '')).toBe(true);
  });

  it('falls back cleanly when committing a newly created icon display name', () => {
    expect(resolveCommitDisplayName('  收藏星标  ', '星标', 'star')).toBe('收藏星标');
    expect(resolveCommitDisplayName('   ', '星标', 'star')).toBe('星标');
    expect(resolveCommitDisplayName('', '', 'star')).toBe('star');
  });

  it('validates icon slug format using shared iconSlugSchema and checks project duplicates', () => {
    expect(ICON_SLUG_MAX_LENGTH).toBe(64);
    expect(normalizeIconSlug('  home-fill  ')).toBe('home-fill');
    expect(isIconSlugChanged(' home ', 'home')).toBe(false);
    expect(isIconSlugChanged('home-v2', 'home')).toBe(true);

    // Valid new slug
    expect(
      validateIconSlugEdit('  home-outline  ', {
        currentSlug: 'home',
        existingSlugs: ['search', 'user'],
      }),
    ).toEqual({ ok: true, slug: 'home-outline' });

    // Keeping current slug does not false-trigger duplicate even if present in list
    expect(
      validateIconSlugEdit('home', {
        currentSlug: 'home',
        existingSlugs: ['home', 'search'],
      }),
    ).toEqual({ ok: true, slug: 'home' });

    // Format violations
    expect(validateIconSlugEdit('', { currentSlug: 'home', existingSlugs: [] })).toEqual({
      ok: false,
      error: '请填写英文标识',
    });
    expect(validateIconSlugEdit('Home_Icon', { currentSlug: 'home', existingSlugs: [] })).toMatchObject({
      ok: false,
      error: expect.stringContaining('小写字母'),
    });
    expect(validateIconSlugEdit('home--icon', { currentSlug: 'home', existingSlugs: [] })).toMatchObject({
      ok: false,
    });
    expect(validateIconSlugEdit('home-', { currentSlug: 'home', existingSlugs: [] })).toMatchObject({
      ok: false,
    });
    expect(
      validateIconSlugEdit('a'.repeat(65), { currentSlug: 'home', existingSlugs: [] }),
    ).toEqual({
      ok: false,
      error: '英文标识不能超过 64 个字符',
    });

    // Project duplicate check
    expect(
      validateIconSlugEdit('search', {
        currentSlug: 'home',
        existingSlugs: ['search', 'user'],
      }),
    ).toEqual({
      ok: false,
      error: '英文标识已存在，请更换',
    });
  });

  it('builds independent rename payloads so editing one field never mutates the other', () => {
    // Only displayName edited -> slug omitted
    expect(
      buildIndependentRenamePayload({
        draftName: '新首页',
        savedDisplayName: '首页',
        draftSlug: 'home',
        savedSlug: 'home',
      }),
    ).toEqual({ displayName: '新首页' });

    // Only slug edited -> displayName omitted (even when savedDisplayName is empty or custom)
    expect(
      buildIndependentRenamePayload({
        draftName: '首页',
        savedDisplayName: '首页',
        draftSlug: '  home-main  ',
        savedSlug: 'home',
        confirmHistoryReuse: true,
      }),
    ).toEqual({ slug: 'home-main', confirmHistoryReuse: true });

    // Both edited -> both included
    expect(
      buildIndependentRenamePayload({
        draftName: '主页',
        savedDisplayName: '首页',
        draftSlug: 'home-new',
        savedSlug: 'home',
      }),
    ).toEqual({ displayName: '主页', slug: 'home-new' });

    // Neither changed -> empty payload
    expect(
      buildIndependentRenamePayload({
        draftName: ' 首页 ',
        savedDisplayName: '首页',
        draftSlug: ' home ',
        savedSlug: 'home',
        confirmHistoryReuse: true,
      }),
    ).toEqual({});
  });
});

describe('unified inline icon rename interaction parity (displayName + slug)', () => {
  it('uses native click-to-expand details/summary with configurable label, error, and Escape isolation', () => {
    expect(renameControlSource).toContain('<details');
    expect(renameControlSource).toContain('{{ label }} · ');
    expect(renameControlSource).toContain(':aria-label="label"');
    expect(renameControlSource).toContain('role="alert"');
    expect(renameControlSource).toContain('@keydown.escape.stop.prevent="close(true)"');
  });

  it('renders side-by-side direct displayName and slug inputs with unified font and single-line ellipsis header in draft inspector', () => {
    expect(inspectorSource).not.toContain('<IconRenameControl');
    expect(inspectorSource).toContain('data-testid="inspector-display-name"');
    expect(inspectorSource).toContain('data-testid="inspector-slug-input"');
    expect(inspectorSource).toContain('class="inspector-identity-row"');
    expect(inspectorSource).toContain('class="input inspector-identity-input"');
    expect(inspectorSource).toContain('data-testid="inspector-meta-slug-btn"');
    expect(inspectorSource).toContain('props.icon?.slug');

    // Slug input shares the exact same unified font as displayName and AI studio (no mono override)
    expect(inspectorSource).not.toMatch(/id="inspector-slug-input"[\s\S]{0,240}\bmono\b/);
    expect(inspectorSource).toMatch(
      /\.inspector-identity-row\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    );
    expect(inspectorSource).toMatch(
      /\.inspector-identity-input\s*\{[^}]*font-family:\s*var\(--sans\)[^}]*font-size:\s*13px/,
    );
    expect(aiWorkspaceCssSource).toMatch(
      /\.ai-identity-input\s*\{[^}]*font-family:\s*var\(--sans\)[^}]*font-size:\s*13px/,
    );

    // Single-line header with ellipsis that never wraps or squeezes action buttons
    expect(inspectorSource).toMatch(/\.inspector-title-group\s*\{[^}]*flex-wrap:\s*nowrap/);
    expect(inspectorSource).toMatch(/\.inspector-display-name\s*\{[^}]*white-space:\s*nowrap/);
    expect(inspectorSource).toMatch(/\.inspector-display-name\s*\{[^}]*text-overflow:\s*ellipsis/);
    expect(inspectorSource).toMatch(/\.inspector-save-tag\s*\{[^}]*flex-shrink:\s*0/);
    expect(inspectorSource).toMatch(/\.inspector-head-btns\s*\{[^}]*flex-shrink:\s*0/);

    expect(workbenchViewSource).toContain(':existing-slugs="otherIconSlugs"');
    expect(workbenchViewSource).toContain('ICON_SLUG_CONFLICT');
    expect(workbenchViewSource).toContain('SLUG_HISTORY_CONFIRMATION_REQUIRED');
  });

  it('renders side-by-side direct displayName and slug inputs with unified font in AI studio (create + edit)', () => {
    expect(aiWorkspaceSource).not.toContain('<IconRenameControl');
    expect(aiWorkspaceSource).toContain('data-testid="ai-display-name"');
    expect(aiWorkspaceSource).toContain('data-testid="ai-slug-input"');
    expect(aiWorkspaceSource).toContain('class="ai-identity-row"');
    expect(aiWorkspaceSource).toContain('class="input ai-identity-input"');
    // Slug input uses the same unified font class as displayName (no mono override)
    expect(aiWorkspaceSource).not.toMatch(/data-testid="ai-slug-input"[\s\S]{0,120}\bmono\b/);
    expect(aiWorkspaceSource).not.toMatch(/class="[^"]*\bmono\b[^"]*"[\s\S]{0,240}data-testid="ai-slug-input"/);
    expect(aiWorkspaceCssSource).toMatch(
      /\.ai-identity-row\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    );
    expect(aiWorkspaceCssSource).toMatch(/\.ai-identity-input\s*\{[^}]*font-family:\s*var\(--sans\)/);
    expect(aiWorkspaceSource).toContain('ICON_SLUG_CONFLICT');
    expect(aiWorkspaceSource).toContain('SLUG_HISTORY_CONFIRMATION_REQUIRED');
  });
});
