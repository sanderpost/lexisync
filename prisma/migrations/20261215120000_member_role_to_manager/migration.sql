-- P2-02 (last part): the legacy role "member" becomes "manager" (the role that has exactly the
-- rights "member" had). DATA-CHANGING, so it needs PO approval before it is merged.
--
--   * Membership: every row with role = 'member' is updated to 'manager'.
--   * Invitation: pending and old rows with role = 'member' are updated to 'manager'.
--   * Invitation.role default changes from 'member' to 'manager' (no row is touched by this).
--
-- No row is deleted, no column is dropped or retyped. The statements are idempotent. The code keeps
-- reading a stray 'member' as 'manager' (lib/permissions.ts), so rolling the app back is safe.
-- Rolling the data back is only possible from the counts recorded in the PR (the rows cannot be
-- told apart afterwards from managers created later).

UPDATE "Membership" SET "role" = 'manager' WHERE "role" = 'member';

UPDATE "Invitation" SET "role" = 'manager' WHERE "role" = 'member';

ALTER TABLE "Invitation" ALTER COLUMN "role" SET DEFAULT 'manager';
