-- 00078 邀请码统一为 5 位数字（含存量用户）
--
-- 背景：2026-11 产品要求「网站的邀请码都改为五位数字，包括存量用户」。
-- 之前是 32 字符集 × 8 位（例如 2GLM3R8Y），用户抄不下来、口头传播必错；
-- 现在统一 00000–99999（**允许前导 0**），代码侧见 src/lib/subscription.ts 的
-- generateInviteCode / INVITE_CODE_LENGTH。
--
-- 纯数据迁移，无结构变更：users.invite_code 仍是 varchar(12) + 唯一索引，
-- 5 位数字直接写进去即可（不缩列，避免重建唯一索引、避免 e2e 的 drizzle-kit push
-- 与生产结构漂移）。
--
-- 执行顺序（两种都安全，推荐 A）：
--   A. 先跑本 SQL，再部署代码。老码一次全换掉，不会有新旧混存窗口。
--      代价：部署前这几分钟里，新注册用户仍会拿到旧代码生成的 8 位码 ——
--      再跑一遍本文件即可（脚本幂等，只改不是 5 位数字的行）。
--   B. 先部署代码，后跑 SQL。老用户手里还是 8 位码，仍能绑、仍能归因
--      （/api/invite/bind 的 CODE_RE 故意宽放成 4~12 位字母数字）。
--
-- 一次性全换的后果（需求本身带来的，不是 bug）：
--   · 已发出去的 /ref/<老码> 链接立刻失效 —— 老码在库里不再存在，
--     /ref/[code] 查不到人就不会写 ref_code cookie；
--   · 已打印/已发出的老海报同样失效，需要重新生成。
--
-- ⚠️ 2026-11 追加：下面的乘法置换虽然不重复，但按 id 线性推进（相邻用户恰好差 7919），
--    用户认为「看得出顺序」。存量码已由 `00079_invite_code_shuffle.sql` 用全域洗牌重发；
--    本文件保留原样作为执行记录 —— 后续只想给「不是 5 位数字」的行补码时重跑它仍然幂等。
--
-- 发号方式：模 10 万的乘法置换 n → (7919·n + 137) mod 100000。
--   7919 是质数且与 100000 = 2^5·5^5 互质，所以 n = 0,1,2,… 的结果两两不同 ——
--   一条 UPDATE 就能保证不撞唯一索引，不需要「生成-重试」循环；
--   同时又不像 10000,10001,10002… 那样连号（连号会把「谁先注册」摆在码面上）。
--
-- 幂等：只处理 invite_code 不是 5 位数字的行，重复执行不会改动任何数据。
--
-- ⚠️ 执行前先确认库里没有 5 位数字的码（预期 0 行）：
--   SELECT COUNT(*) FROM users WHERE invite_code REGEXP '^[0-9]{5}$';   -- 预期 0
--   若有（例如手工发过），下面的置换不会避让，唯一索引会报 1062；
--   先记下这几行，跑完再给它们补一个没被占用的码。
--
-- 执行后校验：
--   SELECT COUNT(*) FROM users WHERE invite_code IS NOT NULL;             -- 迁移前后应相等
--   SELECT COUNT(*) FROM users WHERE invite_code REGEXP '^[0-9]{5}$';     -- 应等于上一行
--   SELECT COUNT(DISTINCT invite_code) FROM users WHERE invite_code IS NOT NULL;  -- 应等于上一行
--
-- 回滚：码是随机发放的，脚本不保留旧值 —— 要能回滚就先备份：
--   CREATE TABLE users_invite_code_backup_00078 AS
--     SELECT id, invite_code FROM users WHERE invite_code IS NOT NULL;
--   回滚：
--   UPDATE users u JOIN users_invite_code_backup_00078 b ON b.id = u.id
--     SET u.invite_code = b.invite_code;
--   DROP TABLE users_invite_code_backup_00078;
--   注意回滚后「迁移期新发的 5 位码」会变回 8 位，海报/链接同样再失效一次。

CREATE TEMPORARY TABLE `tmp_invite_codes_00078` (
  `user_id` varchar(36) NOT NULL,
  `new_code` char(5) NOT NULL,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `uniq_new_code` (`new_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO `tmp_invite_codes_00078` (`user_id`, `new_code`)
SELECT
  `id`,
  LPAD(MOD(7919 * (ROW_NUMBER() OVER (ORDER BY `id`) - 1) + 137, 100000), 5, '0')
FROM `users`
WHERE `invite_code` IS NOT NULL
  AND `invite_code` <> ''
  AND `invite_code` NOT REGEXP '^[0-9]{5}$';

UPDATE `users` `u`
JOIN `tmp_invite_codes_00078` `t` ON `t`.`user_id` = `u`.`id`
SET `u`.`invite_code` = `t`.`new_code`;

DROP TEMPORARY TABLE `tmp_invite_codes_00078`;
