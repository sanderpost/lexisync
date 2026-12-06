import { describe, expect, it } from 'vitest';
import { jpegBytes, pngBytes, webpBytes } from './test/images';
import {
  SCREENSHOT_MAX_BYTES,
  checkUpload,
  imageInfo,
  isPrivatePath,
  parseRect,
  rectFromDrag,
  screenshotPath,
} from './screenshots';

describe('screenshot upload checks (ED-18)', () => {
  it('reads type and size from PNG, JPEG and WebP content', () => {
    expect(imageInfo(pngBytes(1280, 720))).toEqual({ type: 'image/png', width: 1280, height: 720 });
    expect(imageInfo(jpegBytes(800, 600))).toEqual({ type: 'image/jpeg', width: 800, height: 600 });
    expect(imageInfo(jpegBytes(640, 480, 0xc2))).toEqual({
      type: 'image/jpeg',
      width: 640,
      height: 480,
    });
    expect(imageInfo(webpBytes('VP8 ', 300, 200))).toEqual({
      type: 'image/webp',
      width: 300,
      height: 200,
    });
    expect(imageInfo(webpBytes('VP8L', 1000, 4000))).toEqual({
      type: 'image/webp',
      width: 1000,
      height: 4000,
    });
    expect(imageInfo(webpBytes('VP8X', 70000, 3))).toEqual({
      type: 'image/webp',
      width: 70000,
      height: 3,
    });
  });

  it('rejects other content (also when it claims to be an image)', () => {
    const gif = Uint8Array.from(
      [...'GIF89a'].map((c) => c.charCodeAt(0)).concat(new Array(30).fill(1)),
    );
    expect(imageInfo(gif)).toBeNull();
    expect(
      imageInfo(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>')),
    ).toBeNull();
    expect(imageInfo(pngBytes(0, 10))).toBeNull();
    // Broken PNG chunk, JPEG without a frame, JPEG garbage marker, unknown WebP chunk.
    const badPng = pngBytes(10, 10);
    badPng[12] = 0x41;
    expect(imageInfo(badPng)).toBeNull();
    expect(imageInfo(Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
    expect(imageInfo(Uint8Array.from([0xff, 0xd8, 0x00, 0x01, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    const vp8q = webpBytes('VP8X', 5, 5);
    vp8q[15] = 0x51;
    expect(imageInfo(vp8q)).toBeNull();
    expect(imageInfo(new Uint8Array(40))).toBeNull();
  });

  it('size limit 5 MB, empty files', () => {
    expect(checkUpload(new Uint8Array())).toEqual({ ok: false, error: 'empty' });
    expect(checkUpload(pngBytes(1, 1, SCREENSHOT_MAX_BYTES))).toEqual({
      ok: false,
      error: 'too_large',
    });
    expect(checkUpload(pngBytes(1, 1, SCREENSHOT_MAX_BYTES - 40))).toMatchObject({ ok: true });
    expect(checkUpload(new Uint8Array(10))).toEqual({ ok: false, error: 'unsupported_type' });
  });

  it('private storage path', () => {
    const p = screenshotPath('p1', 's1', 'image/jpeg');
    expect(p).toBe('_private/screenshots/p1/s1.jpg');
    expect(isPrivatePath(p)).toBe(true);
    expect(isPrivatePath('/_private/x')).toBe(true);
    expect(isPrivatePath('cdn/p1/production/en/common.json')).toBe(false);
    expect(screenshotPath('p1', 's2', 'image/webp')).toMatch(/\.webp$/);
    expect(screenshotPath('p1', 's3', 'image/png')).toMatch(/\.png$/);
  });

  it('highlight rectangle', () => {
    expect(parseRect(undefined)).toBeUndefined();
    expect(parseRect(null)).toBeNull();
    expect(parseRect({ x: 0.1, y: 0.2, w: 0.3, h: 0.4 })).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.3,
      h: 0.4,
    });
    expect(parseRect({ x: 0.8, y: -1, w: 0.5, h: 2 })).toEqual({
      x: 0.8,
      y: 0,
      w: 0.19999999999999996,
      h: 1,
    });
    expect(parseRect({ x: 1, y: 0, w: 0.5, h: 0.5 })).toEqual({ error: 'rect is empty' });
    expect(parseRect({ x: '1', y: 0, w: 1, h: 1 })).toEqual({
      error: 'rect needs numeric x, y, w, h',
    });
    expect(parseRect('x')).toEqual({ error: 'rect needs numeric x, y, w, h' });
    expect(rectFromDrag({ x: 0.5, y: 0.6 }, { x: 0.1, y: 0.2 })).toEqual({
      x: 0.1,
      y: 0.2,
      w: 0.4,
      h: 0.39999999999999997,
    });
    expect(rectFromDrag({ x: 0.5, y: 0.5 }, { x: 0.505, y: 0.9 })).toBeNull();
    expect(rectFromDrag({ x: -1, y: -1 }, { x: 2, y: 2 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    // A non-numeric point (no layout) never yields a highlight.
    expect(rectFromDrag({ x: NaN, y: 0 }, { x: 0.5, y: 0.5 })).toBeNull();
  });
});
