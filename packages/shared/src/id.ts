const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TIME_LEN = 10;
const RANDOM_LEN = 16;

function encodeTime(time: number): string {
  let remaining = Math.floor(time);
  let out = '';
  for (let i = 0; i < TIME_LEN; i += 1) {
    const mod = remaining % 32;
    out = ENCODING[mod]! + out;
    remaining = Math.floor(remaining / 32);
  }
  return out;
}

function encodeRandom(): string {
  const bytes = new Uint8Array(10);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  let bits = 0;
  let bitCount = 0;
  let byteIndex = 0;
  for (let i = 0; i < RANDOM_LEN; i += 1) {
    while (bitCount < 5) {
      bits = (bits << 8) | bytes[byteIndex]!;
      byteIndex += 1;
      bitCount += 8;
    }
    bitCount -= 5;
    const index = (bits >>> bitCount) & 31;
    out += ENCODING[index]!;
  }
  return out;
}

export function createUlid(time: number = Date.now()): string {
  return encodeTime(time) + encodeRandom();
}
