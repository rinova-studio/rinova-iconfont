import type { AdminIconifyCatalogItem } from '@rinova/shared';

export function filterCatalog<T extends Pick<AdminIconifyCatalogItem, 'prefix' | 'name'>>(
  items: T[], query: string,
): T[] {
  const normalize = (text: string) => text.toLowerCase().replace(/[\s_-]+/g, '');
  const needle = normalize(query);
  return items.filter(item =>
    normalize(item.prefix).includes(needle) || normalize(item.name).includes(needle),
  );
}

export function catalogAction(item: Pick<AdminIconifyCatalogItem, 'enabled' | 'sourceId' | 'canEnable'>) {
  if (item.enabled) return item.sourceId ? 'select' : 'unavailable';
  return item.canEnable ? 'enable' : 'unavailable';
}

const priority = ['lucide', 'ep', 'ant-design', 'tabler', 'mdi', 'ph'];

export function orderCatalog<T extends Pick<AdminIconifyCatalogItem, 'prefix'>>(items: T[]) {
  const rank = ({ prefix }: T) => {
    const index = priority.indexOf(prefix);
    return index < 0 ? priority.length : index;
  };
  return [...items].sort((a, b) => rank(a) - rank(b));
}
