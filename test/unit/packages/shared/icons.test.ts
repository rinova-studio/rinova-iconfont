import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TRANSFORM,
  batchAddKeywordsSchema,
  batchDeleteSchema,
  batchMoveGroupSchema,
  deleteIconQuerySchema,
  downloadSvgQuerySchema,
  draftSvgExportSchema,
  iconFilterSchema,
  iconKeywordsSchema,
  iconSelectionSchema,
  iconSlugSchema,
  importAnalyzeSchema,
  importCommitSchema,
  parseUnicodeQuery,
  replaceIconSchema,
  suggestDisplayNameFromFileName,
  suggestEnglishSlug,
  suggestSlugFromFileName,
  transformIconSchema,
  updateIconSchema,
} from '@src/shared/icons.js';

describe('iconSlugSchema', () => {
  it('accepts valid lowercase hyphenated identifiers', () => {
    for (const slug of ['home', 'arrow-left-2', 'a', 'a1-b2', 'check-circle']) {
      expect(iconSlugSchema.safeParse(slug).success).toBe(true);
    }
  });

  it('rejects invalid identifiers', () => {
    for (const slug of [
      '',
      '2home',
      'Home',
      'home_alt',
      'a--b',
      'home-',
      '-home',
      'home icon',
      'h'.repeat(65),
    ]) {
      expect(iconSlugSchema.safeParse(slug).success).toBe(false);
    }
  });
});

describe('filename suggestions', () => {
  it('derives a display name without the .svg extension', () => {
    expect(suggestDisplayNameFromFileName('用户管理.svg')).toBe('用户管理');
    expect(suggestDisplayNameFromFileName('C:\\fakepath\\User Home.SVG')).toBe('User Home');
    expect(suggestDisplayNameFromFileName('.svg')).toBeNull();
    expect(suggestDisplayNameFromFileName(`${'a'.repeat(50)}.svg`)).toHaveLength(40);
  });

  it('derives a valid slug from ASCII and Chinese filenames', () => {
    expect(suggestSlugFromFileName('Home Icon.svg')).toBe('home-icon');
    expect(suggestSlugFromFileName('user_management.svg')).toBe('user-management');
    expect(suggestSlugFromFileName('../dir/home.svg')).toBe('home');
    expect(suggestSlugFromFileName('C:\\icons\\Foo.SVG')).toBe('foo');
    expect(suggestSlugFromFileName('home--icon.svg')).toBe('home-icon');
    expect(suggestSlugFromFileName('用户管理.svg')).toBe('user-management');
    expect(suggestSlugFromFileName('订单中心.svg')).toBe('order-center');
    expect(suggestSlugFromFileName('首页.svg')).toBe('home');
    expect(suggestSlugFromFileName('星河入口.svg')).toBe('xing-he-ru-kou');
    expect(suggestSlugFromFileName('用户管理中心.svg')).toBe('user-management-center');
    expect(suggestSlugFromFileName('用户-management.svg')).toBe('user-management');
    expect(suggestSlugFromFileName('Hello 世界.svg')).toBe('hello-shi-jie');
    expect(suggestSlugFromFileName('2home.svg')).toBeNull();
    expect(suggestSlugFromFileName('.svg')).toBeNull();
  });
});

describe('import schemas', () => {
  it('deduplicates keywords while preserving order', () => {
    expect(iconKeywordsSchema.parse(['主页', '房子', '主页', 'house'])).toEqual([
      '主页',
      '房子',
      'house',
    ]);
    expect(iconKeywordsSchema.safeParse(['']).success).toBe(false);
    expect(iconKeywordsSchema.safeParse(Array.from({ length: 21 }, (_, i) => `k${i}`)).success).toBe(false);
  });

  it('validates analyze and commit payloads', () => {
    expect(importAnalyzeSchema.safeParse({ svg: '<svg/>', fileName: 'home.svg' }).success).toBe(true);
    expect(importAnalyzeSchema.safeParse({ svg: '' }).success).toBe(false);
    expect(
      importCommitSchema.parse({ svg: '<svg/>', slug: 'home', displayName: ' 首页 ', keywords: ['主页'] }),
    ).toEqual({ svg: '<svg/>', slug: 'home', displayName: '首页', keywords: ['主页'] });
    expect(importCommitSchema.safeParse({ svg: '<svg/>', slug: 'Home' }).success).toBe(false);
    expect(DEFAULT_TRANSFORM).toEqual({
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      rotate: 0,
      flipH: false,
      flipV: false,
    });
  });
});

