-- Editor v2 (ED-18): screenshots per key.
-- Additive only: two new tables with indexes and foreign keys. Existing tables
-- and data are not changed; screenshots are never part of the public CDN.
-- Deleting a key removes its links; deleting a project removes its screenshots.
-- Take a database snapshot before applying.

-- CreateTable
CREATE TABLE "Screenshot" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "contentType" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Screenshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KeyScreenshot" (
    "keyId" TEXT NOT NULL,
    "screenshotId" TEXT NOT NULL,
    "rect" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KeyScreenshot_pkey" PRIMARY KEY ("keyId","screenshotId")
);

-- CreateIndex
CREATE INDEX "Screenshot_projectId_createdAt_idx" ON "Screenshot"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "KeyScreenshot_screenshotId_idx" ON "KeyScreenshot"("screenshotId");

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeyScreenshot" ADD CONSTRAINT "KeyScreenshot_keyId_fkey" FOREIGN KEY ("keyId") REFERENCES "Key"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "KeyScreenshot" ADD CONSTRAINT "KeyScreenshot_screenshotId_fkey" FOREIGN KEY ("screenshotId") REFERENCES "Screenshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

