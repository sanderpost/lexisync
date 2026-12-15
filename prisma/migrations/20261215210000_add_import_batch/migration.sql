-- P2-04: one import is one batch and can be undone. Additive only: two new
-- tables. No existing row is rewritten.

-- CreateTable
CREATE TABLE "ImportBatch" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorEmail" TEXT,
    "strategy" TEXT NOT NULL,
    "contentStatus" TEXT NOT NULL,
    "filename" TEXT,
    "format" TEXT,
    "createdNamespaces" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdLanguages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "undoneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportBatchEntry" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "languageCode" TEXT NOT NULL,
    "translationId" TEXT,
    "previousRevisionId" TEXT,
    "appliedRevisionId" TEXT,
    "previousContentStatus" TEXT,
    "previousReviewStatus" TEXT,
    "previousOrigin" TEXT,
    "previousStale" BOOLEAN,
    "previousBasedOnSourceRevisionId" TEXT,
    "createdTranslation" BOOLEAN NOT NULL DEFAULT false,
    "createdKey" BOOLEAN NOT NULL DEFAULT false,
    "createdSourceRevisionId" TEXT,
    "staleBefore" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "ImportBatchEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ImportBatch_projectId_createdAt_idx" ON "ImportBatch"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ImportBatchEntry_batchId_idx" ON "ImportBatchEntry"("batchId");

-- AddForeignKey
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportBatchEntry" ADD CONSTRAINT "ImportBatchEntry_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
