-- Editor v2 (ED-17): comment threads per key (optionally per language).
-- Additive only: one new table with indexes and foreign keys. Existing tables
-- and data are not changed; comments are never part of the CDN payload.
-- Deleting a key (or project) deletes its comments; deleting a user keeps
-- the comment without an author. Take a database snapshot before applying.

-- CreateTable
CREATE TABLE "KeyComment" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "languageCode" TEXT,
    "authorUserId" TEXT,
    "body" TEXT NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KeyComment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "KeyComment_keyId_createdAt_idx" ON "KeyComment"("keyId", "createdAt");

-- CreateIndex
CREATE INDEX "KeyComment_projectId_resolvedAt_idx" ON "KeyComment"("projectId", "resolvedAt");

-- AddForeignKey
ALTER TABLE "KeyComment" ADD CONSTRAINT "KeyComment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeyComment" ADD CONSTRAINT "KeyComment_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "Key"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeyComment" ADD CONSTRAINT "KeyComment_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

