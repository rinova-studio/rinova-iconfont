import { expect, it } from 'vitest';
import { catalogAction, filterCatalog, orderCatalog, unjoinedLibraries } from '@src/web/components/workbench/iconify-catalog';

it('按名称或前缀搜索完整目录，包含尚未启用的图库', () => {
  const ant = { prefix: 'ant-design', name: 'Ant Design Icons' };
  const lucide = { prefix: 'lucide', name: 'Lucide' };
  const items = [...Array(40).fill(ant), lucide];
  expect(filterCatalog(items, ' LuCiDe ')).toEqual([lucide]);
  expect(filterCatalog([ant], 'antdesign')).toEqual([ant]);
  expect(filterCatalog([ant], 'design icons')).toEqual([ant]);
  expect(filterCatalog(items, '')).toEqual(items);
  expect(filterCatalog(items, 'missing')).toEqual([]);
});

it('已启用项优先直接选择，未启用项检查元数据', () => {
  const item = { enabled: true, sourceId: 'ep', canEnable: false };
  expect(catalogAction(item)).toBe('select');
  expect(catalogAction({ ...item, sourceId: null })).toBe('unavailable');
  expect(catalogAction({ ...item, enabled: false })).toBe('unavailable');
  expect(catalogAction({ ...item, enabled: false, canEnable: true })).toBe('enable');
});

it('优先并排展示三组常用图库，不改写原始目录', () => {
  const items = ['abc', 'ant-design', 'ep', 'lucide', 'xyz'].map(prefix => ({ prefix }));
  expect(orderCatalog(items).map(item => item.prefix)).toEqual(['lucide', 'ep', 'ant-design', 'abc', 'xyz']);
  expect(items[0]?.prefix).toBe('abc');
});

it('新增目录排除已启用和已停用的团队图库', () => {
  const items = [
    { sourceId: 'active', enabled: true },
    { sourceId: 'disabled', enabled: false },
    { sourceId: null, enabled: false },
  ];
  expect(unjoinedLibraries(items)).toEqual([items[2]]);
  expect(items).toHaveLength(3);
});
