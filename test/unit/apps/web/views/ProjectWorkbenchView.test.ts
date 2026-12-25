import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workbenchSource = readFileSync(
  new URL('../../../../../apps/web/src/views/ProjectWorkbenchView.vue', import.meta.url),
  'utf8',
);

const headerBlock =
  /<header class="wb-bar">([\s\S]*?)<\/header>/.exec(workbenchSource)?.[1] ?? '';

describe('ProjectWorkbenchView M6-12 header & back entry', () => {
  it('removes "返回项目管理" and breadcrumb separator from the top-left project title bar', () => {
    expect(headerBlock).not.toContain('返回项目管理');
    expect(headerBlock).not.toContain('wb-crumb');
    expect(headerBlock).not.toContain('wb-sep');
    expect(headerBlock).toContain('wb-proj-name');
    expect(headerBlock).toContain('data-testid="wb-ai-create-btn"');
  });

  it('places an accessible "返回草稿" back icon before the project name in AI studio and removes right-side duplicate controls', () => {
    const leftBlock =
      /<div class="wb-bar-left">([\s\S]*?)<\/div>\s*<div/.exec(headerBlock)?.[1] ?? '';
    const backIdx = leftBlock.indexOf('data-testid="wb-creator-back-btn"');
    const projIdx = leftBlock.indexOf('class="wb-proj-name"');

    expect(backIdx).toBeGreaterThan(-1);
    expect(projIdx).toBeGreaterThan(backIdx);
    expect(leftBlock).toContain('aria-label="返回草稿"');
    expect(leftBlock).toContain('<AppIcon name="back"');
    expect(leftBlock).not.toContain('<span>返回草稿</span>');

    expect(headerBlock).toContain('<div v-if="!aiStudioOpen" class="wb-bar-right">');
    expect(headerBlock).not.toContain('wb-ai-context');
  });
});
