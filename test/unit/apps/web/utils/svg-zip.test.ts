import { describe, expect, it } from 'vitest';
import { buildSvgBundleZipBytes } from '@src/web/utils/svg-zip';

describe('buildSvgBundleZipBytes', () => {
  it('builds a valid store-mode ZIP archive and deduplicates colliding icon slugs', () => {
    const bytes = buildSvgBundleZipBytes([
      { slug: 'home', svg: '<svg viewBox="0 0 24 24"><path d="M2 12h20"/></svg>' },
      { slug: 'home', svg: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>' },
    ]);

    // PK\x03\x04 local file header signature
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const text = new TextDecoder().decode(bytes);
    expect(text).toContain('svg/home.svg');
    expect(text).toContain('svg/home-2.svg');
    expect(text).toContain('<circle cx="12" cy="12" r="8"/>');
  });
});
