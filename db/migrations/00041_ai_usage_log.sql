-- 00041: AI 用量日志（admin 成本看板数据源）
--
-- 背景：admin 后台此前没有"哪些功能在消耗 AI"的视图。LLM 调用分散在 6 个
-- feature（ai-chat / sentence-analyze / sentence-analyze-admin /
-- preburn-knowledge / course-intro / lesson-insight），且 lib/llm.ts 的 llmCall
-- 把响应里的 usage 字段直接丢掉了，token 消耗与成本无处可查。
--
-- 口径：
--   · 每次真实发起的 LLM API 调用记一行；命中缓存不出网的路径
--     （sentence_knowledge 已有讲解等）不记行 —— 行数即"真实 AI 调用次数"。
--   · ok=0 的失败调用也记（拿不到 usage，token 记 0）：失败率本身就是
--     成本看板要回答的问题之一（重试/降级都在烧钱）。
--   · token 列来自 OpenAI 兼容响应的 usage：prompt_tokens 含缓存命中部分，
--     cache_hit_tokens 单列，未命中 = prompt - cache_hit（计价时用差值）。
--   · feature 只存稳定 key，中文名在 src/lib/ai-cost.ts 的 FEATURE_LABELS
--     维护 —— 展示文案改名不需要迁移数据。
--
-- 执行时间：2026-10-19 已在生产执行并校验（11 字段 / 3 索引 / InnoDB+utf8mb4_unicode_ci）
-- （部署脚本不含 SQL；此表为纯新增，先于代码建表即可，旧代码不写它也不受影响）

CREATE TABLE IF NOT EXISTS `ai_usage_log` (
  `id` VARCHAR(36) NOT NULL,
  `feature` VARCHAR(64) NOT NULL,
  `user_id` VARCHAR(36) NULL,
  `model` VARCHAR(64) NOT NULL,
  `prompt_tokens` INT NOT NULL DEFAULT 0,
  `completion_tokens` INT NOT NULL DEFAULT 0,
  `cache_hit_tokens` INT NOT NULL DEFAULT 0,
  `ok` TINYINT NOT NULL DEFAULT 1,
  `error_message` VARCHAR(255) NULL,
  `latency_ms` INT NULL,
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ai_usage_feature_created` (`feature`, `created_at`),
  KEY `idx_ai_usage_created` (`created_at`),
  KEY `idx_ai_usage_user_created` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 回滚：DROP TABLE IF EXISTS `ai_usage_log`;
-- 验证：SHOW CREATE TABLE ai_usage_log; —— 11 字段 / 3 索引；SHOW INDEX FROM ai_usage_log;
