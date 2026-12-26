import { describe, expect, it } from 'vitest';
import { baseTune, dominantStroke, flipTune, iconTuneSchema, rotateTune, roundPath, sameTune, tuneSvg, type IconTune } from '@src/shared/icon-tune.js';

// 算法只处理净化后的 SVG，属性一律是双引号。与图形校验的配合见服务端的 icon-tune 测试。
const line = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><path d="M5 6h14v12H5z"/><path stroke-width="1" d="M8 9h8"/><path stroke-width="1" d="M8 12h8"/><path d="M7 16h6"/><circle cx="17" cy="16" r="1" fill="currentColor" stroke="none"/></svg>';
const solid = '<svg viewBox="0 0 24 24"><path fill="#2563EB" d="M4 5h16v14H4z"/><rect x="7" y="8" width="5" height="4" fill="#F97316"/></svg>';
const tune = (base: IconTune, change: Partial<IconTune>): IconTune => ({ ...base, ...change });

describe('手动微调算法', () => {
  it('不改参数时图形不变，边界由协议限制', () => {
    expect(tuneSvg(line, baseTune(line))).toBe(line);
    expect(baseTune(line)).toEqual({ stroke: 1.75, radius: 0, scale: 100, rotate: 0, flip: false });
    for (const change of [{ stroke: 1 }, { stroke: 2.7 }, { radius: 3.5 }, { scale: 84 }, { scale: 116 }, { rotate: 45 }]) {
      expect(iconTuneSchema.safeParse({ ...baseTune(line), ...change }).success).toBe(false);
    }
  });

  it('按比例调整所有线宽，保留粗细层次，不给纯填充部分加线', () => {
    const result = tuneSvg(line, tune(baseTune(line), { stroke: 2.1 }));
    const widths = [...result.matchAll(/stroke-width="([\d.]+)"/g)].map(m => Number(m[1]));
    expect(widths).toContain(2.1);
    expect(widths).toContain(1.2);
    expect(dominantStroke(result)).toBe(2.1);
    expect(result.match(/<circle[^>]*>/)?.[0]).toMatch(/stroke="none"/);
  });

  it('填充图形用同色描边加粗，调细不产生变化', () => {
    expect(dominantStroke(solid)).toBeUndefined();
    const bold = tuneSvg(solid, tune(baseTune(solid), { stroke: 2.25 }));
    expect(bold).toContain('stroke="#2563EB"');
    expect(bold).toContain('stroke="#F97316"');
    expect(bold).toContain('stroke-width="0.5"');
    expect(tuneSvg(solid, tune(baseTune(solid), { stroke: 1.2 }))).toBe(solid);
  });

  it('只在直线相接处倒圆角，短边最多占一半，曲线原样保留', () => {
    expect(roundPath('M0 0h10v10H0z', 2)).toBe('M2 0L8 0Q10 0 10 2L10 8Q10 10 8 10L2 10Q0 10 0 8L0 2Q0 0 2 0Z');
    expect(roundPath('M0 0h2v2', 3)).toBe('M0 0L1 0Q2 0 2 1L2 2');
    expect(roundPath('M0 0h5h5', 2)).toBe('M0 0L5 0L10 0');
    expect(roundPath('M2 2c1 0 2 1 2 2s1 2 2 2', 2)).toBe('M2 2C3 2 4 3 4 4C4 5 5 6 6 6');
    expect(roundPath('M2 2a4 4 0 014 4', 1)).toBe('M2 2A4 4 0 0 1 6 6');
    expect(roundPath('M2 2 X', 1)).toBe('M2 2 X');
  });

  it('矩形改圆角、多边形转成路径', () => {
    const svg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="4" y="4" width="6" height="6"/><polygon points="14 4 20 4 17 10"/><polyline points="4,14 10,14 10,20"/></svg>';
    const result = tuneSvg(svg, tune(baseTune(svg), { radius: 2 }));
    expect(result).toMatch(/<rect[^>]*rx="2"/);
    expect(result).not.toMatch(/<\/?poly/);
    expect(result).toContain('stroke-linejoin="round"');
  });

  it('成对书写的标签改名后仍然闭合', () => {
    const svg = '<svg viewBox="0 0 24 24"><polygon points="4 4 20 4 12 18"></polygon><path d="M2 20h4v2H2z"></path></svg>';
    const result = tuneSvg(svg, { ...baseTune(svg), radius: 1 });
    expect(result).toContain('</path><path');
    expect(result).not.toContain('polygon');
  });

  it('旋转后再翻转以当前看到的方向为准，连续操作能回到原样', () => {
    const base = baseTune(line);
    const turned = rotateTune(base);
    expect(turned.rotate).toBe(90);
    expect(flipTune(turned)).toMatchObject({ rotate: 270, flip: true });
    expect(sameTune(flipTune(flipTune(turned)), turned)).toBe(true);
    expect(sameTune([1, 2, 3, 4].reduce(rotateTune, base), base)).toBe(true);
    expect(tuneSvg(line, turned)).toContain('<g transform="matrix(');
  });
});
