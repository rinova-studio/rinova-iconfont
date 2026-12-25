import { describe, expect, it } from 'vitest';
import { sourceSearchSchema } from '@src/shared/sources.js';

describe('外部图库浏览请求', () => {
  const browse = { query: '', sourceIds: ['01LUCIDE'], start: 0, limit: 48 };

  it('允许启用后直接浏览和继续加载，保持来源及偏移', () => {
    expect(sourceSearchSchema.parse(browse)).toEqual(browse);
    expect(sourceSearchSchema.parse({ ...browse, query: '  ', start: 48 }))
      .toEqual({ ...browse, start: 48 });
  });

  it.each([
    { query: undefined }, { query: null }, { query: 'a'.repeat(101) },
    { sourceIds: [''] }, { sourceIds: Array(501).fill('a') },
    { start: -1 }, { start: 0.5 }, { limit: 0 }, { limit: 101 },
  ])('仍拒绝错误参数 %j', invalid => {
    expect(sourceSearchSchema.safeParse({ ...browse, ...invalid }).success).toBe(false);
  });
});
