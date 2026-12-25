import { describe, expect, it } from 'vitest';
import {
  createGroupSchema,
  createProjectSchema,
  fontConfigSchema,
  listProjectsQuerySchema,
  normalizeFontDir,
  updateProjectSchema,
} from '@src/shared/projects.js';

describe('project schemas', () => {
  it('validates project names, optional slug and description', () => {
    expect(createProjectSchema.parse({ name: ' 管理后台 ' })).toEqual({
      name: '管理后台',
      slug: undefined,
      description: undefined,
    });
    expect(
      createProjectSchema.parse({ name: '运营中台', slug: 'OPS-ConSOLE', description: ' 描述 ' }),
    ).toEqual({ name: '运营中台', slug: 'ops-console', description: '描述' });
  });

  it('treats an empty slug as omitted', () => {
    expect(createProjectSchema.parse({ name: '测试', slug: '   ' }).slug).toBeUndefined();
  });

  it('rejects invalid project slugs and empty names', () => {
    for (const slug of ['-bad', 'bad-', 'a--b', '中文', 'has space', 'a'.repeat(49)]) {
      expect(createProjectSchema.safeParse({ name: '测试', slug }).success).toBe(false);
    }
    expect(createProjectSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(updateProjectSchema.safeParse({ name: '' }).success).toBe(false);
  });

  it('parses list query filters', () => {
    expect(listProjectsQuerySchema.parse({})).toEqual({ q: undefined, status: undefined });
    expect(listProjectsQuerySchema.parse({ q: ' 后台 ', status: 'archived' })).toEqual({
      q: '后台',
      status: 'archived',
    });
    expect(listProjectsQuerySchema.safeParse({ status: 'deleted' }).success).toBe(false);
  });

  it('validates group names', () => {
    expect(createGroupSchema.parse({ name: ' 导航 ' })).toEqual({ name: '导航' });
    expect(createGroupSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(createGroupSchema.safeParse({ name: 'a'.repeat(31) }).success).toBe(false);
  });
});

describe('font config schema', () => {
  const validConfig = {
    fontName: 'MyIcons',
    baseClass: 'my-icons',
    prefix: 'mi-',
    fontDir: 'assets/fonts',
    fileName: 'my-icons-v2',
    formats: ['ttf', 'woff2', 'ttf'],
  };

  it('normalizes fontDir and canonicalizes font formats', () => {
    expect(normalizeFontDir('')).toBe('');
    expect(normalizeFontDir(' fonts/ ')).toBe('fonts/');
    expect(normalizeFontDir('assets/fonts')).toBe('assets/fonts/');
    expect(normalizeFontDir('assets/fonts/')).toBe('assets/fonts/');
    expect(fontConfigSchema.parse(validConfig)).toEqual({
      fontName: 'MyIcons',
      baseClass: 'my-icons',
      prefix: 'mi-',
      fontDir: 'assets/fonts/',
      fileName: 'my-icons-v2',
      formats: ['woff2', 'ttf'],
    });
  });

  it('allows empty formats and empty fontDir to be validated by the caller', () => {
    expect(
      fontConfigSchema.parse({
        ...validConfig,
        fontDir: '',
        formats: [],
      }),
    ).toMatchObject({ fontDir: '', formats: [] });
  });

  it('rejects unsafe font directories', () => {
    for (const fontDir of [
      '/fonts/',
      'http://cdn.example.com/fonts/',
      'https://cdn.example.com/fonts/',
      '//cdn/fonts/',
      '../fonts/',
      'assets/../fonts/',
      'assets\\fonts',
      'fonts//icons/',
      './fonts/',
      'fonts with space/',
    ]) {
      expect(normalizeFontDir(fontDir)).toBeNull();
      expect(fontConfigSchema.safeParse({ ...validConfig, fontDir }).success).toBe(false);
    }
  });

  it('rejects invalid font names, classes, prefixes, file names and formats', () => {
    for (const fontName of ['', '   ', 'bad"name', 'a;b', 'a{b}', 'line\nbreak']) {
      expect(fontConfigSchema.safeParse({ ...validConfig, fontName }).success).toBe(false);
    }
    for (const baseClass of ['', '1class', 'bad class', 'a.b', '-bad']) {
      expect(fontConfigSchema.safeParse({ ...validConfig, baseClass }).success).toBe(false);
    }
    for (const prefix of ['', '1prefix', 'icon_ space', 'a.b']) {
      expect(fontConfigSchema.safeParse({ ...validConfig, prefix }).success).toBe(false);
    }
    for (const fileName of ['', '_hidden', '-bad', 'a/b', 'a\\b', 'a b', '.dot']) {
      expect(fontConfigSchema.safeParse({ ...validConfig, fileName }).success).toBe(false);
    }
    expect(
      fontConfigSchema.safeParse({ ...validConfig, formats: ['eot'] }).success,
    ).toBe(false);
    expect(
      fontConfigSchema.safeParse({ ...validConfig, formats: ['woff2', 'woff', 'ttf', 'eot'] })
        .success,
    ).toBe(false);
  });
});
