import type { IconItem, ReleaseIconItem } from '@rinova/shared';
import { projectsApi } from '../../api/projects';

export interface SourcePreview {
  id: string;
  slug: string;
  displayName: string;
  svg: string;
  groupId?: string | null;
  groupName?: string | null;
  keywords?: string[];
  updatedAt?: number;
}

// 仅读取当前选中的范围。切换来源后丢弃迟到的响应，不再请求旧范围的后续页。
export async function readSource(
  projectId: string,
  scope: string,
  current: () => boolean,
  append: (icons: SourcePreview[]) => void,
) {
  let pages = 1;
  for (let page = 1; page <= pages && current(); page++) {
    const params = { page, pageSize: 500 };
    const data =
      scope === 'draft'
        ? await projectsApi.listIcons(projectId, params)
        : await projectsApi.getRelease(projectId, scope, params);
    if (!current()) return;
    pages = 'iconsTotalPages' in data ? data.iconsTotalPages : data.totalPages;
    append(
      data.icons.map((icon: IconItem | ReleaseIconItem) => ({
        id: icon.id,
        slug: icon.slug,
        displayName: icon.displayName,
        svg: icon.mode === 'font' && icon.monochromeSvg ? icon.monochromeSvg : icon.originalSvg,
        groupId: 'groupId' in icon ? icon.groupId : null,
        groupName: 'groupName' in icon ? icon.groupName : null,
        keywords: Array.isArray(icon.keywords) ? icon.keywords : [],
        updatedAt: 'updatedAt' in icon ? icon.updatedAt : undefined,
      })),
    );
  }
}

export function filterSource(
  icons: SourcePreview[],
  query: string,
  groupFilter = '__all__',
) {
  const q = query.trim().toLowerCase();
  return icons.filter((icon) => {
    if (groupFilter === '__ungrouped__') {
      if (icon.groupId || icon.groupName) {
        return false;
      }
    } else if (groupFilter && groupFilter !== '__all__') {
      const matchedGroup =
        icon.groupId === groupFilter || icon.groupName === groupFilter;
      if (!matchedGroup) {
        return false;
      }
    }
    if (!q) {
      return true;
    }
    return (
      icon.slug.toLowerCase().includes(q) ||
      icon.displayName.toLowerCase().includes(q) ||
      (icon.keywords ?? []).some((kw) => kw.toLowerCase().includes(q))
    );
  });
}
