-- Editor v2 (ED-19 follow-up): index for the live-updates poll
-- (GET /api/catalog/changes), which reads translations changed after an
-- (updatedAt, id) cursor in that order. Additive only: one new index, no
-- table or data changes. Building it briefly blocks writes to "Translation"
-- (fine for small and medium catalogs). Take a database snapshot before applying.

-- CreateIndex
CREATE INDEX "Translation_updatedAt_id_idx" ON "Translation"("updatedAt", "id");
