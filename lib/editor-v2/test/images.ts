/** Minimal image headers for screenshot tests (ED-18): only what the parsers read. */
const b = (...parts: (number[] | string)[]) =>
  Uint8Array.from(
    parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );
const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];

export function pngBytes(width: number, height: number, pad = 0) {
  return b(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    be32(13),
    'IHDR',
    be32(width),
    be32(height),
    [8, 6, 0, 0, 0],
    new Array(pad).fill(0),
  );
}

export function jpegBytes(width: number, height: number, sof = 0xc0) {
  return b(
    [0xff, 0xd8],
    [0xff, 0xe0],
    be16(16),
    'JFIF',
    [0, 1, 1, 0, 0, 1, 0, 1, 0, 0],
    [0xff, 0xc4],
    be16(4),
    [0, 0],
    [0xff, sof],
    be16(17),
    [8],
    be16(height),
    be16(width),
    [3],
    new Array(9).fill(0),
  );
}

export function webpBytes(kind: 'VP8 ' | 'VP8L' | 'VP8X', width: number, height: number) {
  const head = b('RIFF', [0, 0, 0, 0], 'WEBP', kind, [0, 0, 0, 0]);
  let body: number[];
  if (kind === 'VP8 ') body = [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(width), ...le16(height)];
  else if (kind === 'VP8L') {
    const w = width - 1;
    const h = height - 1;
    body = [
      0x2f,
      w & 0xff,
      ((w >> 8) & 0x3f) | ((h & 0x03) << 6),
      (h >> 2) & 0xff,
      (h >> 10) & 0x0f,
      0,
      0,
      0,
      0,
      0,
    ];
  } else body = [0, 0, 0, 0, ...le24(width - 1), ...le24(height - 1)];
  return Uint8Array.from([...head, ...body]);
}
