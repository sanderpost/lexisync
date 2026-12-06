import { createPresence } from './live';

/** ED-19: one presence store per server process (kept across dev reloads). */
const g = globalThis as unknown as { __lexisyncPresence?: ReturnType<typeof createPresence> };
export const presence = (g.__lexisyncPresence ??= createPresence());
