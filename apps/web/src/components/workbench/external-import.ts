import type { ImportBatchItemInput, SourceIconItem } from '@rinova/shared';

import { buildSourceMeta, defaultDisplayNameForIcon, suggestSlugFromIconKey } from '../../utils/sources';

export function prepareExternal(items: SourceIconItem[], taken: Set<string>, groupId?: string) {
  return items.map((item): ImportBatchItemInput => {
    const base = suggestSlugFromIconKey(item.iconName || item.iconKey);
    let slug = base;
    for (let i = 2; taken.has(slug); i++) {
      const suffix = '-' + i;
      slug = base.slice(0, 64 - suffix.length).replace(/-$/, '') + suffix;
    }
    taken.add(slug);
    return {
      slug, groupId, svg: item.svg,
      displayName: defaultDisplayNameForIcon(item),
      sourceMeta: buildSourceMeta(item),
    };
  });
}
