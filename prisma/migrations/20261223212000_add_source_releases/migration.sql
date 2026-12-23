-- AlterTable
ALTER TABLE "PublicationManifest" ADD COLUMN     "releaseId" TEXT;

-- CreateTable
CREATE TABLE "SourceRelease" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "frozenAt" TIMESTAMP(3),
    "basedOnId" TEXT,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceReleaseKey" (
    "releaseId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SourceReleaseKey_pkey" PRIMARY KEY ("releaseId","keyId")
);

-- CreateTable
CREATE TABLE "SourceReleasePin" (
    "releaseId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "languageCode" TEXT NOT NULL,
    "translationRevisionId" TEXT,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceReleasePin_pkey" PRIMARY KEY ("releaseId","keyId","languageCode")
);

-- CreateIndex
CREATE INDEX "SourceRelease_projectId_status_createdAt_idx" ON "SourceRelease"("projectId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SourceRelease_projectId_name_key" ON "SourceRelease"("projectId", "name");

-- CreateIndex
CREATE INDEX "SourceReleaseKey_keyId_idx" ON "SourceReleaseKey"("keyId");

-- CreateIndex
CREATE INDEX "SourceReleasePin_releaseId_languageCode_idx" ON "SourceReleasePin"("releaseId", "languageCode");

-- CreateIndex
CREATE INDEX "PublicationManifest_projectId_releaseId_createdAt_idx" ON "PublicationManifest"("projectId", "releaseId", "createdAt");

-- AddForeignKey
ALTER TABLE "PublicationManifest" ADD CONSTRAINT "PublicationManifest_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "SourceRelease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceRelease" ADD CONSTRAINT "SourceRelease_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceRelease" ADD CONSTRAINT "SourceRelease_basedOnId_fkey" FOREIGN KEY ("basedOnId") REFERENCES "SourceRelease"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceReleaseKey" ADD CONSTRAINT "SourceReleaseKey_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "SourceRelease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceReleaseKey" ADD CONSTRAINT "SourceReleaseKey_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "Key"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceReleasePin" ADD CONSTRAINT "SourceReleasePin_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "SourceRelease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceReleasePin" ADD CONSTRAINT "SourceReleasePin_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "Key"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceReleasePin" ADD CONSTRAINT "SourceReleasePin_translationRevisionId_fkey" FOREIGN KEY ("translationRevisionId") REFERENCES "TranslationRevision"("id") ON DELETE SET NULL ON UPDATE CASCADE;

