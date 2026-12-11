/**
 * Prisma CLI config (Prisma 7): schema, migrations and the database URL used by
 * `prisma migrate deploy` / `migrate dev` / `studio`.
 *
 * Deliberately has no runtime imports: the Docker image runs the CLI from
 * /opt/prisma-cli while this file lives in /app, where `prisma/config` would not
 * resolve. The type import is erased when the CLI loads the file.
 */
import type { PrismaConfig } from 'prisma';

// Prisma 7 no longer loads .env itself. Load it for local CLI use when present;
// in Docker/CI the variables come from the environment.
try {
  process.loadEnvFile();
} catch {
  // no .env file — rely on the environment
}

// Migrations need a direct (non-pooled) connection, like `directUrl` before.
const url =
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.DATABASE_URL;

export default {
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  ...(url ? { datasource: { url } } : {}),
} satisfies PrismaConfig;
