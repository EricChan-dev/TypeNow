-- 00042_diamond_log_ai_overage.sql
-- AI 超额扣钻：diamond_logs.type 追加 'evaluate' / 'analyze'
--
-- ── 为什么需要它 ─────────────────────────────────────────────────────────────
--
-- 钻石兜底此前只有 AI 私教一条路径（type = 'chat'）。2026-10 起跟读评分与
-- AI 讲解接入同一套「会员超额 → 扣 AI_OVERAGE_DIAMOND_COST 颗钻石继续，
-- 调用失败退款」的兜底（见 src/lib/membership-benefits.ts 的
-- AI_OVERAGE_DIAMOND_COST 与 src/lib/diamond-ledger.ts）。流水必须能区分
-- 扣费来源，否则对账时分不清一条 -5 是聊天、评测还是讲解。
--
-- 记账法与 'chat' 完全一致：扣费 amount 为负数，失败退款 amount 为正数（同 type）。
--
-- ── 枚举值追加在末尾 ────────────────────────────────────────────────────────
--
-- 与 00028 的约定一致：MySQL ENUM 追加末位只改元数据（.frm），插在中间会导致
-- 已有行的枚举序号含义变化，需要重建整表。现有 6 个值的顺序保持不动。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM diamond_logs LIKE 'type';
--     -- Enum 列应含 'evaluate','analyze' 且位于末尾
--
--   -- 新值在迁移上线后才会被写入，存量行不受影响：
--   SELECT type, COUNT(*) FROM diamond_logs GROUP BY type;
--     -- evaluate / analyze 刚执行完时应为 0 行
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   ALTER TABLE diamond_logs
--     MODIFY COLUMN type ENUM('sentence','lesson_complete','course_complete',
--                             'share_invite','chat','member_grant') NOT NULL;
--
--   ⚠️ 若已产生 'evaluate'/'analyze' 流水，收缩枚举前必须先删掉这些行，
--      否则 ALTER 会失败（与 00028 回滚注释同一提醒）。
--
-- 是否需要手动执行：需要（仓库没有迁移执行器，见 db/README.md）。

ALTER TABLE diamond_logs
  MODIFY COLUMN type ENUM('sentence','lesson_complete','course_complete',
                          'share_invite','chat','member_grant',
                          'evaluate','analyze') NOT NULL;
