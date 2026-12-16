import { afterEach, describe, expect, it, vi } from 'vitest';

const start = vi.fn();
vi.mock('@/lib/project-backup/nightly', () => ({ startNightlyExport: () => start() }));

const { register } = await import('@/instrumentation');

afterEach(() => {
  vi.unstubAllEnvs();
  start.mockReset();
});

describe('instrumentation register (P2-13)', () => {
  it('starts the nightly export only on Node.js with BACKUP_EXPORT_DIR set', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('BACKUP_EXPORT_DIR', '');
    await register();
    expect(start).not.toHaveBeenCalled();
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    vi.stubEnv('BACKUP_EXPORT_DIR', '/data/backups');
    await register();
    expect(start).not.toHaveBeenCalled();
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    await register();
    expect(start).toHaveBeenCalledTimes(1);
  });
});
