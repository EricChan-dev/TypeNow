-- 00043_diamond_writeoff.sql
-- 注销冲销：diamond_logs.type 追加 'writeoff'，并为存量已注销用户补冲销流水
--
-- ── 为什么需要它 ─────────────────────────────────────────────────────────────
--
-- 自助注销（src/lib/account-deletion.ts 的 anonymizedProfile()）会把
-- users.diamonds 直接清零，但**不写任何流水**。于是账本出现永久漂移：
-- 「流水合计 ≠ 当前余额」，而且永远无法对平——已注销账号不会再有新流水
-- 来解释这笔差额。生产库已出现一例（用户「已注销用户」：余额 0，
-- 流水合计 +712 = sentence 542 + share_invite 30 + member_grant 150 - chat 10）。
--
-- 修法：注销清零余额的同时补一条 amount = -余额、type = 'writeoff' 的冲销
-- 流水（与退款同构：负数冲正、同 type 可追溯），让「流水合计 = 余额」恒成立。
-- 本迁移负责两件事：加枚举值 + 给存量漂移账号补历史冲销行。
--
-- ── 枚举值追加在末尾 ────────────────────────────────────────────────────────
--
-- 与 00028 / 00042 的约定一致：MySQL ENUM 追加末位只改元数据（.frm），插在
-- 中间会导致已有行的枚举序号含义变化，需要重建整表。现有 8 个值的顺序不动。
--
-- ── 存量修复的范围判定 ──────────────────────────────────────────────────────
--
-- 「已注销用户」用匿名化签名识别（而非硬编码 id）：name = '已注销用户' 且
-- phone / email 均为 NULL（注销必然清空这三者，见 anonymizedProfile()），
-- 再加 diamonds = 0 兜底。只对「流水合计 ≠ 0」的账号补行（HAVING s <> 0），
-- 可重复执行不产生重复冲销（补完后合计为 0，不再命中）。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM diamond_logs LIKE 'type';
--     -- Enum 列应含 'writeoff' 且位于末尾
--
--   SELECT l.user_id, SUM(l.amount) s, u.diamonds
--   FROM diamond_logs l JOIN users u ON u.id = l.user_id
--   WHERE u.name = '已注销用户' AND u.phone IS NULL AND u.email IS NULL
--   GROUP BY l.user_id, u.diamonds;
--     -- 执行后每个已注销账号的 s 应等于 u.diamonds（0）
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   DELETE FROM diamond_logs WHERE type = 'writeoff';
--   ALTER TABLE diamond_logs
--     MODIFY COLUMN type ENUM('sentence','lesson_complete','course_complete',
--                             'share_invite','chat','member_grant',
--                             'evaluate','analyze') NOT NULL;
--
-- 是否需要手动执行：需要（仓库没有迁移执行器，见 db/README.md）。

ALTER TABLE diamond_logs
  MODIFY COLUMN type ENUM('sentence','lesson_complete','course_complete',
                          'share_invite','chat','member_grant',
                          'evaluate','analyze','writeoff') NOT NULL;

INSERT INTO diamond_logs (user_id, amount, type, streak)
SELECT t.uid, -t.s, 'writeoff', 0
FROM (
  SELECT l.user_id AS uid, SUM(l.amount) AS s
  FROM diamond_logs l
  JOIN users u ON u.id = l.user_id
  WHERE u.name = '已注销用户' AND u.phone IS NULL AND u.email IS NULL
    AND u.diamonds = 0
  GROUP BY l.user_id
  HAVING s <> 0
) t;
