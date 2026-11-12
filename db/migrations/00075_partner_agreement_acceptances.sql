-- 版本化推广合作协议同意记录；同一用户同一版本只记录一次。
CREATE TABLE IF NOT EXISTS partner_agreement_acceptances (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  version VARCHAR(32) NOT NULL,
  content_hash VARCHAR(128) NOT NULL,
  accepted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  order_id VARCHAR(36),
  UNIQUE KEY uk_paa_user_version (user_id, version),
  KEY idx_paa_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
