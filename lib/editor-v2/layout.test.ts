import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LAYOUT,
  PANE_LIMITS,
  SPLITTER_STEP,
  clampWidth,
  layoutStorageKey,
  parseLayout,
  resizeByKey,
  serializeLayout,
} from './layout';

describe('editor v2 layout', () => {
  it('defaults match the spec (240px sidebar, 360px panel)', () => {
    expect(DEFAULT_LAYOUT.sidebarWidth).toBe(240);
    expect(DEFAULT_LAYOUT.panelWidth).toBe(360);
    expect(SPLITTER_STEP).toBe(16);
  });

  it('clamps widths and rounds', () => {
    expect(clampWidth(10, PANE_LIMITS.sidebar)).toBe(160);
    expect(clampWidth(9999, PANE_LIMITS.sidebar)).toBe(480);
    expect(clampWidth(250.6, PANE_LIMITS.sidebar)).toBe(251);
    expect(clampWidth(Number.NaN, PANE_LIMITS.panel)).toBe(240);
  });

  it('builds a per-user storage key', () => {
    expect(layoutStorageKey('u1')).toBe('lexisync.editorV2.layout:u1');
    expect(layoutStorageKey(null)).toBe('lexisync.editorV2.layout:anon');
    expect(layoutStorageKey()).toBe('lexisync.editorV2.layout:anon');
  });

  it('round-trips through serialize/parse', () => {
    const l = { ...DEFAULT_LAYOUT, sidebarWidth: 300, panelCollapsed: true };
    expect(parseLayout(serializeLayout(l))).toEqual(l);
  });

  it('falls back to defaults for missing, broken or non-object input', () => {
    expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout(undefined)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('{nope')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('42')).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout('null')).toEqual(DEFAULT_LAYOUT);
  });

  it('ignores wrong types and clamps stored values', () => {
    expect(
      parseLayout(
        JSON.stringify({
          sidebarWidth: '300',
          panelWidth: 5000,
          keyColumnWidth: 1,
          sidebarCollapsed: 'yes',
        }),
      ),
    ).toEqual({
      sidebarWidth: 240,
      panelWidth: 640,
      keyColumnWidth: 144,
      sidebarCollapsed: false,
      panelCollapsed: false,
    });
  });

  it('resizes with arrow keys by 16px, Home/End jump to limits', () => {
    const lim = PANE_LIMITS.sidebar;
    expect(resizeByKey(240, 'ArrowRight', lim)).toBe(256);
    expect(resizeByKey(240, 'ArrowLeft', lim)).toBe(224);
    expect(resizeByKey(240, 'ArrowRight', lim, { invert: true })).toBe(224);
    expect(resizeByKey(240, 'ArrowLeft', lim, { invert: true })).toBe(256);
    expect(resizeByKey(240, 'ArrowRight', lim, { step: 1 })).toBe(241);
    expect(resizeByKey(470, 'ArrowRight', lim)).toBe(480);
    expect(resizeByKey(240, 'Home', lim)).toBe(160);
    expect(resizeByKey(240, 'End', lim)).toBe(480);
    expect(resizeByKey(240, 'a', lim)).toBeNull();
  });
});
