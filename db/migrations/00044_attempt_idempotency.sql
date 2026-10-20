-- 00044_attempt_idempotency.sql
-- 学习链路幂等凭证：practice_records.attempt_id + review_queue.last_attempt_id
--               + subscriptions.payment_order_id 唯一索引（审计遗留项兜底）
--
-- ── 为什么需要它 ─────────────────────────────────────────────────────────────
--
-- 学习/复习接口此前对「响应丢失后的重放」毫无防御：
--   · /api/practice/record 直接 INSERT —— 重放一次练习量翻倍（它是首页周统计、
--     学习档案的唯一数据源）；
--   · /api/review/complete 直接推进 SM2 —— 重放一次 reviewCount +1、间隔多顺延
--     一次、复习日程漂移。
-- 前端检查点（review-submission.ts）重试时重放同一请求体，但重放必须由服务端
-- 判定为 no-op 才是真正的 exactly-once。
--
-- 修法：客户端每次尝试生成一个 attemptId（UUID），两个接口都携带；
--   · practice_records 加 (user_id, attempt_id) 唯一键，撞键 = 已记过；
--   · review_queue 加 last_attempt_id，/api/review/complete 用
--     (last_attempt_id IS NULL OR <> attemptId) 条件更新，受影响 0 行 = 已记过
--     （MySQL 条件更新原子，并发重放也只有一次能命中）。
--
-- ── 执行顺序（db/README.md 第四条）───────────────────────────────────────────
--
-- 代码（practice/record、review/complete 两个路由）依赖新列 →
-- **先执行本 DDL，再部署代码**。顺序反了这两个接口会直接 500（未知列）。
-- 老代码 + 新列无害：新增列都可空，老代码不写不读。
--
-- ── 存量数据检查（唯一索引的前置条件）───────────────────────────────────────
--
-- uq_subscriptions_payment_order 会因存量重复而建失败。理论上 activateSubscription
-- 是 payment_order_id 的唯一写入方且自身按单号幂等，重复行只可能来自它修复前的
-- 并发窗口。先跑：
--
--   SELECT payment_order_id, COUNT(*) c, GROUP_CONCAT(id ORDER BY created_at) ids
--   FROM subscriptions
--   WHERE payment_order_id IS NOT NULL
--   GROUP BY payment_order_id HAVING c > 1;
--
--   SELECT user_id, COUNT(*) c, GROUP_CONCAT(id) ids
--   FROM practice_records GROUP BY user_id;  -- attempt_id 尚为空，恒不冲突
--
-- 若 subscriptions 有重复：逐组人工核对哪条是真实开通（通常留 created_at 最早的
-- active 行，其余改 status='expired' 并备注），清零后重跑本文件。
-- practice_records / review_queue 的新列全为 NULL，唯一键均不受影响
-- （MySQL 唯一索引允许多个 NULL）。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM practice_records LIKE 'attempt_id';
--   SHOW COLUMNS FROM review_queue LIKE 'last_attempt_id';
--   SHOW INDEX FROM practice_records WHERE Key_name = 'uq_practice_records_user_attempt';
--   SHOW INDEX FROM subscriptions WHERE Key_name = 'uq_subscriptions_payment_order';
--   -- e2e 库由 drizzle-kit push 从 schema.ts 生成，无需本文件。
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   ALTER TABLE practice_records DROP KEY uq_practice_records_user_attempt;
--   ALTER TABLE practice_records DROP COLUMN attempt_id;
--   ALTER TABLE review_queue DROP COLUMN last_attempt_id;
--   ALTER TABLE subscriptions DROP KEY uq_subscriptions_payment_order;
--
-- 是否需要手动执行：需要（仓库没有迁移执行器，见 db/README.md）。

ALTER TABLE practice_records
  ADD COLUMN attempt_id VARCHAR(36) NULL;

ALTER TABLE practice_records
  ADD UNIQUE KEY uq_practice_records_user_attempt (user_id, attempt_id);

ALTER TABLE review_queue
  ADD COLUMN last_attempt_id VARCHAR(36) NULL;

ALTER TABLE subscriptions
  ADD UNIQUE KEY uq_subscriptions_payment_order (payment_order_id);
