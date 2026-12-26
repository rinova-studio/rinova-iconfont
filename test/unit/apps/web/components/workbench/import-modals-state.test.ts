import { describe, expect, it } from 'vitest';
import {
  addIconMenuItems,
  createCleanCrossSelectionState,
  formatSourceReplicaStatus,
  pickSingleOrMulti,
} from '@src/web/components/workbench/import-modals-state';

describe('import-modals-state', () => {
  it('添加图标菜单依次列出四个导入来源，AI 创作排在最后', () => {
    expect(addIconMenuItems(true).map(({ kind, label }) => [kind, label])).toEqual([
      ['svg', '导入 SVG'],
      ['external', '外部图库'],
      ['cross', '从其他项目导入'],
      ['custom', '自定义图库'],
      ['ai', 'AI 创作'],
    ]);
  });

  it('AI 服务未启用时菜单只有四个导入来源', () => {
    expect(addIconMenuItems(false).map((item) => item.kind)).toEqual(['svg', 'external', 'cross', 'custom']);
  });

  it('默认单选模式点击切换单项，再次点击取消；多选模式累加并遵守上限', () => {
    expect(pickSingleOrMulti([], 'a', false)).toEqual({ next: ['a'], limitReached: false });
    expect(pickSingleOrMulti(['a'], 'b', false)).toEqual({ next: ['b'], limitReached: false });
    expect(pickSingleOrMulti(['b'], 'b', false)).toEqual({ next: [], limitReached: false });

    expect(pickSingleOrMulti(['a'], 'b', true)).toEqual({ next: ['a', 'b'], limitReached: false });
    expect(pickSingleOrMulti(['a', 'b'], 'a', true)).toEqual({ next: ['b'], limitReached: false });
    expect(pickSingleOrMulti(['a', 'b'], 'c', true, 2)).toEqual({
      next: ['a', 'b'],
      limitReached: true,
    });
  });

  it('跨项目切换来源或版本时彻底清空失效选区、关键词、分组筛选与预检结果', () => {
    const clean = createCleanCrossSelectionState();
    expect(clean).toEqual({
      pickedIds: [],
      query: '',
      groupFilter: '__all__',
      analysis: null,
      actions: {},
      error: '',
    });
  });

  it('服务器副本状态准确区分首次失败、更新失败保留旧版、已同步与本地图库', () => {
    expect(
      formatSourceReplicaStatus({
        kind: 'iconify',
        localSynced: false,
        activeSnapshotVer: 0,
        lastSyncStatus: 'failed',
      }),
    ).toBe('同步失败');

    expect(
      formatSourceReplicaStatus({
        kind: 'iconify',
        localSynced: true,
        activeSnapshotVer: 2,
        lastSyncStatus: 'failed',
      }),
    ).toBe('更新失败 · 保留第 2 版副本');

    expect(
      formatSourceReplicaStatus({
        kind: 'iconify',
        localSynced: true,
        activeSnapshotVer: 2,
        lastSyncStatus: 'success',
      }),
    ).toBe('已同步 · 第 2 版');

    expect(
      formatSourceReplicaStatus(
        {
          kind: 'iconify',
          localSynced: false,
          activeSnapshotVer: 0,
          lastSyncStatus: 'idle',
        },
        false,
        true,
      ),
    ).toBe('未同步 · 离线不可用');

    expect(
      formatSourceReplicaStatus({
        kind: 'local_zip',
        localSynced: true,
        activeSnapshotVer: 1,
        lastSyncStatus: 'success',
      }),
    ).toBe('本地图库');
  });
});
