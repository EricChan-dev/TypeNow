-- ═══════════════════════════════════════════════════════════════════════════
-- 00045: 提现资金处置动作（批次 B）
--
-- 为什么：
--   admin 端要对 processing 提现单执行「确认到账 / 确认未打款」处置：
--   · handled_by 记录处置人（requireAdmin 返回的 userId），与 handled_at/handled_note
--     一起构成行级审计；
--   · claimed_commission_ids 在发起提现时把本次占用的佣金行 id 序列化为 JSON
--     落库，处置「未打款」时只回滚这些行 —— 没有它，粗粒度按 (partner_id,
--     status='withdrawn') 回滚会把历史上已打款批次的佣金也退回 available，
--     造成重复提现。
--
-- 执行顺序：必须先在数据库执行本 DDL，再部署新代码。
--   两列均可 NULL，旧代码不读写它们，DDL 先行对旧代码无影响；
--   反过来先部署新代码（withdraw 路由会写 claimed_commission_ids）会直接报未知列。
--
-- 预检查：无需预检查。withdrawal_requests 存在于所有环境，且不存在同名列
--   （00037 只加过 handled_at / handled_note）。
--
-- 校验（执行后人工运行）：
--   SHOW COLUMNS FROM withdrawal_requests LIKE 'claimed_commission_ids';
--   SHOW COLUMNS FROM withdrawal_requests LIKE 'handled_by';
--   -- 两行均应为 NULL 默认
--
-- 回滚：
--   ALTER TABLE withdrawal_requests
--     DROP COLUMN claimed_commission_ids,
--     DROP COLUMN handled_by;
--
-- 是否需要手动执行：需要
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE withdrawal_requests
  ADD COLUMN claimed_commission_ids TEXT NULL
    COMMENT '发起提现时占用的佣金行 id JSON 数组；处置「确认未打款」时按它精确回滚佣金',
  ADD COLUMN handled_by VARCHAR(36) NULL
    COMMENT '资金处置操作人（admin user id），与 handled_at/handled_note 构成行级审计';
