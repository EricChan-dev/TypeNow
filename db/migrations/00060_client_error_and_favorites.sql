-- ═══════════════════════════════════════════════════════════════════════════
-- 00060: 补记两张「线上早已存在、却没有建表迁移」的表
--
-- 为什么：
--   2026-10-26 按 db/README.md 重出结构快照时发现，线上 56 张表里有 18 张
--   不在 schema-snapshot.sql 里（那次已全部补齐）。其中 15 张能对应到
--   00034～00056 的迁移文件，剩下这两张**对不上任何迁移**：
--     · client_error_reports  —— 前端错误上报（/api/client-error 在写）
--     · sentence_favorites    —— 句子 / 练习项收藏
--   它们是当初直接对线上建的表，DDL 没落到仓库。后果：谁照着 db/migrations/
--   从零重建一个库，这两个功能都会因「表不存在」而 500 —— 而代码和
--   src/lib/db/schema.ts 里都写着它们「应该存在」。
--
-- 本文件**只补记录，不改线上结构**。两张表线上早已有数据、早已在跑。
--
-- 幂等：两条都带 `IF NOT EXISTS`。线上已有 → 语句直接跳过、affected = 0，
--   既不报 1050（Table already exists），也不碰现有数据。
--   注意这与 00058 / 00059 不同：那两条 ADD COLUMN 在 MySQL 8 里不支持
--   IF NOT EXISTS，重复执行会整条失败。
--
-- 执行顺序：顺序无关，**也可以不执行**（线上结构已经就位）。
--   它的价值在「重建库」和「审计」，不在部署。
--
-- ⚠️ e2e 不受影响：测试库由 `drizzle-kit push` 从 src/lib/db/schema.ts 生成，
--   这两张表在 schema.ts 里本来就有定义，push 一直建得出来 ——
--   所以这个缺口只在「手工重建线上库」时才会暴露，也正因如此一直没被发现。
--
-- 回滚：生产上**不要** DROP（两张表都有真实用户数据）。
--   重建库场景的回滚：
--     DROP TABLE IF EXISTS sentence_favorites, client_error_reports;
--
-- 结构快照：已同步（db/schema-snapshot.sql 于 2026-10-26 全量重出，含这两张表）。
-- ═══════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS `sentence_favorites` (
  `id`            VARCHAR(36)  NOT NULL DEFAULT (UUID()),
  `user_id`       VARCHAR(36)  NOT NULL,
  -- 存的是**练习项 id**，可能带 `_c<order>` 后缀（分块句展开后最长 39 字符）。
  -- 与 pronunciation_scores.sentence_id 同一个口径（见 00033）——
  -- 写小成 36 就会在存分块句时溢出，所以这里必须是 64。
  `sentence_id`   VARCHAR(64)  NOT NULL,
  `course_id`     VARCHAR(36)  NULL,
  `lesson_id`     VARCHAR(36)  NULL,
  -- 句子原文快照：原句被改 / 删之后，收藏夹里仍能看到当时收藏的内容
  `sentence_text` TEXT         NULL,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_favorite_user_sentence` (`user_id`, `sentence_id`),
  KEY `idx_favorite_user_time` (`user_id`, `created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `client_error_reports` (
  `id`         BIGINT       NOT NULL AUTO_INCREMENT,
  `user_id`    VARCHAR(36)  NULL,
  `url`        VARCHAR(500) NULL,
  `user_agent` VARCHAR(300) NULL,
  `name`       VARCHAR(120) NULL,
  `message`    VARCHAR(1000) NOT NULL,
  `stack`      TEXT         NULL,
  -- Next.js 错误边界给的 digest，用来把同一条报错在日志里对齐
  `digest`     VARCHAR(120) NULL,
  `source`     VARCHAR(40)  NULL,
  `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_client_errors_created` (`created_at`),
  KEY `idx_client_errors_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ── 执行后自检 ────────────────────────────────────────────────────────────────
-- SELECT table_name, table_collation FROM information_schema.tables
--  WHERE table_schema='typenow'
--    AND table_name IN ('sentence_favorites','client_error_reports');
--   → 两行，collation 均为 utf8mb4_unicode_ci
