-- 课程孵化间（AI 创课坊）：会员自助建课的草稿与审核流。
--
-- 设计要点（见 docs/incubator-design-2026-11.md）：
--   · 草稿**不进** courses/lessons/sentences，只存在本表的 sentences_json 里；
--     审核通过时才写正式表（见 api/admin/studio/[id]/review）。
--   · text_hash 是素材指纹，用来复用同一份素材的解析结果（省掉整轮 LLM 调用）。
--   · status 走「draft → review → approved / rejected」，失败的解析留在 failed。
--
-- 手工执行（仓库没有迁移执行器）：mysql -u typenow -p typenow < 00065_incubator_projects.sql

CREATE TABLE IF NOT EXISTS `incubator_projects` (
  `id` varchar(36) NOT NULL DEFAULT (UUID()),
  `owner_id` varchar(36) NOT NULL,
  `title` varchar(255) NOT NULL,
  `source_type` enum('text','file') NOT NULL DEFAULT 'text',
  `source_name` varchar(255) DEFAULT NULL COMMENT '原始文件名（粘贴文本为空）',
  `text_hash` char(64) DEFAULT NULL COMMENT '素材 sha256，用于解析缓存',
  `raw_text` mediumtext,
  `sentences_json` json DEFAULT NULL COMMENT '草稿句：[{english,chinese,difficulty,words[]}]',
  `sentence_count` int NOT NULL DEFAULT '0',
  `status` enum('draft','review','approved','rejected','failed') NOT NULL DEFAULT 'draft',
  `cache_hit` tinyint(1) NOT NULL DEFAULT '0' COMMENT '本次解析是否命中素材缓存',
  `llm_calls` int NOT NULL DEFAULT '0',
  `error_msg` text,
  `review_note` text,
  `reviewer_id` varchar(36) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `course_id` varchar(36) DEFAULT NULL COMMENT '通过后落库的课程 id',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_incubator_owner` (`owner_id`,`created_at`),
  KEY `idx_incubator_status` (`status`,`created_at`),
  KEY `idx_incubator_hash` (`text_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
