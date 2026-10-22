-- ═══════════════════════════════════════════════════════════════════════════
-- 00051: 佣金兑换会员时长（`redeemed` 状态 + partner_redeems 流水）
--
-- 为什么：
--   个体户主体走微信商家转账有单笔 200 / 单日 200 / 单月 10 万的硬限制，
--   而「提现」并不是佣金唯一的出口。加一个「兑换会员时长」的出口有三个好处：
--     · 不经过任何支付通道，没有额度、没有手续费、没有个税问题；
--     · 用户拿到的是立刻可用的权益，比等 T+1 打款体验更好；
--     · 平台付出的是会员时长的边际成本（接近 0），不是现金。
--
--   1) partner_commissions.status 增加 'redeemed'：兑换后佣金行必须从
--      available 里消失，否则同一笔钱能既换会员又提现。
--   2) partner_redeems 记录「哪几笔佣金换了多少天」，用于审计与对账。
--      不复用 withdrawal_requests：那张表有 openid / 微信批次号 / 失败原因，
--      都是只对现金转账有意义的字段，混在一起会让后台出款统计算错。
--
-- 执行顺序：**必须先执行本 DDL，再部署新代码。**
--   旧代码不读写 'redeemed' 与 partner_redeems，DDL 先行对旧代码无影响；
--   反过来先部署新代码会报 Unknown column / Data truncated for column 'status'。
--
-- 预检查（执行前人工确认，应为 0 行）：
--   SELECT COUNT(*) FROM partner_commissions
--    WHERE status NOT IN ('cooling','available','withdrawn','clawed_back');
--
-- 校验（执行后人工运行）：
--   SHOW COLUMNS FROM partner_commissions LIKE 'status';
--   -- Type 应包含 'redeemed'
--   SHOW TABLES LIKE 'partner_redeems';
--   -- 应有 1 行
--
-- 回滚（先确认没有 redeemed 行，否则会截断数据）：
--   SELECT COUNT(*) FROM partner_commissions WHERE status = 'redeemed';  -- 必须为 0
--   DROP TABLE IF EXISTS partner_redeems;
--   ALTER TABLE partner_commissions
--     MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back')
--       COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'cooling';
--
-- 是否需要手动执行：需要
-- ═══════════════════════════════════════════════════════════════════════════

ALTER TABLE partner_commissions
  MODIFY COLUMN `status` enum('cooling','available','withdrawn','clawed_back','redeemed')
    COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'cooling'
    COMMENT '佣金状态：冷却中/可提现/已提现/已回扣/已兑换会员时长';

CREATE TABLE IF NOT EXISTS `partner_redeems` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (UUID()),
  `partner_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_fen` int NOT NULL COMMENT '本次消耗的佣金总额（分）',
  `days` int NOT NULL COMMENT '兑换到的会员天数',
  `commission_ids` text COLLATE utf8mb4_unicode_ci COMMENT '本次消耗的佣金行 id JSON 数组',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pred_partner_id` (`partner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='佣金兑换会员时长流水';
