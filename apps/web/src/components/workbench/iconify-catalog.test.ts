import { expect, it } from 'vitest';
import { catalogAction, filterCatalog } from './iconify-catalog';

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
