import { describe, expect, it } from 'vitest';
import { isSafeZipPath } from '@/lib/formats/zip-safe';
import {
  BACKUP_FORMAT,
  BACKUP_SCHEMA_VERSION,
  backupFilename,
  checkBackupManifest,
  screenshotFile,
} from './format';

describe('backup manifest check (P2-13)', () => {
  const base = { format: BACKUP_FORMAT, schemaVersion: BACKUP_SCHEMA_VERSION, screenshots: [] };

  it('accepts the current schema version', () => {
    expect(checkBackupManifest(base)).toMatchObject({ ok: true });
  });

  it('refuses a newer schema version with a clear message', () => {
    const result = checkBackupManifest({ ...base, schemaVersion: BACKUP_SCHEMA_VERSION + 1 });
    expect(result).toMatchObject({ ok: false, code: 'newer_schema' });
    if (!result.ok) {
      expect(result.error).toContain(`schema version ${BACKUP_SCHEMA_VERSION + 1}`);
      expect(result.error).toContain('Upgrade LexiSync');
    }
  });

  it('refuses something that is not a backup', () => {
    expect(checkBackupManifest(null)).toMatchObject({ ok: false, code: 'not_a_backup' });
    expect(checkBackupManifest([])).toMatchObject({ ok: false, code: 'not_a_backup' });
    expect(checkBackupManifest({ ...base, format: 'other' })).toMatchObject({
      ok: false,
      code: 'not_a_backup',
    });
  });

  it('refuses a missing or broken schema version', () => {
    for (const schemaVersion of [undefined, 0, 1.5, '1']) {
      expect(checkBackupManifest({ ...base, schemaVersion })).toMatchObject({
        ok: false,
        code: 'invalid_manifest',
      });
    }
    expect(checkBackupManifest({ ...base, screenshots: 'x' })).toMatchObject({
      ok: false,
      code: 'invalid_manifest',
    });
  });
});

describe('backup names (P2-13)', () => {
  it('writes screenshots under a fixed, safe path', () => {
    expect(screenshotFile(0, 'image/png')).toBe('screenshots/00001.png');
    expect(screenshotFile(41, 'image/jpeg')).toBe('screenshots/00042.jpg');
    expect(screenshotFile(2, 'text/html')).toBe('screenshots/00003.bin');
    expect(isSafeZipPath(screenshotFile(9, 'image/webp'))).toBe(true);
  });

  it('builds a plain file name from the project name and date', () => {
    const at = new Date('2026-12-16T08:00:00Z');
    expect(backupFilename('My App: Web/iOS', at)).toBe(
      'lexisync-backup-my-app-webios-2026-12-16.zip',
    );
    expect(backupFilename('"; rm -rf', at)).toBe('lexisync-backup-rm-rf-2026-12-16.zip');
    expect(backupFilename('***', at)).toBe('lexisync-backup-project-2026-12-16.zip');
  });
});
