-- 00037
-- ① 提现流水的人工核对标记
--    `processing` 状态表示"转账请求发出去了、结果未知"（超时/5xx/验签失败），
--    需要人工登录微信商户平台核对。以前没有任何字段记录"谁核对过、核对结论"，
--    只能靠人记。加两列：handled_at（何时核对完）、handled_note（核对结论）。
--    注意：这两列**不改变资金状态**，status 仍由真实打款结果决定 ——
--    标记已处理 ≠ 把钱改成已到账，避免后台误操作直接改账。
ALTER TABLE withdrawal_requests
  ADD COLUMN handled_at DATETIME NULL AFTER completed_at,
  ADD COLUMN handled_note VARCHAR(255) NULL AFTER handled_at;

-- ② 自我邀请的风险标记类型
--    原有枚举只有 duplicate_ip / abnormal_frequency / manual，无法区分
--    "邀请人就是被邀请人本人"这一种。追加 self_referral。
ALTER TABLE partner_risk_flags
  MODIFY COLUMN flag_type ENUM('duplicate_ip','abnormal_frequency','manual','self_referral') NOT NULL;
