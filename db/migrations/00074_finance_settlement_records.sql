-- 财务档案：必须先执行再发布。IF NOT EXISTS 可重复执行，但不修复既有结构漂移。
-- 回滚：先回退代码；有记录时必须归档备份，禁止直接 DROP 丢失财务凭证。
CREATE TABLE IF NOT EXISTS finance_settlement_records (
  id VARCHAR(36) PRIMARY KEY,
  withdrawal_id VARCHAR(36) NOT NULL UNIQUE,
  partner_id VARCHAR(36) NOT NULL,
  recipient_type ENUM('individual','business') NOT NULL,
  period VARCHAR(7) NOT NULL,
  gross_fen INT NOT NULL,
  tax_fen INT NOT NULL,
  net_fen INT NOT NULL,
  evidence_ref VARCHAR(191) NOT NULL,
  filing_ref VARCHAR(191),
  status ENUM('draft','reviewed','filed') NOT NULL DEFAULT 'draft',
  revision INT NOT NULL DEFAULT 1,
  updated_by VARCHAR(36) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_fsr_period (period),
  INDEX idx_fsr_partner (partner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
