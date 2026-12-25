import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ICON_DISPLAY_NAME_MAX_LENGTH,
  isDisplayNameChanged,
  normalizeIconDisplayName,
  resolveCommitDisplayName,
  resolveIconDisplayName,
} from './icon-rename';

const currentDir = dirname(fileURLToPath(import.meta.url));
const renameControlSource = readFileSync(resolve(currentDir, 'IconRenameControl.vue'), 'utf8');
const inspectorSource = readFileSync(resolve(currentDir, 'IconInspectorPanel.vue'), 'utf8');
const aiWorkspaceSource = readFileSync(resolve(currentDir, 'AiWorkspace.vue'), 'utf8');

describe('icon-rename helpers', () => {
  it('trims whitespace and enforces the 40-character limit', () => {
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
});

describe('unified inline icon rename interaction parity', () => {
  it('uses native click-to-expand details/summary with maxlength=40 and Escape isolation', () => {
    expect(renameControlSource).toContain('<details');
    expect(renameControlSource).toContain('显示名称 · {{ displayLabel }}');
    expect(renameControlSource).toContain('aria-label="显示名称"');
    expect(renameControlSource).toContain('@keydown.escape.stop.prevent="close(true)"');
  });

  it('wires IconRenameControl into both draft inspector and AI studio (create + edit)', () => {
    expect(inspectorSource).toContain('<IconRenameControl');
    expect(inspectorSource).toContain('summary-test-id="inspector-rename-summary"');
    expect(inspectorSource).toContain('input-test-id="inspector-display-name"');
    expect(inspectorSource).toContain('data-testid="inspector-header-rename-btn"');

    expect(aiWorkspaceSource).toContain('<IconRenameControl');
    expect(aiWorkspaceSource).toContain('v-if="subject"');
    expect(aiWorkspaceSource).toContain('summary-test-id="ai-rename-summary"');
    expect(aiWorkspaceSource).toContain('input-test-id="ai-display-name"');
  });
});
