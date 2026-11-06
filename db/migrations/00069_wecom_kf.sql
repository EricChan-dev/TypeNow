-- 00069: 企业微信「微信客服」消息落库与拉取游标
--
-- 背景：要把微信官方客服接进后台（src/app/api/wecom/kf/callback + /admin/support）。
-- 企业微信的客服回调本身不带消息内容，只给一个 kf_msg_or_event 事件和 cursor；
-- 真正的消息必须拿 cursor 调 cgi-bin/kf/sync_msg 增量拉，并且**同一批会被重复拉到**。
--
--   `wecom_kf_messages` —— 会话流水。msgid 唯一索引做幂等（拉取可能重叠），
--     同一 msgid 用 INSERT IGNORE 落库即可，不需要应用层加锁。
--     external_userid 是微信客服自己的外部联系人 id，**不等于** users.wechat_openid，
--     两者的映射要靠开放平台 unionid 才能建立，眼下不做强行关联。
--
--   `wecom_kf_state` —— 每个客服账号的 next_cursor。必须持久化：进程重启后丢游标
--     会导致从最新开始拉，中间消息永久丢失（sync_msg 单次上限 1000 条）。
--
-- 手工执行（仓库没有迁移执行器）：
--   mysql -u typenow -p typenow < 00069_wecom_kf.sql

CREATE TABLE IF NOT EXISTS `wecom_kf_messages` (
  `id` varchar(36) NOT NULL DEFAULT (UUID()),
  `msgid` varchar(128) NOT NULL COMMENT '企业微信消息 id，拉取去重键',
  `open_kfid` varchar(64) NOT NULL COMMENT '客服账号 id',
  `external_userid` varchar(64) NOT NULL COMMENT '客服侧外部联系人 id，≠ users.wechat_openid',
  `sender` enum('user','auto_reply','agent') NOT NULL COMMENT 'user=客户 auto_reply=自动应答 agent=人工回复',
  `msgtype` varchar(32) NOT NULL,
  `content` text COMMENT '文本内容或占位描述',
  `payload` json DEFAULT NULL COMMENT '原始报文，排查与还原菜单选择用',
  `operator_id` varchar(64) DEFAULT NULL COMMENT '人工回复的管理员 userId',
  `send_time` datetime DEFAULT NULL COMMENT '平台给的发送时间',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wecom_kf_msgid` (`msgid`),
  KEY `idx_wecom_kf_thread` (`open_kfid`,`external_userid`,`created_at`),
  KEY `idx_wecom_kf_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `wecom_kf_state` (
  `open_kfid` varchar(64) NOT NULL,
  `cursor` varchar(512) DEFAULT NULL COMMENT 'sync_msg 的 next_cursor，NULL=尚未拉取',
  `last_sync_at` datetime DEFAULT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`open_kfid`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 回滚：DROP TABLE `wecom_kf_messages`; DROP TABLE `wecom_kf_state`;
