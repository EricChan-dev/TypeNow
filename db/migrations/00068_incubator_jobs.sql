-- 00068: 孵化间按步记账（成本与重试的落点）
--
-- 背景：设计稿 §5/§6 要求「每个项目有 token 预算上限，超了必须人工确认才能继续」，
-- 而在此之前项目上只有一个 `llm_calls` 计数 —— 看不见 token、看不见每步花了多少、
-- 也说不清失败卡在哪一步。
--
-- 每行 = 一次"步骤执行"（不是每次 HTTP 调用）：
--   · parse    建项目时的整轮解析（内部可能分多片，行内合并记账）
--   · repair   审校台的 AI 修复（一次点击一行）
--   · transcribe / align  视频路线（V1，暂未使用，先把枚举留好）
--   · publish  发布（目前无 AI 成本，留作流程锚点）
--
-- 为什么与 `incubator_projects.llm_calls` 并存而不合并：那一列是"这个项目一共
-- 调了几次"的展示值，按项目聚合；本表是审计流水，能回答"哪一步失败、重试了几次、
-- 每次多少 token"。两者的写入点相同，冗余一点换来可追溯。
--
-- 手工执行（仓库没有迁移执行器）：
--   mysql -u typenow -p typenow < 00068_incubator_jobs.sql

CREATE TABLE IF NOT EXISTS `incubator_jobs` (
  `id` varchar(36) NOT NULL DEFAULT (UUID()),
  `project_id` varchar(36) NOT NULL,
  `step` enum('parse','repair','transcribe','align','publish') NOT NULL,
  `status` enum('running','ok','failed') NOT NULL DEFAULT 'running',
  `llm_calls` int NOT NULL DEFAULT '0' COMMENT '本步发起的模型调用次数',
  `tokens_in` int NOT NULL DEFAULT '0',
  `tokens_out` int NOT NULL DEFAULT '0',
  `cached_tokens` int NOT NULL DEFAULT '0' COMMENT '提示词缓存命中的 token（成本更低）',
  `error` varchar(500) DEFAULT NULL,
  `started_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `finished_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_job_project` (`project_id`,`started_at`),
  KEY `idx_job_step` (`step`,`started_at`),
  -- 失败排查最常用的查询：某项目某步的失败记录
  KEY `idx_job_status` (`project_id`,`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 回滚：DROP TABLE `incubator_jobs`;
