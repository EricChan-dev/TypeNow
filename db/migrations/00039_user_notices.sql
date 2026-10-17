-- 00039
-- 站内通知（消息中心）。
--
-- 与 notifications 表的区别（不要合并）：
--   · notifications 是**外发投递日志**：channel（template/customer_service/sms）、
--     status（pending/sent/failed/skipped）、attempts、period_key，服务于
--     "这条消息有没有发出去 / 能不能重试 / 会不会重复发"。
--   · user_notices 是**站内收件箱**：有 read_at（已读状态）和 link（站内跳转），
--     服务于"用户打开 App 能看到什么"。
-- 把两者塞进一张表会让"发送重试"和"已读"两套状态互相污染。
--
-- 触发场景（都是用户关心的钱/关系事件）：
--   invite_registered  好友通过你的邀请链接注册
--   commission_earned  你有一笔推广佣金入账（冷静期中）
--   withdraw_paid      提现已到账
--   withdraw_failed    提现失败，余额已退回
--   withdraw_review    提现结果待人工核对
--   debt_created       退款产生待抵扣的回扣
--   debt_offset        提现时抵扣了回扣
--
-- sms_* 三列记录这条通知**是否额外发了短信**（只给钱相关的两条发，见 lib/notices.ts）：
-- 短信有成本、且阿里云通知类模板只允许 8:00-20:00 发送，所以要做冷却与周上限。
CREATE TABLE IF NOT EXISTS user_notices (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  user_id VARCHAR(36) NOT NULL,
  kind VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  body VARCHAR(500) NOT NULL,
  link VARCHAR(200) NULL,
  read_at DATETIME NULL,
  sms_status ENUM('none', 'sent', 'skipped', 'failed') NOT NULL DEFAULT 'none',
  sms_error VARCHAR(300) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_un_user_read (user_id, read_at),
  KEY idx_un_created (created_at),
  KEY idx_un_sms (user_id, sms_status, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
