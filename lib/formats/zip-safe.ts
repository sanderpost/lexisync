import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

/**
 * Read a zip archive without writing it to disk.
 * Paths that leave the archive are refused, and inflation stops at a byte cap
 * so a small archive cannot expand without limit. Zip64 and encryption are refused.
 */

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
export const MAX_ZIP_FILES = 200;

export type ZipEntry = { name: string; bytes: Uint8Array };

export type ZipReadLimits = {
  maxFiles?: number;
  maxUncompressed?: number;
};

export class ZipReadError extends Error {
  readonly code:
    | 'invalid_zip'
    | 'zip_slip'
    | 'too_large'
    | 'too_many_files'
    | 'encrypted_zip'
    | 'unsupported_zip';

  constructor(code: ZipReadError['code'], message: string) {
    super(message);
    this.name = 'ZipReadError';
    this.code = code;
  }
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

function u16(b: Uint8Array, o: number): number {
  return b[o] | (b[o + 1] << 8);
}

function u32(b: Uint8Array, o: number): number {
  return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
}

function need(b: Uint8Array, o: number, n: number): void {
  if (o < 0 || n < 0 || o + n > b.length) {
    throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
  }
}

/** A path that stays inside the archive: no absolute path, no `..`, no backslash. */
export function isSafeZipPath(name: string): boolean {
  if (!name || name.includes('\0') || name.includes('\\') || name.includes(':')) return false;
  if (name.startsWith('/')) return false;
  return name.split('/').every((part) => part !== '..');
}

function findEocd(b: Uint8Array): number {
  const min = Math.max(0, b.length - 22 - 65535);
  for (let i = b.length - 22; i >= min; i--) {
    if (u32(b, i) !== SIG_EOCD) continue;
    need(b, i, 22);
    if (i + 22 + u16(b, i + 20) === b.length) return i;
  }
  throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
}

function decodeName(b: Uint8Array, o: number, n: number, utf8: boolean): string {
  const slice = b.subarray(o, o + n);
  try {
    return new TextDecoder('utf-8', { fatal: utf8 }).decode(slice);
  } catch {
    throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
  }
}

function inflate(payload: Uint8Array, declared: number, budget: number): Uint8Array {
  const cap = declared > 0 ? Math.min(declared, budget) : budget;
  if (declared > budget) {
    throw new ZipReadError('too_large', 'The unpacked archive is larger than 20 MB.');
  }
  let out: Buffer;
  try {
    out = inflateRawSync(Buffer.from(payload), { maxOutputLength: cap });
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (code === 'ERR_BUFFER_TOO_LARGE') {
      throw new ZipReadError('too_large', 'The unpacked archive is larger than 20 MB.');
    }
    throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
  }
  if (declared > 0 && out.length !== declared) {
    throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
  }
  if (out.length > budget) {
    throw new ZipReadError('too_large', 'The unpacked archive is larger than 20 MB.');
  }
  return out;
}

export function isZipBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 4) return false;
  const sig = u32(bytes, 0);
  return sig === SIG_LOCAL || sig === SIG_EOCD || sig === 0x08074b50 || sig === 0x02014b50;
}

/** Unpack `bytes`. Directory entries are omitted. Throws ZipReadError. */
export function readZip(bytes: Uint8Array, limits?: ZipReadLimits): ZipEntry[] {
  const maxFiles = limits?.maxFiles ?? MAX_ZIP_FILES;
  const maxUncompressed = limits?.maxUncompressed ?? MAX_IMPORT_BYTES;
  if (bytes.length < 22) throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
  const eocd = findEocd(bytes);
  if (u16(bytes, eocd + 4) !== 0 || u16(bytes, eocd + 6) !== 0) {
    throw new ZipReadError('unsupported_zip', 'Split zip archives are not accepted.');
  }
  const count = u16(bytes, eocd + 10);
  if (count > maxFiles) {
    throw new ZipReadError('too_many_files', 'The zip archive has too many files.');
  }
  const cdSize = u32(bytes, eocd + 12);
  const cdOffset = u32(bytes, eocd + 16);
  if (cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipReadError('unsupported_zip', 'Zip64 archives are not accepted.');
  }
  need(bytes, cdOffset, cdSize);

  const entries: ZipEntry[] = [];
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let remaining = maxUncompressed;
  for (let n = 0; n < count; n++) {
    need(bytes, pos, 46);
    if (u32(bytes, pos) !== SIG_CENTRAL) {
      throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
    }
    const flags = u16(bytes, pos + 8);
    const method = u16(bytes, pos + 10);
    const compressedSize = u32(bytes, pos + 20);
    const uncompressedSize = u32(bytes, pos + 24);
    const nameLen = u16(bytes, pos + 28);
    const extraLen = u16(bytes, pos + 30);
    const commentLen = u16(bytes, pos + 32);
    const localOffset = u32(bytes, pos + 42);
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      throw new ZipReadError('unsupported_zip', 'Zip64 archives are not accepted.');
    }
    need(bytes, pos + 46, nameLen);
    const name = decodeName(bytes, pos + 46, nameLen, (flags & 0x800) !== 0);
    if (!isSafeZipPath(name)) {
      throw new ZipReadError(
        'zip_slip',
        'The zip archive contains a path that leaves the archive.',
      );
    }
    if ((flags & 0x1) !== 0) {
      throw new ZipReadError('encrypted_zip', 'Encrypted zip archives are not accepted.');
    }
    pos += 46 + nameLen + extraLen + commentLen;
    if (pos > cdEnd) throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
    if (name.endsWith('/')) continue;

    need(bytes, localOffset, 30);
    if (u32(bytes, localOffset) !== SIG_LOCAL) {
      throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
    }
    const localName = u16(bytes, localOffset + 26);
    const localExtra = u16(bytes, localOffset + 28);
    const dataStart = localOffset + 30 + localName + localExtra;
    need(bytes, dataStart, compressedSize);
    const payload = bytes.subarray(dataStart, dataStart + compressedSize);
    let data: Uint8Array;
    if (method === 0) {
      if (uncompressedSize !== 0 && uncompressedSize !== compressedSize) {
        throw new ZipReadError('invalid_zip', 'The zip archive is not valid.');
      }
      if (payload.length > remaining) {
        throw new ZipReadError('too_large', 'The unpacked archive is larger than 20 MB.');
      }
      data = payload;
    } else if (method === 8) {
      data = inflate(payload, uncompressedSize, remaining);
    } else {
      throw new ZipReadError(
        'unsupported_zip',
        'The zip archive uses a compression method that is not accepted.',
      );
    }
    remaining -= data.length;
    entries.push({ name, bytes: data });
  }
  return entries;
}

/** Pack files into a zip. Names must already be safe (no `..`, no absolute path). */
export function writeZip(files: readonly { name: string; data: Uint8Array }[]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    if (!isSafeZipPath(file.name) || file.name.endsWith('/')) {
      throw new ZipReadError(
        'zip_slip',
        'The zip archive contains a path that leaves the archive.',
      );
    }
    const name = Buffer.from(file.name, 'utf8');
    const data = Buffer.from(file.data);
    const payload = deflateRawSync(data);
    const flags = 0x800;
    const sum = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    const localFull = Buffer.concat([local, name, payload]);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(sum, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(localFull);
    centrals.push(Buffer.concat([central, name]));
    offset += localFull.length;
  }
  const directory = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(directory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, directory, eocd]));
}
