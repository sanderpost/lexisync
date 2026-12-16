import { mkdtempSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const db: any = { project: { findMany: vi.fn() } };
vi.mock('@/lib/prisma', () => ({ default: db }));
const build = vi.fn();
vi.mock('./export', () => ({ buildProjectBackup: (...a: unknown[]) => build(...a) }));

const { filesToDelete, isDue, nightlyConfig, runNightlyExport, safeSegment, startNightlyExport } =
  await import('./nightly');

let dir = '';
beforeEach(() => {
  vi.clearAllMocks();
  dir = mkdtempSync(path.join(tmpdir(), 'lexisync-nightly-'));
  db.project.findMany.mockResolvedValue([
    { id: 'p1', organizationId: 'o1', organization: { slug: 'acme' } },
    { id: 'p2', organizationId: 'o1', organization: { slug: 'acme' } },
  ]);
  build.mockImplementation(async (_org: string, id: string, now: Date) => ({
    ok: true,
    filename: `lexisync-backup-${id}-${now.toISOString().slice(0, 10)}.zip`,
    bytes: new Uint8Array([80, 75, 5, 6]),
    manifest: {},
  }));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const config = () => ({ dir, retention: 2, hourUtc: 2 });
const at = (day: string) => new Date(`${day}T03:00:00Z`);

describe('nightly export config (P2-13)', () => {
  it('is off without BACKUP_EXPORT_DIR and has safe defaults', () => {
    expect(nightlyConfig({})).toBeNull();
    expect(nightlyConfig({ BACKUP_EXPORT_DIR: '  ' })).toBeNull();
    expect(nightlyConfig({ BACKUP_EXPORT_DIR: '/data/backups' })).toEqual({
      dir: '/data/backups',
      retention: 7,
      hourUtc: 2,
    });
    expect(
      nightlyConfig({
        BACKUP_EXPORT_DIR: '/b',
        BACKUP_EXPORT_RETENTION: '14',
        BACKUP_EXPORT_HOUR: '23',
      }),
    ).toEqual({ dir: '/b', retention: 14, hourUtc: 23 });
    expect(
      nightlyConfig({
        BACKUP_EXPORT_DIR: '/b',
        BACKUP_EXPORT_RETENTION: '0',
        BACKUP_EXPORT_HOUR: '24',
      }),
    ).toEqual({ dir: '/b', retention: 7, hourUtc: 2 });
  });

  it('does not start a timer when off', () => {
    expect(startNightlyExport({})).toBe(false);
  });

  it('is due once per day after the hour', () => {
    const c = config();
    expect(isDue(c, new Date('2026-12-16T01:59:00Z'), '')).toBe(false);
    expect(isDue(c, new Date('2026-12-16T02:00:00Z'), '')).toBe(true);
    expect(isDue(c, new Date('2026-12-16T22:00:00Z'), '2026-12-16')).toBe(false);
    expect(isDue(c, new Date('2026-12-17T02:30:00Z'), '2026-12-16')).toBe(true);
  });

  it('keeps folder names inside the export directory', () => {
    expect(safeSegment('../../etc')).toBe('etc');
    expect(safeSegment('acme/../x')).toBe('acme----x');
    expect(safeSegment('..')).toBe('x');
  });
});

describe('nightly export run (P2-13)', () => {
  it('writes one zip per project and skips a project already done today', async () => {
    expect(await runNightlyExport(config(), at('2026-12-16'))).toEqual({
      written: 2,
      skipped: 0,
      failed: 0,
      deleted: 0,
    });
    expect(readdirSync(path.join(dir, 'acme', 'p1'))).toEqual([
      'lexisync-backup-p1-2026-12-16.zip',
    ]);
    expect(await runNightlyExport(config(), new Date('2026-12-16T20:00:00Z'))).toMatchObject({
      written: 0,
      skipped: 2,
    });
    expect(readdirSync(dir)).toEqual(['acme']);
  });

  it('keeps the newest files per project and never deletes other files', async () => {
    const folder = path.join(dir, 'acme', 'p1');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'notes.txt'), 'keep');
    for (const day of ['2026-12-16', '2026-12-17', '2026-12-18']) {
      await runNightlyExport(config(), at(day));
    }
    expect(readdirSync(folder).sort()).toEqual([
      'lexisync-backup-p1-2026-12-17.zip',
      'lexisync-backup-p1-2026-12-18.zip',
      'notes.txt',
    ]);
  });

  it('goes on with the next project when one fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    build.mockImplementationOnce(async () => ({ ok: false, status: 413, error: 'too large' }));
    expect(await runNightlyExport(config(), at('2026-12-16'))).toMatchObject({
      written: 1,
      failed: 1,
    });
  });

  it('does nothing while another run holds the lock', async () => {
    writeFileSync(path.join(dir, '.lexisync-backup.lock'), 'busy');
    expect(await runNightlyExport(config(), new Date())).toEqual({
      written: 0,
      skipped: 0,
      failed: 0,
      deleted: 0,
    });
    expect(build).not.toHaveBeenCalled();
  });

  it('sorts by date in the name', () => {
    expect(
      filesToDelete(
        [
          'lexisync-backup-a-2026-12-01.zip',
          'lexisync-backup-a-2026-12-03.zip',
          'lexisync-backup-a-2026-12-02.zip',
          'other.zip',
          'lexisync-backup-a-2026-12-04.zip.partial',
        ],
        1,
      ),
    ).toEqual(['lexisync-backup-a-2026-12-02.zip', 'lexisync-backup-a-2026-12-01.zip']);
  });
});
