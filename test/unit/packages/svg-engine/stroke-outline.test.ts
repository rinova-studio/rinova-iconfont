import { describe, expect, it } from 'vitest';
import { SvgEngineError } from '@src/svg-engine/errors.js';
import { initStrokeOutline, outlineStrokes, outlineWithEngine } from '@src/svg-engine/stroke-outline.js';

function pathDataList(svg: string): string[] {
  return Array.from(svg.matchAll(/<path[^>]*\sd="([^"]*)"/g), (match) => match[1]!);
}

function pathNumbers(svg: string): number[] {
  return pathDataList(svg)
    .join(' ')
    .match(/-?(?:\d+\.?\d*|\.\d+)/g)!
    .map(Number);
}

describe('outlineStrokes', () => {
  it('converts all basic shapes to absolute path elements', async () => {
    const svg =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M2 2h4v4H2z"/><circle cx="12" cy="6" r="3"/><ellipse cx="18" cy="6" rx="3" ry="2"/>' +
      '<rect x="2" y="12" width="6" height="6" rx="2"/><line x1="10" y1="12" x2="16" y2="16"/>' +
      '<polyline points="2,20 5,22 8,20"/><polygon points="12,20 15,22 12,23"/></svg>';
    const output = await outlineStrokes(svg);

    expect(output).toContain('viewBox="0 0 24 24"');
    expect(output).not.toMatch(/<(circle|ellipse|rect|line|polyline|polygon)\b/);
    const paths = pathDataList(output);
    expect(paths).toHaveLength(7);
    for (const d of paths) {
      expect(d.startsWith('M ')).toBe(true);
      expect(d).not.toMatch(/[a-z]/);
    }
  });

  it('preserves round vs butt line caps and stroke width', async () => {
    const makeLine = (cap: string) =>
      `<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="4" stroke-linecap="${cap}"><line x1="4" y1="12" x2="20" y2="12"/></svg>`;

    const roundNumbers = pathNumbers(await outlineStrokes(makeLine('round')));
    expect(Math.min(...roundNumbers)).toBeCloseTo(2);
    expect(Math.max(...roundNumbers)).toBeCloseTo(22);
    expect(roundNumbers).toContain(10);
    expect(roundNumbers).toContain(14);

    const buttNumbers = pathNumbers(await outlineStrokes(makeLine('butt')));
    expect(Math.min(...buttNumbers)).toBeCloseTo(4);
    expect(Math.max(...buttNumbers)).toBeCloseTo(20);
  });

  it('preserves miter, bevel and round joins with distinct outlines', async () => {
    const makeJoin = (join: string) =>
      `<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="3" stroke-linecap="butt" stroke-linejoin="${join}" stroke-miterlimit="10"><polyline points="4,20 12,4 20,20"/></svg>`;
    const miter = await outlineStrokes(makeJoin('miter'));
    const bevel = await outlineStrokes(makeJoin('bevel'));
    const round = await outlineStrokes(makeJoin('round'));

    expect(miter).not.toBe(bevel);
    expect(bevel).not.toBe(round);
    expect(miter).not.toBe(round);
    for (const output of [miter, bevel, round]) {
      expect(pathDataList(output)).toHaveLength(1);
    }
  });

  it('keeps compound holes as separate contours filled with nonzero rule', async () => {
    const compound = await outlineStrokes(
      '<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="butt" stroke-linejoin="miter"><path d="M4 4 H20 V20 H4 Z M8 8 V16 H16 V8 Z"/></svg>',
    );
    const compoundD = pathDataList(compound)[0]!;
    expect((compoundD.match(/M /g) ?? []).length).toBe(4);
    expect(compound).not.toContain('fill-rule="evenodd"');

    const ring = await outlineStrokes(
      '<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>',
    );
    const ringD = pathDataList(ring)[0]!;
    expect((ringD.match(/M /g) ?? []).length).toBe(2);
  });

  it('preserves filled paths, fill colors and evenodd fill rules', async () => {
    const output = await outlineStrokes(
      '<svg viewBox="0 0 24 24"><path d="M2 2h8v8H2z" fill="#FF0000" fill-rule="evenodd" stroke="none"/>' +
        '<path d="M12 12h8v8h-8z" fill="none" stroke="#00FF00" stroke-width="2"/></svg>',
    );
    const paths = Array.from(output.matchAll(/<path[^>]*\/>/g), (match) => match[0]);
    expect(paths).toHaveLength(2);
    expect(paths[0]).toContain('fill="#ff0000"');
    expect(paths[0]).toContain('fill-rule="evenodd"');
    expect(paths[1]).toContain('fill="#00ff00"');
  });

  it('applies group transforms and scales stroke width', async () => {
    const translated = await outlineStrokes(
      '<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="butt"><g transform="translate(2 0)"><line x1="2" y1="12" x2="10" y2="12"/></g></svg>',
    );
    const translatedNumbers = pathNumbers(translated);
    expect(Math.min(...translatedNumbers)).toBeCloseTo(4);
    expect(Math.max(...translatedNumbers)).toBeCloseTo(13);

    const scaled = await outlineStrokes(
      '<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2" stroke-linecap="butt"><line transform="scale(2)" x1="2" y1="12" x2="10" y2="12"/></svg>',
    );
    const scaledNumbers = pathNumbers(scaled);
    expect(Math.min(...scaledNumbers)).toBeCloseTo(4);
    expect(Math.max(...scaledNumbers)).toBeCloseTo(26);
    expect(scaledNumbers).toContain(22);
    expect(scaledNumbers).toContain(26);
  });

  it('expands internal use references with inherited styles', async () => {
    const output = await outlineStrokes(
      '<svg viewBox="0 0 24 24"><defs><path id="p" d="M4 12 H20"/></defs>' +
        '<use href="#p" fill="none" stroke="#000" stroke-width="2" stroke-linecap="square"/></svg>',
    );
    const paths = pathDataList(output);
    expect(paths).toHaveLength(1);
    expect(paths[0]).toMatch(/^M /);
    expect(output).toContain('fill="#000000"');
  });

  it('rejects invalid or non-paintable input', async () => {
    await expect(outlineStrokes('')).rejects.toMatchObject({
      code: 'SVG_PARSE_ERROR',
    });
    await expect(outlineStrokes('<g/>')).rejects.toBeInstanceOf(SvgEngineError);
    await expect(
      outlineStrokes('<svg viewBox="0 0 24 24"><path d="M1 1h2" fill="none" stroke="none"/></svg>'),
    ).rejects.toThrow('SVG 不包含可轮廓化的可视图形');
  });

  it('strict mode supports multicolor fills, strokes, opacity and internal gradients while rejecting external urls', async () => {
    const engine = await initStrokeOutline();
    const multicolor =
      '<svg viewBox="0 0 24 24" fill="none">' +
      '<defs><linearGradient id="sun-g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#F97316"/><stop offset="100%" stop-color="#FACC15"/></linearGradient></defs>' +
      '<circle cx="12" cy="12" r="5" fill="url(#sun-g)" fill-opacity="0.85"/>' +
      '<path d="M12 2v3M12 19v3" stroke="#2563EB" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>';
    const strictOutput = outlineWithEngine(multicolor, engine, true);
    expect(strictOutput).toContain('fill="url(#sun-g)"');
    expect(strictOutput).toContain('fill-opacity="0.85"');
    expect(strictOutput).toContain('fill="#2563eb"');

    expect(() =>
      outlineWithEngine(
        '<svg viewBox="0 0 24 24"><rect x="2" y="2" width="10" height="10" fill="url(https://evil.invalid/#g)"/></svg>',
        engine,
        true,
      ),
    ).toThrow();
  });
});

