import { describe, expect, it } from 'vitest';
import { collectBottomToolbarObstacles, computeToastBottomOffset } from '@src/web/components/base/toast-position';

describe('computeToastBottomOffset', () => {
  it('stays at the default 20px bottom-right corner when no bottom toolbar overlaps', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [],
    });
    expect(bottom).toBe(20);
  });

  it('ignores obstacles on the left side of the screen that do not overlap the bottom-right toast', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [{ left: 0, right: 380, top: 760, bottom: 900 }],
    });
    expect(bottom).toBe(20);
  });

  it('lifts above a floating multi-select bottom dock', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [{ left: 260, right: 1180, top: 820, bottom: 880 }],
    });
    expect(bottom).toBe(92);
  });

  it('lifts above a tall modal footer on desktop instead of jumping to the top', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [{ left: 160, right: 1280, top: 785, bottom: 846 }],
    });
    expect(bottom).toBe(127);
  });

  it('stays at 20px when a compact centered modal footer sits well above the bottom-right corner', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [{ left: 430, right: 1010, top: 550, bottom: 611 }],
    });
    expect(bottom).toBe(20);
  });

  it('lifts above stacked AI desktop bottom toolbars while staying in the bottom-right zone', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [
        { left: 380, right: 1440, top: 832, bottom: 900 },
        { left: 380, right: 1440, top: 780, bottom: 832 },
      ],
    });
    expect(bottom).toBe(132);
  });

  it('lifts above the mobile fixed AI composer and mobile bottom-sheet modal footer', () => {
    const aiMobileBottom = computeToastBottomOffset({
      viewportWidth: 390,
      viewportHeight: 844,
      toastHeight: 52,
      obstacles: [{ left: 0, right: 390, top: 724, bottom: 844 }],
    });
    expect(aiMobileBottom).toBe(132);

    const modalMobileBottom = computeToastBottomOffset({
      viewportWidth: 390,
      viewportHeight: 844,
      toastHeight: 52,
      obstacles: [{ left: 0, right: 390, top: 783, bottom: 844 }],
    });
    expect(modalMobileBottom).toBe(73);
  });

  it('caps lift height so toast always remains in the bottom-right region', () => {
    const bottom = computeToastBottomOffset({
      viewportWidth: 1440,
      viewportHeight: 900,
      toastHeight: 48,
      obstacles: [{ left: 200, right: 1420, top: 200, bottom: 900 }],
    });
    expect(bottom).toBe(360);
  });
});

describe('collectBottomToolbarObstacles', () => {
  const rect = { left: 260, right: 1080, top: 780, bottom: 900, width: 820, height: 120 };
  // 只按选择器取元素，用最小的文档替身即可核对。
  function page(present: string[], masks: unknown[] = []) {
    const asked: string[] = [];
    const doc = {
      querySelectorAll(selector: string) {
        if (selector === '.modal-mask') return masks;
        const list = selector.split(', ');
        asked.push(...list);
        return list.filter(item => present.includes(item)).map(() => ({ getBoundingClientRect: () => rect }));
      },
    } as unknown as Document;
    return { doc, asked };
  }

  it('避让 AI 创作底部的待入草稿、对比、标尺、输入框和详情主按钮，宽窄屏一致', () => {
    const bars = ['.draft-tray-bar', '.tl-compare-drawer', '.inline-ruler-dock', '.composer-box', '.insp-footer']
      .map(bar => '.ai-workspace ' + bar);
    for (const width of [1440, 390]) {
      const { doc, asked } = page(bars);
      expect(collectBottomToolbarObstacles(doc, width)).toHaveLength(bars.length);
      expect(asked).toEqual(expect.arrayContaining(bars));
      // 已移除的旧选图栏不再查询。
      expect(asked.join()).not.toMatch(/pick-tools|choices/);
    }
  });

  it('独立图标编辑器按宽窄屏避让各自的底栏，弹窗打开时只避让弹窗底部', () => {
    expect(collectBottomToolbarObstacles(page(['.studio .samples', '.studio .bottom']).doc, 1440)).toHaveLength(2);
    expect(collectBottomToolbarObstacles(page(['.studio .composer']).doc, 390)).toHaveLength(1);
    expect(collectBottomToolbarObstacles(page(['.studio .composer']).doc, 1440)).toHaveLength(0);
    const mask = { querySelectorAll: () => [{ getBoundingClientRect: () => rect }] };
    const { doc, asked } = page(['.ai-workspace .composer-box'], [mask]);
    expect(collectBottomToolbarObstacles(doc, 1440)).toHaveLength(1);
    expect(asked).toEqual([]);
  });
});
