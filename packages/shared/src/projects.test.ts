import { describe, expect, it } from 'vitest';
import {
  createGroupSchema,
  createProjectSchema,
  listProjectsQuerySchema,
  updateProjectSchema,
} from './projects.js';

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
