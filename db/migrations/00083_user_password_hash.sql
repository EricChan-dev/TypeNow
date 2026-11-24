-- 00083: persist phone-login password hashes
-- Backup: before applying, back up `users` (or at least `users.id`, `users.phone`, and existing auth columns).
-- Deployment: manually apply this DDL before deploying code that reads users; verify information_schema before retrying.
-- Idempotency: MySQL has no portable ADD COLUMN IF NOT EXISTS; run once.
ALTER TABLE `users`
  ADD COLUMN `password_hash` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL AFTER `phone`;

-- Rollback: first roll back all code that reads the column; dropping it permanently deletes all stored password hashes.
-- Drop only after confirming the data loss and password-login impact are acceptable:
-- ALTER TABLE `users` DROP COLUMN `password_hash`;
