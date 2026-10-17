-- 00040
-- 退款流水。
--
-- 为什么单独一张表而不是给 payment_orders 加状态：
--   · payment_orders.status 是订单生命周期（pending/paid/expired/cancelled），
--     加 'refunded' 需要改枚举，而且无法承载"退款单号 / 微信退款单 / 操作人 /
--     原因 / 退款时的状态"这些信息；
--   · 退款是**可审计的资金动作**，必须能回答"谁在什么时候、因为什么、退了多少"。
--
-- 幂等：(order_id) 唯一 —— 同一笔订单只允许发起一次退款。
-- out_refund_no 也唯一（微信要求商户退款单号唯一，重复会以"单号重复"拒绝）。
CREATE TABLE IF NOT EXISTS payment_refunds (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  order_id VARCHAR(36) NOT NULL,
  subscription_id VARCHAR(36) NULL,
  user_id VARCHAR(36) NOT NULL,
  out_refund_no VARCHAR(64) NOT NULL,
  wx_refund_id VARCHAR(64) NULL,
  amount INT NOT NULL,
  status ENUM('processing', 'success', 'failed') NOT NULL DEFAULT 'processing',
  reason VARCHAR(255) NULL,
  operator_id VARCHAR(36) NULL,
  error VARCHAR(500) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_pr_order (order_id),
  UNIQUE KEY uniq_pr_out_refund_no (out_refund_no),
  KEY idx_pr_status (status),
  KEY idx_pr_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
