import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const homeGallerySource = readFileSync(
  new URL('../../../../../apps/web/src/views/HomeGalleryView.vue', import.meta.url),
  'utf8',
);

function extractCssBlock(source: string, selectorPattern: RegExp): string {
  const match = selectorPattern.exec(source);
  return match?.[1] ?? '';
}

describe('HomeGalleryView hero search focus styles', () => {
  it('applies unified focus outline on the outer .hero-search container', () => {
    const outerFocusBlock = extractCssBlock(
      homeGallerySource,
      /\.hero-search:focus-within\s*\{([^}]*)\}/,
    );
    expect(outerFocusBlock).toContain('outline: 2px solid var(--accent)');
    expect(outerFocusBlock).toContain('outline-offset: -2px');
  });

  it('suppresses inner focus and focus-visible outlines on .hero-search input', () => {
    const inputBaseBlock = extractCssBlock(
      homeGallerySource,
      /\.hero-search input\s*\{([^}]*)\}/,
    );
    const inputFocusBlock = extractCssBlock(
      homeGallerySource,
      /\.hero-search input:focus,\s*\.hero-search input:focus-visible\s*\{([^}]*)\}/,
    );

    expect(inputBaseBlock).toContain('outline: none');
    expect(inputFocusBlock).toContain('outline: none');
    expect(inputFocusBlock).toContain('box-shadow: none');
  });

  it('exposes test hooks for both the outer search box and inner input', () => {
    expect(homeGallerySource).toContain('data-testid="home-search-box"');
    expect(homeGallerySource).toContain('data-testid="home-search-input"');
  });
});

it('保留项目创作入口与跳转，移除后附说明', () => {
  expect(homeGallerySource).toMatch(/class="project-creation" to="\/projects">\s*<AppIcon[^>]+> 去项目创作\s*<\/RouterLink>/);
});
