import { afterEach, expect, it, vi } from 'vitest';
import { projectsApi } from '@src/web/api/projects';
import { filterSource, readSource, type SourcePreview } from '@src/web/components/workbench/project-source';

afterEach(() => vi.restoreAllMocks());

const draft = (id: string, groupId: string | null = null, keywords: string[] = []) => ({
  icons: [{ id, slug: id, displayName: '房子', mode: 'font', originalSvg: 'original',
    monochromeSvg: 'mono', groupId, keywords, updatedAt: 42 }], totalPages: 2,
}) as Awaited<ReturnType<typeof projectsApi.listIcons>>;

it('无关键词读取所有草稿页，筛选和清空只影响当前列表', async () => {
  const list = vi.spyOn(projectsApi, 'listIcons')
    .mockResolvedValueOnce(draft('home', 'g-nav', ['主页']))
    .mockResolvedValueOnce(draft('house', null, ['建筑']));
  const items: SourcePreview[] = [];
  await readSource('p', 'draft', () => true, rows => items.push(...rows));
  expect(list).toHaveBeenLastCalledWith('p', { page: 2, pageSize: 500 });
  expect(filterSource(items, ' HOME ')).toMatchObject([{ id: 'home', updatedAt: 42, svg: 'mono' }]);
  expect(filterSource(items, '')).toHaveLength(2);
  expect(filterSource(items, '房子')).toHaveLength(2);
  expect(filterSource(items, '建筑')).toMatchObject([{ id: 'house' }]);
  expect(filterSource(items, '', 'g-nav')).toMatchObject([{ id: 'home' }]);
  expect(filterSource(items, '', '__ungrouped__')).toMatchObject([{ id: 'house' }]);
});

it('版本只取指定快照，不回退读取草稿', async () => {
  const list = vi.spyOn(projectsApi, 'listIcons');
  const get = vi.spyOn(projectsApi, 'getRelease').mockResolvedValue({
    iconsTotalPages: 1,
    icons: [{ id: 'snapshot', draftIconId: 'original', slug: 'home', displayName: '首页',
      originalSvg: 'svg', mode: 'svg-only', groupName: '导航', keywords: [] }],
  } as unknown as Awaited<ReturnType<typeof projectsApi.getRelease>>);
  const append = vi.fn();
  await readSource('a', 'v2', () => true, append);
  expect(get).toHaveBeenCalledWith('a', 'v2', { page: 1, pageSize: 500 });
  expect(append.mock.calls[0]?.[0]).toMatchObject([{ id: 'snapshot', svg: 'svg', groupName: '导航' }]);
  expect(list).not.toHaveBeenCalled();
});

it('切换项目丢弃迟到的响应，权限拒绝不产生可选项', async () => {
  const list = vi.spyOn(projectsApi, 'listIcons').mockResolvedValueOnce(draft('old'))
    .mockRejectedValueOnce(new Error('禁止访问'));
  const append = vi.fn();
  let active = true;
  const pending = readSource('old', 'draft', () => active, append);
  active = false;
  await pending;
  expect(list).toHaveBeenCalledTimes(1);
  await expect(readSource('private', 'draft', () => true, append)).rejects.toThrow('禁止访问');
  expect(append).not.toHaveBeenCalled();
});
