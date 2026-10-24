-- ═══════════════════════════════════════════════════════════════════════════
-- 00054: 取消佣金冷静期（当日可提、即日结）
--
-- 为什么：
--   2026-11 产品决策：佣金不再冻结 7 天，成交当日即可提现、当日发起转账。
--   代码侧（`lib/partner-rules` 的 COMMISSION_COOLING_DAYS = 0 +
--   `commissionInitialStatus()`）已经把新佣金直接写成 `available`，
--   本迁移只处理两件事：
--     1) 把库里**历史遗留**的 `cooling` 行立即解冻（否则它们最多还要等 7 天，
--        与「取消冷静期」的对外承诺不一致）；
--     2) 把列默认值从 'cooling' 改成 'available'，避免将来绕过代码直插时
--        又落回旧语义。
--
-- 对 `available_at` 用 LEAST(available_at, NOW()) 而不是统一 NOW()：
--   · 已到期的行保留原值（提现按 available_at 升序选行，先提最早的）；
--   · 未来到期的行压到当前时刻，立刻可提。
--   统一写 NOW() 会让历史行的先后顺序退化成随机 UUID 顺序。
--
-- 执行顺序：**与部署顺序无关**。
--   · 先执行 SQL：旧代码看到 available 会立即允许提现（这正是本次目标），
--     退款回扣逻辑本来就同时覆盖 cooling / available。
--   · 先部署代码：新代码不再产生 cooling，残留的历史行由
--     dashboard / commissions / withdraw 三个接口的到期解冻逻辑兜底。
--
-- 预检查（执行前人工确认；把结果记进发布记录）：
--   SELECT status, COUNT(*), SUM(commission_amount)
--     FROM partner_commissions GROUP BY status;
--   -- 关注 cooling 的行数与金额
--
-- 校验（执行后人工运行）：
--   SHOW COLUMNS FROM partner_commissions LIKE 'status';
--   -- Type 仍含 'cooling'（保留给历史/回滚），Default 应为 'available'
--   SELECT COUNT(*) FROM partner_commissions WHERE status = 'cooling';
--   -- 应为 0
--
-- 回滚：
--   默认值可以改回 'cooling'，但**不要**把已解冻的行改回 cooling ——
--   那会让用户已经看到的「可提现」余额再次消失，且没有业务理由。
--   ALTER TABLE partner_commissions
--     MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back','redeemed')
--       COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'cooling';
--
-- 是否需要手动执行：需要（仓库没有迁移执行器）
-- 结构快照：执行后按 db/README.md 的说明重新生成 schema-snapshot.sql
-- ═══════════════════════════════════════════════════════════════════════════

-- ① 历史 cooling 行立即解冻（保留已到期行的原 available_at）
UPDATE partner_commissions
   SET status = 'available',
       available_at = LEAST(available_at, NOW())
 WHERE status = 'cooling';

-- ② 新行默认即可提现
ALTER TABLE partner_commissions
  MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back','redeemed')
    COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'available';
