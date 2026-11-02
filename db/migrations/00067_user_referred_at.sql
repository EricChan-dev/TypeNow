-- 00067: 记录邀请关系的**绑定时刻**（支持「注册后补绑」）
--
-- 背景：2026-11-02 起，没有上级的用户可以在个人设置 / 首页个人中心里
-- 补填一次邀请码。补绑时注册时间可能已经很早，若仍用 created_at 算
-- 90 天归因窗口，这个功能对老用户等于没做（绑完立刻判过期）。
-- 所以窗口起点改为 `referred_at ?? created_at`。
--
-- 存量数据保持 NULL 即可：它们都是注册时自动归因的关系，
-- 回落到 created_at 后行为与改动前完全一致，**不需要回填**。
--
-- ⚠️ 执行顺序：**先跑本 SQL，再部署代码**。
-- schema 一旦包含该列，注册链路、triggerCommission、/api/auth/me 都会 select 它；
-- 列不存在会直接抛错，而这三条是全站最不能坏的路（注册 + 支付回调 + 首屏）。
-- 这与 00051（partner_redeems）的约束是同一类，见 docs/partner-payout-2026-10.md §5.1。

ALTER TABLE `users`
  ADD COLUMN `referred_at` datetime DEFAULT NULL AFTER `referred_by`;

-- 校验：列已存在且默认 NULL
-- SHOW COLUMNS FROM `users` LIKE 'referred_at';
-- SELECT COUNT(*) FROM `users` WHERE `referred_at` IS NOT NULL;  -- 预期 0
--
-- 回滚（确认无补绑数据后；有数据则先导出）：
-- ALTER TABLE `users` DROP COLUMN `referred_at`;
