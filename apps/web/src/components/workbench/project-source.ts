import type { IconItem, ReleaseIconItem } from '@rinova/shared';
import { projectsApi } from '../../api/projects';

export interface SourcePreview {
  id: string;
  slug: string;
  displayName: string;
  svg: string;
  updatedAt?: number;
}

// 仅读取当前选中的范围。切换来源后丢弃迟到的响应，不再请求旧范围的后续页。
export async function readSource(
  projectId: string, scope: string, current: () => boolean,
  append: (icons: SourcePreview[]) => void,
) {
  let pages = 1;
  for (let page = 1; page <= pages && current(); page++) {
    const params = { page, pageSize: 500 };
    const data = scope === 'draft'
      ? await projectsApi.listIcons(projectId, params)
      : await projectsApi.getRelease(projectId, scope, params);
    if (!current()) return;
    pages = 'iconsTotalPages' in data ? data.iconsTotalPages : data.totalPages;
    append(data.icons.map((icon: IconItem | ReleaseIconItem) => ({
      id: icon.id, slug: icon.slug, displayName: icon.displayName,
      svg: icon.mode === 'font' && icon.monochromeSvg ? icon.monochromeSvg : icon.originalSvg,
      updatedAt: 'updatedAt' in icon ? icon.updatedAt : undefined,
    })));
  }
}

export function filterSource(icons: SourcePreview[], query: string) {
  const q = query.trim().toLowerCase();
  return q ? icons.filter(i => i.slug.toLowerCase().includes(q) || i.displayName.toLowerCase().includes(q)) : icons;
}