describe('single icon maintenance schemas', () => {
  it('parses update payloads with nullable group and invalidates empty patches', () => {
    expect(
      updateIconSchema.parse({
        displayName: ' 首页 ',
        keywords: ['首页', '首页', '导航'],
        groupId: '',
        expectedVersion: 2,
      }),
    ).toEqual({
      displayName: '首页',
      keywords: ['首页', '导航'],
      groupId: null,
      expectedVersion: 2,
    });
    expect(updateIconSchema.safeParse({ expectedVersion: 1 }).success).toBe(false);
    expect(updateIconSchema.safeParse({ slug: 'Bad Slug', expectedVersion: 1 }).success).toBe(false);
    expect(updateIconSchema.safeParse({ displayName: 'a'.repeat(41), expectedVersion: 1 }).success).toBe(
      false,
    );
  });

  it('validates replace, transform, reset, delete and download payloads', () => {
    expect(
      replaceIconSchema.safeParse({ svg: '<svg/>', fileName: 'a.svg', expectedVersion: 1 }).success,
    ).toBe(true);
    expect(replaceIconSchema.safeParse({ svg: '', expectedVersion: 1 }).success).toBe(false);
    expect(
      transformIconSchema.safeParse({
        transform: { ...DEFAULT_TRANSFORM, scale: 120, rotate: 90 },
        expectedVersion: 1,
      }).success,
    ).toBe(true);
    expect(
      transformIconSchema.safeParse({
        transform: { ...DEFAULT_TRANSFORM, scale: 150 },
        expectedVersion: 1,
      }).success,
    ).toBe(false);
    expect(deleteIconQuerySchema.parse({ expectedVersion: '3' })).toEqual({ expectedVersion: 3 });
    expect(deleteIconQuerySchema.safeParse({}).success).toBe(false);
    expect(downloadSvgQuerySchema.parse({})).toEqual({ variant: 'adjusted' });
    expect(downloadSvgQuerySchema.parse({ variant: 'original' })).toEqual({ variant: 'original' });
    expect(downloadSvgQuerySchema.safeParse({ variant: 'raw' }).success).toBe(false);
  });
});

describe('parseUnicodeQuery', () => {
  it('parses common Unicode search formats', () => {
    for (const value of [
      'E001',
      'e001',
      'U+E001',
      'u+e001',
      '0xE001',
      '0XE001',
      '\\e001',
      '\\uE001',
      '\\xE001',
      '&#xE001;',
      '&#57345;',
      '57345',
    ]) {
      expect(parseUnicodeQuery(value)).toContain(0xe001);
    }
    expect(parseUnicodeQuery('U+F8FF')).toEqual([0xf8ff]);
    expect(parseUnicodeQuery('home')).toEqual([]);
    expect(parseUnicodeQuery('  ')).toEqual([]);
    expect(parseUnicodeQuery('U+110000')).toEqual([]);
  });
});

