/**
 * P1-07: which store holds state that must be shared between replicas.
 * `memory` (default) keeps it in the process; `postgres` shares it through
 * the database so limits and presence are the same on every replica.
 */
export type StoreKind = 'memory' | 'postgres';

export function parseStoreKind(value: string | undefined): StoreKind {
  return (value || '').trim().toLowerCase() === 'postgres' ? 'postgres' : 'memory';
}

export function rateLimitStoreKind(): StoreKind {
  return parseStoreKind(process.env.RATE_LIMIT_STORE);
}

export function presenceStoreKind(): StoreKind {
  return parseStoreKind(process.env.PRESENCE_STORE);
}
