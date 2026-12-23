import { AVATAR_UPLOAD_MAX_BYTES } from '@rinova/shared';

export type AvatarExtension = 'png' | 'jpg' | 'webp';

export const AVATAR_MAX_BYTES = AVATAR_UPLOAD_MAX_BYTES;

const AVATAR_FILENAME_PATTERN = /^[A-Za-z0-9_-]+\.(png|jpg|webp)$/;

export const AVATAR_CONTENT_TYPES: Record<AvatarExtension, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

export function detectAvatarType(buffer: Buffer): AvatarExtension | null {
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export function isSafeAvatarFilename(filename: string): boolean {
  return AVATAR_FILENAME_PATTERN.test(filename);
}

export function avatarContentType(filename: string): string | null {
  const extension = filename.split('.').pop();
  if (extension === 'png' || extension === 'jpg' || extension === 'webp') {
    return AVATAR_CONTENT_TYPES[extension];
  }
  return null;
}