describe('batch selection and operation schemas', () => {
  it('parses exact ids and complement selections', () => {
    expect(iconSelectionSchema.parse({ mode: 'ids', ids: ['a', 'b', 'a'] })).toEqual({
      mode: 'ids',
      ids: ['a', 'b'],
    });
    expect(iconSelectionSchema.parse({ mode: 'complement' })).toMatchObject({
      mode: 'complement',
      excludeIds: [],
    });
    expect(
      iconSelectionSchema.parse({
        mode: 'complement',
        filter: { q: ' 首页 ', groupId: 'group-1' },
        excludeIds: ['a', 'a'],
      }),
    ).toMatchObject({
      mode: 'complement',
      filter: { q: '首页', groupId: 'group-1' },
      excludeIds: ['a'],
    });
    expect(iconFilterSchema.parse({ q: '', groupId: '' })).toEqual({
      q: undefined,
      groupId: undefined,
    });
    expect(iconSelectionSchema.safeParse({ mode: 'ids', ids: [] }).success).toBe(false);
    expect(
      iconSelectionSchema.safeParse({ mode: 'complement', filter: { q: 'a'.repeat(101) } })
        .success,
    ).toBe(false);
  });

  it('validates batch move, keywords, delete and export payloads', () => {
    expect(
      batchMoveGroupSchema.parse({
        selection: { mode: 'ids', ids: ['a'] },
        groupId: '',
      }),
    ).toMatchObject({ groupId: null });
    expect(
      batchMoveGroupSchema.parse({
        selection: { mode: 'ids', ids: ['a'] },
        groupId: null,
      }).groupId,
    ).toBeNull();
    expect(
      batchMoveGroupSchema.safeParse({ selection: { mode: 'ids', ids: ['a'] } }).success,
    ).toBe(false);
    expect(
      batchMoveGroupSchema.safeParse({
        selection: { mode: 'ids', ids: ['a'] },
        groupId: 123,
      }).success,
    ).toBe(false);

    expect(
      batchAddKeywordsSchema.parse({
        selection: { mode: 'ids', ids: ['a'] },
        keywords: [' 首页 ', '首页', '导航'],
      }).keywords,
    ).toEqual(['首页', '导航']);
    expect(
      batchAddKeywordsSchema.safeParse({
        selection: { mode: 'ids', ids: ['a'] },
        keywords: [],
      }).success,
    ).toBe(false);
    expect(
      batchAddKeywordsSchema.safeParse({
        selection: { mode: 'ids', ids: ['a'] },
        keywords: [''],
      }).success,
    ).toBe(false);
    expect(
      batchAddKeywordsSchema.safeParse({
        selection: { mode: 'ids', ids: ['a'] },
        keywords: ['a'.repeat(31)],
      }).success,
    ).toBe(false);

    expect(
      batchDeleteSchema.safeParse({ selection: { mode: 'complement' } }).success,
    ).toBe(true);
    expect(draftSvgExportSchema.parse({ selection: { mode: 'ids', ids: ['a'] } })).toMatchObject({
      variant: 'adjusted',
    });
    expect(
      draftSvgExportSchema.safeParse({
        selection: { mode: 'ids', ids: ['a'] },
        variant: 'raw',
      }).success,
    ).toBe(false);
  });
});

describe('suggestEnglishSlug', () => {
  it('优先采用模型给出的合规英文名，并统一成小写', () => {
    expect(suggestEnglishSlug('暖阳初升', ' Rising-Sun ')).toBe('rising-sun');
    expect(suggestEnglishSlug('Moon', 'crescent-moon')).toBe('crescent-moon');
  });

  it('英文名其实是拼音、过长或不合规时改查词典', () => {
    for (const proposed of ['sou-suo', 'sousuo', 'so_1', 'a'.repeat(41), '', undefined]) {
      expect(suggestEnglishSlug('搜索', proposed)).toBe('search');
    }
    expect(suggestEnglishSlug('用户管理')).toBe('user-management');
  });

  it('词典没有完全覆盖时留空，不混入拼音', () => {
    expect(suggestEnglishSlug('云下载')).toBe('cloud-download');
    expect(suggestEnglishSlug('云朵下载')).toBeNull();
    expect(suggestEnglishSlug('指南针', 'zhi-nan-zhen')).toBeNull();
    expect(suggestEnglishSlug('星河入口', 'xing-he-ru-kou')).toBeNull();
  });
});
