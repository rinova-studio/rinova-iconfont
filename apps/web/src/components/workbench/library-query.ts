import { suggestSlugFromFileName, type IconSourceItem, type IconSourceMeta } from '@rinova/shared';

const concepts = [
  ['cart', 'trolley', 'basket', '购物车', '购物篮', '手推车'],
  ['settings', 'setting', 'gear', 'cog', '设置', '配置', '齿轮'],
  ['home', 'house', '首页', '主页', '房子'],
  ['search', 'magnifying-glass', 'zoom', '搜索', '查找', '放大镜'],
  ['user', 'person', 'account', '用户', '个人'],
  ['notification', 'bell', '通知', '铃铛', '提醒'],
  ['delete', 'trash', '删除', '垃圾桶'],
  ['heart', 'like', '爱心', '喜欢'],
  ['arrow-left', 'back', '返回', '后退'],
  ['umbrella', '雨伞'], ['traffic-light', '红绿灯'], ['wheelchair', '轮椅'],
  ['helmet', '安全帽'], ['cart-plus', '购物车加号'],
];

export function searchTerms(input: string, retainOriginal = false) {
  const text = input.trim();
  if (!/\p{Script=Han}/u.test(text)) return [text];
  const group = concepts.find(words => words.includes(text));
  const terms = group?.filter(word => /^[a-z]/.test(word)) ?? [suggestSlugFromFileName(text) || text];
  return [...new Set(retainOriginal ? [text, ...terms] : terms)];
}

export function sourceCount(source: Pick<IconSourceItem, 'id' | 'localSynced' | 'activeSnapshotVer' | 'iconCount'>, totals: Map<string, number>) {
  if (source.localSynced && source.activeSnapshotVer > 0) return source.iconCount;
  return totals.get(source.id) ?? (source.iconCount > 0 ? source.iconCount : undefined);
}

export function origin(kind: string, name: string, id: string) {
  return JSON.stringify([kind, kind === 'iconify' && id.includes(':') ? '' : name, id]);
}

export function projectKeys(source: Pick<IconSourceItem, 'kind' | 'code' | 'name' | 'config'>, metadata: IconSourceMeta[]) {
  const prefix = typeof source.config.prefix === 'string' ? source.config.prefix : source.code.replace(/^iconify:/, '');
  const keys = new Set<string>();
  for (const meta of metadata) {
    const id = meta.originalId;
    if (!id || meta.kind !== source.kind) continue;
    if (source.kind === 'iconify' && id.includes(':')) {
      if (id.startsWith(prefix + ':')) keys.add(id.slice(prefix.length + 1));
    } else if (source.name === meta.sourceName) {
      keys.add(source.config.prefix && id.startsWith(prefix + ':') ? id.slice(prefix.length + 1) : id);
    }
  }
  return [...keys];
}

export function queryScope<T extends Pick<IconSourceItem, 'id' | 'enabled'>>(sources: T[], filter: string) {
  return sources.filter(s => s.enabled && (filter === '__all__' || s.id === filter));
}
