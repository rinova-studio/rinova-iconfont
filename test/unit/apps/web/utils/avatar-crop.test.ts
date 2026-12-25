import { describe, expect, it } from 'vitest';
import {
  clampCropViewport,
  encodeCompressedAvatar,
  evaluatePasswordStrength,
  generateInitialPassword,
  isAcceptedAvatarMime,
  nudgeCropByKey,
  resolveAvatarUrl,
} from '@src/web/utils/avatar-crop';

describe('avatar-crop & account form helpers', () => {
  it('仅校验 PNG / JPEG / WebP 类型，不设原图文件字节门槛', () => {
    expect(isAcceptedAvatarMime('image/png')).toBe(true);
    expect(isAcceptedAvatarMime('image/jpeg')).toBe(true);
    expect(isAcceptedAvatarMime('image/webp')).toBe(true);
    expect(isAcceptedAvatarMime('image/gif')).toBe(false);
    expect(isAcceptedAvatarMime('image/svg+xml')).toBe(false);
    expect(resolveAvatarUrl(null)).toBeNull();
    expect(resolveAvatarUrl('')).toBeNull();
    expect(resolveAvatarUrl('avatars/u1-abc123.webp')).toBe('/api/avatars/u1-abc123.webp');
    expect(resolveAvatarUrl('avatars/u1-abc123.webp', 3)).toBe('/api/avatars/u1-abc123.webp?v=3');
  });

  it('裁剪框缩放限制在 1–4 倍且平移与方向键微调不会越出原图边界', () => {
    const base = clampCropViewport(1600, 1000, 0, 2000, 0.4);
    expect(base.zoom).toBe(1);
    expect(base.size).toBe(1000);
    expect(base.sx).toBe(0);
    expect(base.sy).toBe(0);

    const zoomed = clampCropViewport(1600, 1000, 800, 500, 2);
    expect(zoomed.size).toBe(500);
    expect(zoomed.sx).toBe(550);
    expect(zoomed.sy).toBe(250);

    const nudged = nudgeCropByKey({ x: 800, y: 500, zoom: 2 }, 1600, 1000, 'ArrowLeft');
    expect(nudged).not.toBeNull();
    expect(nudged!.x).toBe(810);
    expect(nudgeCropByKey({ x: 800, y: 500, zoom: 2 }, 1600, 1000, 'Enter')).toBeNull();
  });

  it('按 0.92 -> 0.8 -> 0.65 -> 0.45 逐级压缩至 <= 1,000,000 字节，仍超限时拒绝上传', async () => {
    const tried: number[] = [];
    const result = await encodeCompressedAvatar(async (mime, quality) => {
      tried.push(quality);
      const size = quality > 0.7 ? 1_450_000 : 620_000;
      return new Blob([new Uint8Array(size)], { type: mime });
    });
    expect(tried).toEqual([0.92, 0.8, 0.65]);
    expect(result.quality).toBe(0.65);
    expect(result.blob.size).toBe(620_000);

    await expect(
      encodeCompressedAvatar(
        async (mime) => new Blob([new Uint8Array(1_200_000)], { type: mime }),
      ),
    ).rejects.toThrow('1 MB');
  });

  it('密码强度分段与初始密码生成器产出合规口令（下限对齐 6 位）', () => {
    expect(evaluatePasswordStrength('')).toEqual({
      score: 0,
      label: '至少 6 位，建议混合字母、数字与符号',
    });
    expect(evaluatePasswordStrength('short')).toEqual({
      score: 1,
      label: '长度不足：还差 1 位',
    });
    expect(evaluatePasswordStrength('abcdef').score).toBe(2);
    expect(evaluatePasswordStrength('abc123').score).toBe(3);
    expect(evaluatePasswordStrength('Abc123!@').score).toBe(4);
    expect(evaluatePasswordStrength('abc1234567').score).toBe(4);

    const generated = generateInitialPassword();
    expect(generated).toMatch(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
  });
});
