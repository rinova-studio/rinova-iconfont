export interface SvgZipInputItem {
  slug: string;
  svg: string;
}

function makeCrcTable(): Uint32Array {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
}

const CRC_TABLE = makeCrcTable();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function u16(n: number): [number, number] {
  return [n & 0xff, (n >>> 8) & 0xff];
}

function u32(n: number): [number, number, number, number] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

function sanitizeSlugFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'icon';
}

export function buildSvgBundleZipBytes(items: SvgZipInputItem[]): Uint8Array {
  const encoder = new TextEncoder();
  const seenNames = new Set<string>();
  const files: Array<{ path: string; bytes: Uint8Array }> = [];

  for (const item of items) {
    const base = sanitizeSlugFilename(item.slug);
    let candidate = base;
    let suffix = 2;
    while (seenNames.has(candidate)) {
      candidate = `${base}-${suffix}`;
      suffix += 1;
    }
    seenNames.add(candidate);
    files.push({
      path: `svg/${candidate}.svg`,
      bytes: encoder.encode(item.svg),
    });
  }

  const localChunks: number[] = [];
  const centralChunks: number[] = [];

  for (const file of files) {
    const nameBytes = encoder.encode(file.path);
    const sum = crc32(file.bytes);
    const offset = localChunks.length;
    const commonHeader = [
      20, 0, // version needed
      0, 8,  // UTF-8 flag
      0, 0,  // store method
      0, 0, 33, 0, // time/date
      ...u32(sum),
      ...u32(file.bytes.length),
      ...u32(file.bytes.length),
      ...u16(nameBytes.length),
      0, 0, // extra len
    ];

    localChunks.push(0x50, 0x4b, 0x03, 0x04, ...commonHeader);
    for (const b of nameBytes) localChunks.push(b);
    for (const b of file.bytes) localChunks.push(b);

    centralChunks.push(
      0x50, 0x4b, 0x01, 0x02,
      20, 0, // version made by
      ...commonHeader,
      0, 0, // comment len
      0, 0, // disk number
      0, 0, // internal attr
      0, 0, 0, 0, // external attr
      ...u32(offset),
    );
    for (const b of nameBytes) centralChunks.push(b);
  }

  const endRecord = [
    0x50, 0x4b, 0x05, 0x06,
    0, 0, 0, 0,
    ...u16(files.length),
    ...u16(files.length),
    ...u32(centralChunks.length),
    ...u32(localChunks.length),
    0, 0,
  ];

  const out = new Uint8Array(localChunks.length + centralChunks.length + endRecord.length);
  out.set(localChunks, 0);
  out.set(centralChunks, localChunks.length);
  out.set(endRecord, localChunks.length + centralChunks.length);
  return out;
}

export function buildSvgBundleZipBlob(items: SvgZipInputItem[]): Blob {
  const bytes = buildSvgBundleZipBytes(items);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
}