it.each([
  ['<clipPath id="x"/>', 'outline_element', undefined],
  ['<circle r="1px"/>', 'outline_dimension', 'r'],
  ['<path transform="scale(1 2)" d="M1 2L4 5"/>', 'outline_transform', 'transform'],
  ['<path style="stroke-dasharray:1 2" d="M1 2L4 5"/>', 'outline_style', 'style'],
  ['<path fill="url(https://example.invalid)" d="M1 2L4 5"/>', 'outline_reference', 'fill'],
] as const)('严格轮廓校验定位到嵌套元素，不归为描边失败 %s', async (shape, rule, attribute) => {
  const engine = await initStrokeOutline();
  expect(() => outlineWithEngine('<svg viewBox="0 0 24 24"><g>' + shape + '</g></svg>', engine, true))
    .toThrow(expect.objectContaining({ rule, element: 2, attribute }));
});

it('仅实际描边错误标为 outline_stroke，提供变换后线宽，不携带引擎异常正文', async () => {
  const engine = await initStrokeOutline();
  const broken = Object.create(engine) as typeof engine;
  broken.buildOutline = () => { throw new Error('PRIVATE'); };
  const line = '<svg viewBox="0 0 24 24"><path d="M2 2L5 5" stroke="black" transform="scale(2)" stroke-width="1.5"/></svg>';
  expect(() => outlineWithEngine(line, broken, true)).toThrow(expect.objectContaining({
    rule: 'outline_stroke', tag: 'path', element: 1, actual: 3, message: '描边转轮廓失败',
  }));
});
