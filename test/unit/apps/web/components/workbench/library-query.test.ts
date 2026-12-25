import { expect, it } from 'vitest';
import { origin, projectKeys, queryScope, searchTerms, sourceCount } from '@src/web/components/workbench/library-query';

const lib = { id: 'a', code: 'iconify:a', name: 'A', kind: 'iconify', config: { prefix: 'a' }, iconCount: 0, localSynced: false, activeSnapshotVer: 0 } as const;
it('中文关键词覆盖常用名称和别名，保留原文用于本地标签', () => {
  const fixtures = ['shopping-cart', 'settings', 'gear', 'house', 'search', 'magnifying-glass'];
  const matches = (query: string) => fixtures.filter(name => searchTerms(query).some(term => name.includes(term)));
  expect(matches('购物车')).toContain('shopping-cart');
  expect(matches('设置')).toEqual(['settings','gear']);
  expect(matches('首页')).toContain('house');
  expect(matches('查找')).toEqual(matches('搜索'));
  expect(matches('放大镜')).toEqual(['search','magnifying-glass']);
  expect(searchTerms('用户管理')[0]).toBe('user-management');
  expect(searchTerms('找不到的图标', true)[0]).toBe('找不到的图标');
  expect(searchTerms('')).toEqual(['']);
});
it('来源按项目元数据匹配，区分同名图标和不同前缀', () => {
  const meta = { kind: 'iconify' as const, sourceName: 'A', license: 'MIT' };
  expect(projectKeys(lib, ['a:home','b:home','a:home'].map(originalId => ({ ...meta, originalId })))).toEqual(['home']);
  expect(origin('iconify','A','a:home')).toBe(origin('iconify','新名称','a:home'));
  expect(origin('local_json','A','home')).not.toBe(origin('local_json','B','home'));
});
it('未知总数不以零替代，快照优先于在线目录', () => {
  expect(sourceCount(lib, new Map())).toBeUndefined();
  const totals = new Map([['a', 1010]]);
  expect(sourceCount(lib, totals)).toBe(1010);
  expect(sourceCount({ ...lib, localSynced: true, activeSnapshotVer: 1, iconCount: 904 }, totals)).toBe(904);
});

it('模拟启用库的交集，单库、跨库和清空搜索均不越界', () => {
  const sources = [
    { id: 'ep', enabled: true, icons: ['shopping-cart', 'setting', 'search', 'house'] },
    { id: 'lucide', enabled: true, icons: ['shopping-cart', 'settings', 'search', 'home'] },
    { id: 'hidden', enabled: false, icons: ['shopping-cart', 'settings', 'search', 'home'] },
  ];
  const find = (query: string, scope = '__all__') => queryScope(sources, scope)
    .flatMap(s => s.icons.filter(icon => searchTerms(query).some(t => icon.includes(t)))
      .map(icon => s.id + ':' + icon));
  expect(find('购物车')).toEqual(['ep:shopping-cart', 'lucide:shopping-cart']);
  expect(find('设置')).toEqual(['ep:setting', 'lucide:settings']);
  expect(find('首页')).toEqual(['ep:house', 'lucide:home']);
  expect(find('搜索', 'ep')).toEqual(['ep:search']);
  expect(find('查找')).toEqual(find('搜索'));
  expect(find('设置', 'hidden')).toEqual([]);
  expect(find('未知词')).toEqual([]);
  expect(find('', 'lucide')).toHaveLength(4);
});
