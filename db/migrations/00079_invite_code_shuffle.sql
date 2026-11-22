-- 00079 邀请码洗牌：把已发的 5 位码重新乱序分配
--
-- 背景：00078 把存量码换成 5 位数字时用的是**乘法置换** (7919·n + 137) mod 100000 ——
-- 保证不撞唯一索引，但它是「按 id 线性推进」的：先注册的相邻两个用户，码恰好相差
-- 7919（137 → 8056 → 15975 …）。看单个码没问题，连着看两个就暴露了注册顺序，
-- 用户明确要求「乱序数字，不要顺序」。本文件用**全空间随机置换**重发一遍。
--
-- 做法：把 00000–99999 全部 10 万个码按 RAND() 洗牌成一张池子表，再按「用户 id
-- 随机排序」的顺序从池子里依次取 —— 一次 JOIN 就完成「随机且互不重复」：
--   · 互不重复：池子表对 code 建了唯一索引，每个码只会被取走一次；
--   · 乱序：两次 RAND() 都不依赖 id/created_at，与注册先后无关。
-- 这比「逐行随机 + 冲突重试」简单得多，也不会有重试耗尽的失败路径。
--
-- ⚠️ 这是一次性洗牌：每执行一次，所有用户的码都会换成另一套随机码。
--    **不要重复执行**（00078 是幂等的，本文件不是）。
--    如果只是为了给「部署前用旧代码注册的用户」补 5 位码，重跑 00078 即可 ——
--    它只处理「不是 5 位数字」的行，不会再洗掉已经发出去的码。
--
-- 执行前：
--   SELECT COUNT(*) FROM users WHERE invite_code IS NOT NULL AND invite_code <> '';  -- 记录，执行后应相等
--   SELECT id, invite_code FROM users ORDER BY id;                                   -- 备份（回滚用）
--
-- 执行后校验（三行结果必须相等）：
--   SELECT COUNT(*) FROM users WHERE invite_code IS NOT NULL AND invite_code <> '';
--   SELECT COUNT(*) FROM users WHERE invite_code REGEXP '^[0-9]{5}$';
--   SELECT COUNT(DISTINCT invite_code) FROM users WHERE invite_code IS NOT NULL;
--
-- 回滚：码是随机重发的，脚本不留旧值 —— 执行前把 id → invite_code 导出成文件
-- （或 CREATE TABLE users_invite_code_backup_00079 AS SELECT id, invite_code FROM users），
-- 回滚时按 id 回写即可。回滚后海报/链接会再失效一次。
--
-- 代价（与 00078 相同）：已发出的 /ref/<旧码> 链接与已打印的海报立刻失效，需要重发。

SET SESSION cte_max_recursion_depth = 200000;

CREATE TEMPORARY TABLE `tmp_invite_pool_00079` (
  `idx` int NOT NULL,
  `code` char(5) NOT NULL,
  PRIMARY KEY (`idx`),
  UNIQUE KEY `uniq_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 10 万个码全域洗牌。`seq` 只负责造 0..99999，`ORDER BY RAND()` 决定它们在池子里的位置。
INSERT INTO `tmp_invite_pool_00079` (`idx`, `code`)
WITH RECURSIVE `seq` (`n`) AS (
  SELECT 0
  UNION ALL
  SELECT `n` + 1 FROM `seq` WHERE `n` + 1 < 100000
)
SELECT ROW_NUMBER() OVER (ORDER BY RAND()) - 1, LPAD(`n`, 5, '0') FROM `seq`;

CREATE TEMPORARY TABLE `tmp_invite_assign_00079` (
  `user_id` varchar(36) NOT NULL,
  `new_code` char(5) NOT NULL,
  PRIMARY KEY (`user_id`),
  UNIQUE KEY `uniq_new_code` (`new_code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 用户也先随机排序，再按序号取池子：与注册时间完全解耦。
INSERT INTO `tmp_invite_assign_00079` (`user_id`, `new_code`)
SELECT `u`.`id`, `p`.`code`
FROM (
  SELECT `id`, ROW_NUMBER() OVER (ORDER BY RAND()) - 1 AS `rn`
  FROM `users`
  WHERE `invite_code` IS NOT NULL AND `invite_code` <> ''
) `u`
JOIN `tmp_invite_pool_00079` `p` ON `p`.`idx` = `u`.`rn`;

-- 先把要换的码清空再写新码：新码池里包含「别人当前正占着」的码，直接一步 UPDATE
-- 会在中途撞唯一索引（A 要的码还在 B 身上、B 还没来得及改）。列可空，所以清空安全。
START TRANSACTION;

UPDATE `users`
SET `invite_code` = NULL
WHERE `invite_code` IS NOT NULL AND `invite_code` <> '';

UPDATE `users` `u`
JOIN `tmp_invite_assign_00079` `t` ON `t`.`user_id` = `u`.`id`
SET `u`.`invite_code` = `t`.`new_code`;

COMMIT;

DROP TEMPORARY TABLE `tmp_invite_assign_00079`;
DROP TEMPORARY TABLE `tmp_invite_pool_00079`;
