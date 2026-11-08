-- 00071: AI 口语对练按「局」计数，用于每日额度与首页指标
--
-- 为什么单独建表而不是复用 ai_chat_logs：两者计费口径不同 —— 站内助手按
-- 「每条提问」计次，AI 口语按「一局对话」计次；混表后统计必须靠 feature
-- 过滤，且一次口语练习会产生 5 条助手日志，权益页的「每天 N 次对话」会
-- 被放大 5 倍。
--
-- 唯一键 (user_id, conversation_id) 让客户端重试同一局不会重复计数。
-- 不存对话原文，只存主题/助教/难度，用于运营分析。

CREATE TABLE IF NOT EXISTS `ai_talk_logs` (
  `id` varchar(36) NOT NULL DEFAULT (UUID()),
  `user_id` varchar(36) NOT NULL,
  `conversation_id` varchar(36) NOT NULL,
  `topic_id` varchar(32) NOT NULL,
  `persona_id` varchar(32) NOT NULL,
  `level_id` varchar(8) NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ai_talk_user_conversation` (`user_id`, `conversation_id`),
  KEY `idx_ai_talk_user_created` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- 校验：
-- SHOW TABLES LIKE 'ai_talk_logs';
-- SELECT COUNT(*) FROM ai_talk_logs;
