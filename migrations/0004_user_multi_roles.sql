-- Multi-role support: allow a single account to hold multiple roles (e.g. ADMIN + STAFF)
ALTER TABLE "users" ADD COLUMN "roles" JSONB;

UPDATE "users"
SET "roles" = '["' || "role" || '"]'
WHERE "roles" IS NULL;

-- Ensure primary owner account conuongai@gmail.com holds both ADMIN and STAFF roles
UPDATE "users"
SET "role" = 'ADMIN', "roles" = '["ADMIN","STAFF"]'
WHERE lower("email") = 'conuongai@gmail.com';
