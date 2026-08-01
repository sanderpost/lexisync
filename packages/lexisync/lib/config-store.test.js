import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createConfig, CONFIG_FILE, CONFIG_DIR, readStore, writeStore } from './config-store.js';

describe('config-store', () => {
  let tmp;
  let file;
  let dir;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lexisync-cfg-'));
    dir = path.join(tmp, '.lexisync');
    file = path.join(dir, 'config.json');
  });

  afterEach(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('exports default paths under ~/.lexisync', () => {
    expect(CONFIG_DIR).toContain('.lexisync');
    expect(CONFIG_FILE.endsWith('config.json')).toBe(true);
  });

  it('createConfig() without opts uses default paths (read-only get)', () => {
    const cfg = createConfig();
    // get is safe even if file missing
    expect(cfg.get('__unit_test_missing_key__')).toBeUndefined();
  });

  it('get/set round-trips via injectable path', () => {
    const cfg = createConfig({ file, dir });
    expect(cfg.get('missing')).toBeUndefined();
    cfg.set('apiKey', 'sk_test');
    expect(cfg.get('apiKey')).toBe('sk_test');
    expect(fs.existsSync(file)).toBe(true);
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(raw.apiKey).toBe('sk_test');
  });

  it('readStore returns {} on missing or corrupt JSON', () => {
    expect(readStore(path.join(tmp, 'nope.json'))).toEqual({});
    const bad = path.join(tmp, 'bad.json');
    fs.writeFileSync(bad, '{not json');
    expect(readStore(bad)).toEqual({});
  });

  it('writeStore creates dir and pretty-prints', () => {
    writeStore({ a: 1 }, file, dir);
    expect(fs.readFileSync(file, 'utf8')).toBe('{\n  "a": 1\n}\n');
  });
});
