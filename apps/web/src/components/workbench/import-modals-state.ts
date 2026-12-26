import type { CopyAnalyzeItemResult, IconSourceItem } from '@rinova/shared';

export type AddIconModalKind = 'svg' | 'external' | 'cross' | 'custom';

export interface AddIconMenuItem {
  kind: AddIconModalKind | 'ai';
  label: string;
  icon: 'upload' | 'tiles' | 'folder' | 'archive' | 'sparkle';
  testId: string;
}

const ADD_ICON_MENU_ITEMS: readonly AddIconMenuItem[] = [
  { kind: 'svg', label: '导入 SVG', icon: 'upload', testId: 'add-menu-svg' },
  { kind: 'external', label: '外部图库', icon: 'tiles', testId: 'add-menu-external' },
  { kind: 'cross', label: '从其他项目导入', icon: 'folder', testId: 'add-menu-cross' },
  { kind: 'custom', label: '自定义图库', icon: 'archive', testId: 'add-menu-custom' },
];

// AI 创作进入整页工作区，不是弹窗，排在各导入来源之后。服务未启用时不列出。
export function addIconMenuItems(aiEnabled: boolean): readonly AddIconMenuItem[] {
  return aiEnabled
    ? [...ADD_ICON_MENU_ITEMS, { kind: 'ai', label: 'AI 创作', icon: 'sparkle', testId: 'add-menu-ai' }]
    : ADD_ICON_MENU_ITEMS;
}

export function pickSingleOrMulti(
  picked: string[],
  id: string,
  multi: boolean,
  max = 200,
): { next: string[]; limitReached: boolean } {
  const exists = picked.includes(id);
  if (!multi) {
    return {
      next: exists ? [] : [id],
      limitReached: false,
    };
  }
  if (exists) {
    return {
      next: picked.filter((item) => item !== id),
      limitReached: false,
    };
  }
  if (picked.length >= max) {
    return {
      next: picked,
      limitReached: true,
    };
  }
  return {
    next: [...picked, id],
    limitReached: false,
  };
}

export interface CrossSelectionResetState {
  pickedIds: string[];
  query: string;
  groupFilter: string;
  analysis: CopyAnalyzeItemResult[] | null;
  actions: Record<string, { action: 'copy' | 'rename' | 'skip'; slug: string }>;
  error: string;
}

export function createCleanCrossSelectionState(): CrossSelectionResetState {
  return {
    pickedIds: [],
    query: '',
    groupFilter: '__all__',
    analysis: null,
    actions: {},
    error: '',
  };
}

export function formatSourceReplicaStatus(
  source: Pick<
    IconSourceItem,
    'kind' | 'localSynced' | 'activeSnapshotVer' | 'lastSyncStatus'
  >,
  syncing = false,
  offlineMode = false,
): string {
  if (syncing || source.lastSyncStatus === 'syncing') {
    return '同步中…';
  }
  if (source.kind === 'local_json' || source.kind === 'local_zip') {
    return '本地图库';
  }
  if (source.lastSyncStatus === 'failed') {
    if (source.localSynced && source.activeSnapshotVer > 0) {
      return `更新失败 · 保留第 ${source.activeSnapshotVer} 版副本`;
    }
    return '同步失败';
  }
  if (source.localSynced && source.activeSnapshotVer > 0) {
    return `已同步 · 第 ${source.activeSnapshotVer} 版`;
  }
  if (offlineMode) {
    return '未同步 · 离线不可用';
  }
  return '在线可用 · 未同步';
}
