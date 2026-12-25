import { expect, it, vi } from 'vitest';
import { avatarPresets, drawPreset, presetFile } from '@src/web/utils/avatar-presets';

it('12 个取景框按定稿顺序排列且互不重叠', () => {
  expect(avatarPresets).toHaveLength(12);
  expect(new Set(avatarPresets.map(p => p.name)).size).toBe(12);
  const drawImage = vi.fn();
  const canvas = { width: 160, height: 160, getContext: () => ({ drawImage }) };
  const sheet = {} as HTMLImageElement;
  for (const preset of avatarPresets) {
    drawPreset(canvas as unknown as HTMLCanvasElement, sheet, preset);
  }
  drawImage.mock.calls.forEach(([, x, y, w, h], i, calls) => {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(x + w).toBeLessThanOrEqual(1536);
    expect(y + h).toBeLessThanOrEqual(1024);
    if (i % 4) expect(x).toBeGreaterThanOrEqual(calls[i - 1]![1] + w);
    if (i >= 4) expect(y).toBeGreaterThanOrEqual(calls[i - 4]![2] + h);
  });
});

it('保存与预览使用相同区域，输出 512 像素的头像文件', async () => {
  const drawImage = vi.fn();
  const canvas = {
    getContext: () => ({ drawImage }),
    toBlob: (done: BlobCallback, type: string) => done(new Blob(['avatar'], { type })),
  };
  vi.stubGlobal('document', { createElement: () => canvas });
  try {
    const sheet = {} as HTMLImageElement;
    const file = await presetFile(sheet, avatarPresets[11]);
    expect(drawImage).toHaveBeenCalledWith(sheet, 1154, 696, 322, 322, 0, 0, 512, 512);
    expect(file.type).toBe('image/webp');
  } finally {
    vi.unstubAllGlobals();
  }
});
