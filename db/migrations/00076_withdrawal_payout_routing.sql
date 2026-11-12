-- 双提现渠道与 T+1 批次路由字段；执行前请备份并核验生产库。
ALTER TABLE withdrawal_requests
  ADD COLUMN payout_provider ENUM('wechat','alipay') NOT NULL DEFAULT 'wechat' AFTER amount,
  ADD COLUMN payout_account_snapshot VARCHAR(191) NULL AFTER payout_provider,
  ADD COLUMN payout_real_name_snapshot VARCHAR(100) NULL AFTER payout_account_snapshot,
  ADD COLUMN payout_batch_date VARCHAR(10) NULL AFTER payout_real_name_snapshot,
  ADD COLUMN payout_batch_id VARCHAR(36) NULL AFTER payout_batch_date,
  ADD COLUMN scheduled_at DATETIME NULL AFTER payout_batch_id,
  ADD COLUMN submitted_at DATETIME NULL AFTER scheduled_at,
  ADD KEY idx_wr_provider_batch_status (payout_provider, payout_batch_date, status),
  ADD KEY idx_wr_batch_id (payout_batch_id);

CREATE TABLE IF NOT EXISTS payout_batches (
  id VARCHAR(36) PRIMARY KEY,
  batch_date VARCHAR(10) NOT NULL,
  provider ENUM('wechat','alipay') NOT NULL,
  status ENUM('open','processing','completed','partial','failed') NOT NULL DEFAULT 'open',
  locked_at DATETIME NULL,
  processed_at DATETIME NULL,
  total_count INT NOT NULL DEFAULT 0,
  processed_count INT NOT NULL DEFAULT 0,
  total_amount INT NOT NULL DEFAULT 0,
  failed_amount INT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_payout_batch_date_provider (batch_date, provider),
  KEY idx_payout_batches_status_date (status, batch_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
