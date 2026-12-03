-- 00088: 存量合伙人一次性全部提级为战略合伙人（80% 合伙人版分佣）
--
-- 背景（2026-12-04 用户决策）：
--   1. 新加入普通合伙人（partner_tier = 'standard'）的合伙人版分佣基准从 50% 上调至 60%；
--   2. 截止本次调整时刻的全部存量合伙人（is_partner = 1）统一提级为「战略合伙人」（strategic，合伙人版分佣 80%）；
--   3. 列默认值仍保持 DEFAULT 'standard'，确保此后新开通的合伙人按 60% 基准计佣。
--
-- 幂等性：仅更新当前时刻 is_partner = 1 且尚未处于 strategic 的行；注意本迁移属于时点切分数据迁移，上线执行一次即可，不要在新普通合伙人产生后重复运行。
--
-- 校验：
--   SELECT partner_tier, COUNT(*) AS cnt FROM `users` WHERE `is_partner` = 1 GROUP BY `partner_tier`;
--
-- 回滚（按 2026-12-04 执行前线上快照精确还原 6 位存量非战略合伙人的原等级）：
--   UPDATE `users` SET `partner_tier` = 'standard' WHERE `id` IN (
--     'c53bdfd4-a246-4721-b239-9579a48d4cf1',
--     '40f79afd-ee2a-44c8-864e-aa8dfbb14ec7'
--   );
--   UPDATE `users` SET `partner_tier` = 'senior' WHERE `id` IN (
--     '87c01370-ff17-4111-8cfe-9051e93f49b4',
--     'b989768f-4f98-402b-b088-ad8103d8adcb',
--     '158ebdef-6d0c-49b1-8f56-2c8d90f2a62c',
--     '8b65c8bd-5274-4f28-b434-336b0dbedcd9'
--   );

UPDATE `users`
SET `partner_tier` = 'strategic'
WHERE `is_partner` = 1
  AND `partner_tier` <> 'strategic';
