import { describe, expect, it } from 'vitest';
import { avatarContentType, detectAvatarType, isSafeAvatarFilename } from '@src/server/modules/users/avatar.js';

describe('detectAvatarType', () => {
  it('detects PNG, JPEG and WebP by magic bytes', () => {
    expect(detectAvatarType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBe('png');
    expect(detectAvatarType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBe('jpg');
    const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(2)]);
    expect(detectAvatarType(webp)).toBe('webp');
  });

  it('rejects SVG, text and truncated signatures', () => {
    expect(detectAvatarType(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(detectAvatarType(Buffer.from('plain text'))).toBeNull();
    expect(detectAvatarType(Buffer.from([0x89, 0x50, 0x4e]))).toBeNull();
    expect(detectAvatarType(Buffer.from([0xff, 0xd8]))).toBeNull();
    expect(detectAvatarType(Buffer.from('RIFF1234WAVE'))).toBeNull();
    expect(detectAvatarType(Buffer.alloc(0))).toBeNull();
  });
});

describe('avatar filename helpers', () => {
  it('accepts generated avatar filenames only', () => {
    expect(isSafeAvatarFilename('01MA1Z7TVA2K8R5ZS57QYHSVK0-0123456789abcdef.png')).toBe(true);
    expect(isSafeAvatarFilename('../secret.png')).toBe(false);
    expect(isSafeAvatarFilename('avatar.svg')).toBe(false);
    expect(isSafeAvatarFilename('a/b.png')).toBe(false);
  });

  it('maps extensions to content types', () => {
    expect(avatarContentType('a.png')).toBe('image/png');
    expect(avatarContentType('a.jpg')).toBe('image/jpeg');
    expect(avatarContentType('a.webp')).toBe('image/webp');
    expect(avatarContentType('a.gif')).toBeNull();
  });
});
