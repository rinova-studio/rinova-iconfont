import { AVATAR_UPLOAD_MAX_BYTES } from '@rinova/shared';

export const AVATAR_ACCEPTED_MIMES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export const AVATAR_CROP_SIZE = 512;
export const AVATAR_PREVIEW_SIZE = 96;
export const AVATAR_ZOOM_MIN = 1;
export const AVATAR_ZOOM_MAX = 4;
export const AVATAR_WEBP_QUALITIES = [0.92, 0.8, 0.65, 0.45] as const;
export const AVATAR_JPEG_FALLBACK_QUALITIES = [0.9, 0.78, 0.62, 0.45] as const;

export interface CropViewport {
  x: number;
  y: number;
  zoom: number;
  size: number;
  sx: number;
  sy: number;
}

export function isAcceptedAvatarMime(mime: string): boolean {
  return (AVATAR_ACCEPTED_MIMES as readonly string[]).includes(mime);
}

export function resolveAvatarUrl(
  avatarPath: string | null | undefined,
  version = 0,
): string | null {
  if (!avatarPath) {
    return null;
  }
  const filename = avatarPath.split('/').pop()?.trim();
  if (!filename) {
    return null;
  }
  const suffix = version > 0 ? `?v=${version}` : '';
  return `/api/avatars/${encodeURIComponent(filename)}${suffix}`;
}

export function clampCropViewport(
  imgWidth: number,
  imgHeight: number,
  centerX: number,
  centerY: number,
  rawZoom: number,
): CropViewport {
  const safeW = Math.max(1, imgWidth);
  const safeH = Math.max(1, imgHeight);
  const zoom = Math.min(AVATAR_ZOOM_MAX, Math.max(AVATAR_ZOOM_MIN, rawZoom || 1));
  const size = Math.min(safeW, safeH) / zoom;
  const half = size / 2;
  const x = Math.min(safeW - half, Math.max(half, centerX));
  const y = Math.min(safeH - half, Math.max(half, centerY));
  return {
    x,
    y,
    zoom,
    size,
    sx: x - half,
    sy: y - half,
  };
}

export function nudgeCropByKey(
  state: { x: number; y: number; zoom: number },
  imgWidth: number,
  imgHeight: number,
  key: string,
): CropViewport | null {
  if (
    key !== 'ArrowLeft' &&
    key !== 'ArrowRight' &&
    key !== 'ArrowUp' &&
    key !== 'ArrowDown'
  ) {
    return null;
  }
  const current = clampCropViewport(imgWidth, imgHeight, state.x, state.y, state.zoom);
  const step = current.size / 50;
  const dx = key === 'ArrowLeft' ? step : key === 'ArrowRight' ? -step : 0;
  const dy = key === 'ArrowUp' ? step : key === 'ArrowDown' ? -step : 0;
  return clampCropViewport(imgWidth, imgHeight, current.x + dx, current.y + dy, current.zoom);
}

export async function encodeCompressedAvatar(
  encodeAt: (mime: string, quality: number) => Promise<Blob | null>,
  maxBytes = AVATAR_UPLOAD_MAX_BYTES,
): Promise<{ blob: Blob; quality: number; mime: string }> {
  let webpSupported = false;

  for (const quality of AVATAR_WEBP_QUALITIES) {
    const blob = await encodeAt('image/webp', quality);
    if (!blob || blob.size <= 0) {
      continue;
    }
    if (blob.type === 'image/webp') {
      webpSupported = true;
      if (blob.size <= maxBytes) {
        return { blob, quality, mime: 'image/webp' };
      }
    }
  }

  if (!webpSupported) {
    for (const quality of AVATAR_JPEG_FALLBACK_QUALITIES) {
      const blob = await encodeAt('image/jpeg', quality);
      if (blob && blob.size > 0 && blob.size <= maxBytes) {
        return { blob, quality, mime: blob.type || 'image/jpeg' };
      }
    }
  }

  throw new Error('压缩后仍超过 1 MB 或浏览器无法编码，未更新头像。请调整裁剪范围或更换图片。');
}

export function evaluatePasswordStrength(password: string): {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
} {
  if (!password) {
    return { score: 0, label: '至少 6 位，建议混合字母、数字与符号' };
  }
  if (password.length < 6) {
    return { score: 1, label: `长度不足：还差 ${6 - password.length} 位` };
  }
  let score = 2;
  if (/[a-z]/i.test(password) && /\d/.test(password)) {
    score += 1;
  }
  if (password.length >= 10 || /[^a-z0-9]/i.test(password)) {
    score += 1;
  }
  const clamped = Math.min(4, score) as 2 | 3 | 4;
  const map: Record<2 | 3 | 4, string> = {
    2: '强度：一般',
    3: '强度：较强',
    4: '强度：强',
  };
  return { score: clamped, label: map[clamped] };
}

export function generateInitialPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(12);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 12; i += 1) {
      bytes[i] = Math.floor(Math.random() * alphabet.length);
    }
  }
  let chars = '';
  for (let i = 0; i < 12; i += 1) {
    chars += alphabet[bytes[i]! % alphabet.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}
