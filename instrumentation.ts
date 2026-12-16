/**
 * Runs once when a Next.js server starts. P2-13: starts the optional nightly project export
 * (only when BACKUP_EXPORT_DIR is set; see docs/project-backup.md).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (!process.env.BACKUP_EXPORT_DIR) return;
  const { startNightlyExport } = await import('./lib/project-backup/nightly');
  startNightlyExport();
}
