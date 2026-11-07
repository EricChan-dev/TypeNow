-- 00069: 合伙人等级（普通 / 高级）
--
-- 背景：2026-11 用户要做「免费申请推广资格」的审批流：
--   · 审批时可以直接把人设为「高级合伙人」；
--   · 高级合伙人的**合伙人版**分佣 60%，畅学版与普通合伙人一致（首单 60% / 续签 40%）；
--   · 高级合伙人在用户端**不展示**，只用于后台与分佣计算。
--
-- 为什么单独一列而不是复用 is_partner 的取值：is_partner 是「有没有推广资格」的
-- 合规开关（见 api/partner/apply 的注释），把它改成枚举会牵动支付门禁、推广中心、
-- 提现校验等十几处判断。等级是**在资格之上**的分佣系数，两件事分开存最不容易错。
--
-- 存量数据不需要回填：DEFAULT 'standard' 就是当前所有合伙人的真实等级
-- （他们现在按 50% 结算，普通等级的定义与之完全一致）。
--
-- ⚠️ 执行顺序：**先跑本 SQL，再部署代码**。schema 一旦包含该列，
-- triggerCommission 与后台合伙人列表都会 select 它；列不存在会直接抛错，
-- 而 triggerCommission 挂在支付回调链路上。与 00067 的约束同类。
--
-- 校验：SHOW COLUMNS FROM `users` LIKE 'partner_tier';
--       SELECT partner_tier, COUNT(*) FROM `users` WHERE is_partner = 1 GROUP BY partner_tier;
--
-- 回滚（等级信息会丢失，先导出）：
-- ALTER TABLE `users` DROP COLUMN `partner_tier`;

ALTER TABLE `users`
  ADD COLUMN `partner_tier` enum('standard','senior') NOT NULL DEFAULT 'standard' AFTER `is_partner`;
