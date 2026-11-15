-- 00077 子单记录出款通道
--
-- 背景：提现开始支持支付宝单笔转账（payment 通道从"只有微信"变成双通道）。
-- 对账阶段要按子单决定查哪个通道的接口：父单的 payout_provider 可能被人工改过，
-- 只看父单会把微信子单送去支付宝查（必然查不到，单子就永远挂着）。
--
-- 默认 'wechat' 保证历史子单不受影响；新写入时由 payout/execute 显式赋值。

ALTER TABLE withdrawal_transfers
  ADD COLUMN provider ENUM('wechat','alipay') NOT NULL DEFAULT 'wechat' AFTER withdrawal_id;

CREATE INDEX idx_wt_provider_state ON withdrawal_transfers (provider, state);
