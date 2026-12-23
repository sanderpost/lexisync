-- DropIndex
DROP INDEX "CdnDownloadDaily_projectId_version_day_key";

-- DropIndex
DROP INDEX "PublishedCatalog_projectId_version_languageCode_namespace_key";

-- AlterTable
ALTER TABLE "CdnDownloadDaily" ADD COLUMN     "variantSlug" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PublicationManifest" ADD COLUMN     "variantSlug" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PublishEvent" ADD COLUMN     "variantSlug" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PublishedCatalog" ADD COLUMN     "variantSlug" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "TranslateJob" ADD COLUMN     "variantId" TEXT;

-- CreateTable
CREATE TABLE "Variant" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parentId" TEXT,
    "terminologyInstruction" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Variant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VariantGlossaryTerm" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "sourceTerm" TEXT NOT NULL,
    "languageCode" TEXT,
    "targetTerm" TEXT,
    "kind" TEXT NOT NULL,
    "caseSensitive" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VariantGlossaryTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VariantOverride" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "languageCode" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "contentStatus" TEXT NOT NULL DEFAULT 'draft',
    "reviewStatus" TEXT NOT NULL DEFAULT 'unreviewed',
    "origin" TEXT NOT NULL DEFAULT 'human',
    "stale" BOOLEAN NOT NULL DEFAULT false,
    "basedOnBaseRevisionId" TEXT,
    "currentRevisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VariantOverride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VariantOverrideRevision" (
    "id" TEXT NOT NULL,
    "overrideId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "contentStatus" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'human',
    "actorUserId" TEXT,
    "actorEmail" TEXT,
    "basedOnBaseRevisionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VariantOverrideRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Variant_projectId_archivedAt_idx" ON "Variant"("projectId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Variant_projectId_slug_key" ON "Variant"("projectId", "slug");

-- CreateIndex
CREATE INDEX "VariantGlossaryTerm_variantId_languageCode_idx" ON "VariantGlossaryTerm"("variantId", "languageCode");

-- CreateIndex
CREATE INDEX "VariantGlossaryTerm_variantId_enabled_idx" ON "VariantGlossaryTerm"("variantId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX "VariantGlossaryTerm_variantId_sourceTerm_languageCode_key" ON "VariantGlossaryTerm"("variantId", "sourceTerm", "languageCode");

-- CreateIndex
CREATE INDEX "VariantOverride_variantId_stale_idx" ON "VariantOverride"("variantId", "stale");

-- CreateIndex
CREATE INDEX "VariantOverride_keyId_languageCode_idx" ON "VariantOverride"("keyId", "languageCode");

-- CreateIndex
CREATE UNIQUE INDEX "VariantOverride_variantId_keyId_languageCode_key" ON "VariantOverride"("variantId", "keyId", "languageCode");

-- CreateIndex
CREATE INDEX "VariantOverrideRevision_overrideId_createdAt_idx" ON "VariantOverrideRevision"("overrideId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CdnDownloadDaily_projectId_version_variantSlug_day_key" ON "CdnDownloadDaily"("projectId", "version", "variantSlug", "day");

-- CreateIndex
CREATE INDEX "PublicationManifest_projectId_version_variantSlug_createdAt_idx" ON "PublicationManifest"("projectId", "version", "variantSlug", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PublishedCatalog_projectId_version_variantSlug_languageCode_key" ON "PublishedCatalog"("projectId", "version", "variantSlug", "languageCode", "namespace");

-- CreateIndex
CREATE INDEX "TranslateJob_projectId_variantId_idx" ON "TranslateJob"("projectId", "variantId");

-- AddForeignKey
ALTER TABLE "TranslateJob" ADD CONSTRAINT "TranslateJob_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Variant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariantGlossaryTerm" ADD CONSTRAINT "VariantGlossaryTerm_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariantOverride" ADD CONSTRAINT "VariantOverride_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariantOverride" ADD CONSTRAINT "VariantOverride_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "Key"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VariantOverrideRevision" ADD CONSTRAINT "VariantOverrideRevision_overrideId_fkey" FOREIGN KEY ("overrideId") REFERENCES "VariantOverride"("id") ON DELETE CASCADE ON UPDATE CASCADE;

