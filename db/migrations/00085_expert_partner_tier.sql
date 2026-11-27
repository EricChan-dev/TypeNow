-- 00085: 增加资深合伙人等级；仅合伙人版分佣为 70%，会员卡比例不变。
-- 档位顺序：普通 50% < 高级 60% < 资深 70% < 战略 80%（只看合伙人版）。
-- 先执行本迁移，再部署允许写入 expert 的代码；存量等级和默认值不变。
-- 重复执行将重新应用相同列定义，不改变已有等级。
-- 回滚前先备份并将 expert 用户调整为 standard 或 senior，再执行：
-- ALTER TABLE `users` MODIFY COLUMN `partner_tier` enum('standard','senior','strategic') NOT NULL DEFAULT 'standard';
ALTER TABLE `users`
  MODIFY COLUMN `partner_tier` enum('standard','senior','expert','strategic') NOT NULL DEFAULT 'standard';
