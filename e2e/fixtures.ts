/** Seeded accounts from `scripts/seed-ux-review.mjs` (password: SEED_ADMIN_PASSWORD). */
export const SEED_PASSWORD = process.env.SEED_ADMIN_PASSWORD || '';
export const OWNER = { email: 'ux-review-owner@lexisync.test', password: SEED_PASSWORD };
export const TRANSLATOR = { email: 'ux-review-translator@lexisync.test', password: SEED_PASSWORD };
