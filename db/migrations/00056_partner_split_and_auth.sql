-- ═══════════════════════════════════════════════════════════════════════════
-- 00056: 免确认授权 + 自动拆单（一笔提现 → 多笔转账）
--
-- 为什么：
--   微信「商家转账」的单笔限额固定为 ¥200，且**没有提额途径**（商户平台里
--   「当前最高可修改至 ¥200」）。而我们的佣金行是整行占用的（一行 = 一笔佣金 =
--   一次提现），所以一笔 ¥344.5 的合伙人佣金在今天永远提不出来：单笔超限，
--   又不允许拆行。唯一的出路是「一笔提现单 → 多笔转账单」。
--
--   但拆成 N 笔之后，若仍是「用户确认收款」模式，用户就得在微信里点 N 次确认，
--   且任一笔 24 小时未确认即关单退资金 —— 体验不可接受。所以同时引入
--   「用户授权免确认收款」：授权一次（长期有效），之后所有转账静默到账。
--
-- 两张表：
--   1) withdrawal_transfers              —— 提现单 1:N 转账单，每笔 ≤ 单笔上限
--   2) partner_transfer_authorizations   —— 免确认收款授权（按场景绑定）
--
-- ⚠️ 授权是**按 transfer_scene_id 绑定**的：在 1000（现金营销）上拿到的授权，
--    切到 1005（佣金报酬）后全部作废、需要重新授权。所以上线顺序必须是
--    「先报备 1005 → 切场景 → 再开放授权」，不要在 1000 上给用户做授权。
--
-- 本迁移只建表、不写数据。1005 报备通过前，代码走 `WECHAT_PAY_TRANSFER_SCENE`
-- 开关，两张表可以先建着不启用（旧路径不读它们）。
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS `withdrawal_transfers` (
  `id`             VARCHAR(36)  NOT NULL,
  `withdrawal_id`  VARCHAR(36)  NOT NULL,
  -- 同一笔提现内的第几笔（1 起），用于稳定排序与幂等重放
  `seq`            INT          NOT NULL,
  -- 微信要求：≤32 位、只含数字与大小写字母、商户系统内唯一
  `out_bill_no`    VARCHAR(32)  NOT NULL,
  `amount`         INT          NOT NULL,
  -- ACCEPTED / PROCESSING / TRANSFERING / SUCCESS / FAIL / CANCELLED
  `state`          VARCHAR(32)  NULL,
  `wx_transfer_id` VARCHAR(64)  NULL,
  `fail_reason`    TEXT         NULL,
  `created_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wt_out_bill_no` (`out_bill_no`),
  UNIQUE KEY `uk_wt_withdrawal_seq` (`withdrawal_id`, `seq`),
  KEY `idx_wt_withdrawal` (`withdrawal_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `partner_transfer_authorizations` (
  `id`                  VARCHAR(36)  NOT NULL,
  `partner_id`          VARCHAR(36)  NOT NULL,
  `openid`              VARCHAR(100) NOT NULL,
  -- 商户侧授权单号（≤32，数字/字母，唯一；一个用户账号对应一个生效中的授权）
  `out_authorization_no` VARCHAR(32) NOT NULL,
  -- 微信侧授权单号，授权成功后才有；发起转账时二选一必填
  `authorization_id`    VARCHAR(32)  NULL,
  -- WAIT_USER_CONFIRM / TAKING_EFFECT / CLOSED
  `state`               VARCHAR(32)  NOT NULL,
  -- 授权绑定的转账场景；与当前场景不一致的授权不能用于转账
  `scene_id`            VARCHAR(36)  NOT NULL,
  `created_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at`          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pta_out_authorization_no` (`out_authorization_no`),
  KEY `idx_pta_partner_state` (`partner_id`, `state`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
