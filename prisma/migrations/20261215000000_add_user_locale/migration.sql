-- User.locale: the UI language chosen by the user (e.g. reset emails).
-- Additive and nullable; existing rows stay NULL (no stored preference).
ALTER TABLE "User" ADD COLUMN "locale" TEXT;
