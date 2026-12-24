import { AVATAR_CROP_SIZE, encodeCompressedAvatar } from './avatar-crop';

// 定稿 1536 × 1024，圆心并非等距。按短轴向内留出抗锯齿余量。
export const avatarPresets = [
  { name: '围巾狐', x: 219, y: 177 },
  { name: '铃铛猫', x: 585, y: 177 },
  { name: '斑点犬', x: 949, y: 178 },
  { name: '六角蝾螈', x: 1316, y: 178 },
  { name: '绿巾熊猫', x: 216, y: 516 },
  { name: '水手鹅', x: 583, y: 515 },
  { name: '柠檬发夹', x: 946, y: 518 },
  { name: '卷发圆镜', x: 1317, y: 518 },
  { name: '高发髻', x: 216, y: 856 },
  { name: '红毛线帽', x: 583, y: 856 },
  { name: '银发蓝镜', x: 946, y: 857 },
  { name: '紫色耳机', x: 1315, y: 857 },
] as const;

export type AvatarPreset = typeof avatarPresets[number];

export function drawPreset(canvas: HTMLCanvasElement, sheet: HTMLImageElement, preset: AvatarPreset) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法绘制头像');
  ctx.drawImage(sheet, preset.x - 161, preset.y - 161, 322, 322, 0, 0, canvas.width, canvas.height);
}

export async function presetFile(sheet: HTMLImageElement, preset: AvatarPreset) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = AVATAR_CROP_SIZE;
  drawPreset(canvas, sheet, preset);
  const { blob, mime } = await encodeCompressedAvatar((type, quality) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality)),
  );
  return new File([blob], mime === 'image/webp' ? 'avatar.webp' : 'avatar.jpg', { type: mime });
}
