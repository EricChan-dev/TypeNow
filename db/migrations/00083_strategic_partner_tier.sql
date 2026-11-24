-- 00083: 增加战略合伙人等级；仅合伙人版分佣为 80%，会员卡比例不变。
-- 先执行本迁移，再部署允许写入 strategic 的代码；存量等级和默认值不变。
-- 重复执行将重新应用相同列定义，不改变已有等级。
-- 回滚前先备份并将 strategic 用户调整为 standard 或 senior，再执行：
-- ALTER TABLE `users` MODIFY COLUMN `partner_tier` enum('standard','senior') NOT NULL DEFAULT 'standard';
ALTER TABLE `users`
  MODIFY COLUMN `partner_tier` enum('standard','senior','strategic') NOT NULL DEFAULT 'standard';
