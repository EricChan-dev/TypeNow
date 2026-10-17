-- 00038
-- 退款回扣产生的「欠款」。
--
-- 背景：退款时会把对应佣金从 cooling/available 改成 clawed_back（钱没付出去，直接抹掉）。
-- 但佣金**已经被提现**的情况以前无解：钱早就打到推广员微信了，只把状态改成
-- clawed_back 等于假装没收过那笔钱，平台自己吞掉损失。
--
-- 协议里承诺的是「从可提现余额中扣除」——这张表就是把这句话落地：
--   ① 退款命中已提现的佣金 → 记一条欠款；
--   ② 下次提现时先从可提现余额里抵扣，抵扣完才把剩下的打给用户；
--   ③ settled_at / settled_withdrawal_id 记录"哪次提现抵掉的"，便于对账。
--
-- 幂等：(order_id, partner_id) 唯一 —— 同一订单重复退款不会记两次欠款。
CREATE TABLE IF NOT EXISTS partner_debts (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  partner_id VARCHAR(36) NOT NULL,
  order_id VARCHAR(36) NOT NULL,
  amount INT NOT NULL,
  reason VARCHAR(255) NULL,
  settled_at DATETIME NULL,
  settled_withdrawal_id VARCHAR(36) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uniq_pd_order (order_id, partner_id),
  KEY idx_pd_partner (partner_id),
  KEY idx_pd_settled (settled_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
