import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';

const globalForPrisma = globalThis as unknown as { prisma: PrismaClient };

function createPrismaClient() {
  // Pooled URL at runtime (as `url` in the Prisma 6 schema); DATABASE_URL as fallback.
  const connectionString = process.env.POSTGRES_PRISMA_URL || process.env.DATABASE_URL;
  // Prisma 6 used a 5 s connect timeout; node-pg defaults to none.
  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 5_000 });
  return new PrismaClient({ adapter });
}

const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;

export default prisma;
