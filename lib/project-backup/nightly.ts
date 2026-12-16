import { mkdir, open, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import prisma from '@/lib/prisma';
import { buildProjectBackup } from './export';

/**
 * P2-13: optional nightly export of every project to a directory (a mounted volume).
 * Off unless BACKUP_EXPORT_DIR is set. Files:
 *   <BACKUP_EXPORT_DIR>/<organization slug>/<project id>/lexisync-backup-<name>-<yyyy-mm-dd>.zip
 * Each project keeps its newest BACKUP_EXPORT_RETENTION files (default 7); older backup files in
 * that folder are deleted. Only file names this job writes are ever deleted.
 */

export type NightlyConfig = { dir: string; retention: number; hourUtc: number };

export type NightlySummary = { written: number; skipped: number; failed: number; deleted: number };

const BACKUP_NAME = /^lexisync-backup-.*-(\d{4}-\d{2}-\d{2})\.zip$/;
const LOCK = '.lexisync-backup.lock';
const LOCK_STALE_MS = 6 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 15 * 60 * 1000;

/** null when the nightly export is off. Invalid values fall back to the defaults. */
export function nightlyConfig(
  env: Record<string, string | undefined> = process.env,
): NightlyConfig | null {
  const dir = (env.BACKUP_EXPORT_DIR || '').trim();
  if (!dir) return null;
  const retention = Number.parseInt(env.BACKUP_EXPORT_RETENTION || '', 10);
  const hour = Number.parseInt(env.BACKUP_EXPORT_HOUR || '', 10);
  return {
    dir: path.resolve(dir),
    retention: Number.isInteger(retention) && retention >= 1 && retention <= 365 ? retention : 7,
    hourUtc: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 2,
  };
}

/** A folder name that cannot leave the export directory. */
export function safeSegment(value: string): string {
  const cleaned = value
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || 'x';
}

/** Backup files in a folder, newest first, that are past the retention count. */
export function filesToDelete(names: readonly string[], retention: number): string[] {
  const backups = names
    .map((name) => ({ name, date: BACKUP_NAME.exec(name)?.[1] }))
    .filter((f): f is { name: string; date: string } => Boolean(f.date))
    .sort((a, b) =>
      a.date === b.date ? b.name.localeCompare(a.name) : b.date.localeCompare(a.date),
    );
  return backups.slice(retention).map((f) => f.name);
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

/** One lock file in the export directory, so replicas sharing the volume do not run together. */
async function takeLock(dir: string, now: Date): Promise<(() => Promise<void>) | null> {
  const file = path.join(dir, LOCK);
  try {
    const info = await stat(file);
    if (now.getTime() - info.mtimeMs < LOCK_STALE_MS) return null;
    await rm(file, { force: true });
  } catch {
    // no lock yet
  }
  try {
    const handle = await open(file, 'wx');
    await handle.writeFile(now.toISOString());
    await handle.close();
  } catch {
    return null;
  }
  return () => rm(file, { force: true });
}

/** Export every project once for the date of now (UTC). Safe to call again the same day. */
export async function runNightlyExport(
  config: NightlyConfig,
  now: Date = new Date(),
): Promise<NightlySummary> {
  const summary: NightlySummary = { written: 0, skipped: 0, failed: 0, deleted: 0 };
  await mkdir(config.dir, { recursive: true });
  const release = await takeLock(config.dir, now);
  if (!release) return summary;
  try {
    const projects = await prisma.project.findMany({
      select: { id: true, organizationId: true, organization: { select: { slug: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const day = now.toISOString().slice(0, 10);
    for (const project of projects) {
      const folder = path.join(
        config.dir,
        safeSegment(project.organization.slug),
        safeSegment(project.id),
      );
      try {
        await mkdir(folder, { recursive: true });
        const existing = await readdir(folder);
        if (existing.some((name) => BACKUP_NAME.exec(name)?.[1] === day)) {
          summary.skipped += 1;
        } else {
          const result = await buildProjectBackup(project.organizationId, project.id, now);
          if (!result.ok) {
            summary.failed += 1;
            console.error(`[project-backup/nightly] project ${project.id}: ${result.error}`);
            continue;
          }
          const target = path.join(folder, result.filename);
          const tmp = `${target}.partial`;
          await writeFile(tmp, result.bytes);
          await rename(tmp, target);
          summary.written += 1;
        }
        for (const name of filesToDelete(await readdir(folder), config.retention)) {
          await rm(path.join(folder, name), { force: true });
          summary.deleted += 1;
        }
      } catch (error) {
        summary.failed += 1;
        console.error(
          `[project-backup/nightly] project ${project.id}: ${error instanceof Error ? error.message : 'failed'}`,
        );
      }
    }
  } finally {
    await release();
  }
  return summary;
}

let timer: ReturnType<typeof setInterval> | null = null;
let lastDay = '';
let running = false;

/** True when today's run is due: at or after the configured hour (UTC) and not yet run today. */
export function isDue(config: NightlyConfig, now: Date, last: string): boolean {
  return now.getUTCHours() >= config.hourUtc && now.toISOString().slice(0, 10) !== last;
}

/** Called once from instrumentation.ts. Does nothing when BACKUP_EXPORT_DIR is not set. */
export function startNightlyExport(env: Record<string, string | undefined> = process.env): boolean {
  const config = nightlyConfig(env);
  if (!config || timer) return false;
  const tick = async () => {
    const now = new Date();
    if (running || !isDue(config, now, lastDay)) return;
    running = true;
    try {
      const summary = await runNightlyExport(config, now);
      lastDay = now.toISOString().slice(0, 10);
      console.info(
        `[project-backup/nightly] written ${summary.written}, skipped ${summary.skipped}, failed ${summary.failed}, deleted ${summary.deleted}`,
      );
    } catch (error) {
      console.error(
        `[project-backup/nightly] ${error instanceof Error ? error.message : 'failed'}`,
      );
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), CHECK_EVERY_MS);
  timer.unref?.();
  void tick();
  return true;
}
