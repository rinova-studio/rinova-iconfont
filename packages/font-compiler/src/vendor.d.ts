declare module 'svg2ttf' {
  interface Svg2TtfOptions {
    ts?: string | number;
    version?: string;
    id?: string;
    familyname?: string;
    fullname?: string;
    copyright?: string;
    description?: string;
    url?: string;
  }
  interface Svg2TtfResult {
    readonly length: number;
    readonly start?: number;
    readonly buffer: Uint8Array;
    toArray(): Uint8Array;
  }
  export default function svg2ttf(svgFont: string, options?: Svg2TtfOptions): Svg2TtfResult;
}

declare module 'ttf2woff' {
  interface Ttf2WoffOptions {
    metadata?: string;
  }
  export default function ttf2woff(ttf: Uint8Array, options?: Ttf2WoffOptions): Uint8Array;
}

declare module 'wawoff2' {
  const wawoff2: {
    compress(input: Uint8Array | Buffer): Promise<Uint8Array>;
    decompress(input: Uint8Array | Buffer): Promise<Uint8Array>;
  };
  export default wawoff2;
}
