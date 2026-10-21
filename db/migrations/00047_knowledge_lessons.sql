-- 00047_knowledge_lessons.sql
-- 知识库文章表：4 个 DB 频道（核心语法/词汇宝典/常用句型/日常英文）的正文。
--
-- ── 为什么需要它 ─────────────────────────────────────────────────────────────
--
-- 知识库 hub 要展示 6 个频道，其中「音标」「16 时态」已有独立页面（沿用，
-- 不进这张表）；剩下 4 个频道需要可运营的内容载体：AI 先批量生成草稿、
-- 人工在 admin 审核发布，最终公开页按频道列出文章并逐篇阅读。
--
-- content 存结构化 JSON（KnowledgeSection[]，见 src/lib/knowledge-content.ts）
-- 而不是 markdown：仓库没有 markdown 渲染器，且正文要在写入前用同一份校验器
-- 挡住畸形结构（AI 生成 + 人工编辑两条写入路径共用）。
--
-- status 默认 draft —— 脚本只产草稿、绝不直接发布，避免未经审核的 AI 内容
-- 出现在公开页面。
--
-- ── 执行顺序（db/README.md 第四条）───────────────────────────────────────────
--
-- **先执行本 DDL，再部署会读写这张表的代码**（公开页 API / admin CRUD / 生成脚本）。
-- 旧代码不读不写此表 → 先执行也安全（新表对线上系统零影响）。
--
-- ── 预检 ────────────────────────────────────────────────────────────────────
--
--   SHOW TABLES LIKE 'knowledge_lessons';
--   -- 期望空集。已有行说明本文件执行过，直接跳过即可
--   （CREATE TABLE 遇已存在表会报错终止，不会破坏结构或数据）。
--   -- 全新空表，无存量数据要核对。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM knowledge_lessons;
--   SHOW INDEX FROM knowledge_lessons WHERE Key_name IN ('uk_kl_channel_slug','idx_kl_channel');
--   -- uk_kl_channel_slug：同一频道内 slug 唯一，生成脚本据此跳过重复、可重跑；
--   -- idx_kl_channel：公开页按「频道 + 已发布 + 排序」取列表。
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   DROP TABLE knowledge_lessons;
--   -- 内容是运营资料：丢了要重新生成/补录，回滚前想清楚。
--
-- 是否需要手动执行：需要（仓库没有迁移执行器，见 db/README.md）。

CREATE TABLE knowledge_lessons (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  channel_key VARCHAR(32) NOT NULL,
  slug VARCHAR(128) NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary VARCHAR(500) NULL,
  tags JSON NULL,
  minutes INT NOT NULL DEFAULT 5,
  content JSON NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  status ENUM('draft','published') NOT NULL DEFAULT 'draft',
  model VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_kl_channel_slug (channel_key, slug),
  KEY idx_kl_channel (channel_key, status, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
