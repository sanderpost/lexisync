/**
 * Editor v2 server limits. Kept out of route files: Next.js route modules
 * may only export HTTP handlers and route config (webpack build type-check).
 */

/** Per user: 30 single-key AI suggestions per minute (ED-10, fixed by the PO). */
export const ASSIST_AI_LIMIT = 30;

/** Editor jobs advance in small segments so progress shows in the status bar (ED-11). */
export const EDITOR_JOB_SEGMENT = 25;
