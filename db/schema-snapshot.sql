-- ============================================================================
-- TypeNow 生产库 MySQL 结构快照（仅结构，无数据）
--
-- 为什么仓库里需要这份文件：
--   本项目在 Supabase 时期留下的 10 个迁移文件其实是 **PostgreSQL** DDL
--   （UUID / gen_random_uuid() / JSONB / auth.users / CREATE POLICY），
--   对当前 MySQL 库完全不可用，已被删除。删除后仓库里就没有 SQL 级别的
--   结构记录了 —— 那份记录由本文件接管。
--
-- 权威顺序（重要）：
--   1. src/lib/db/schema.ts        —— 日常改结构的地方（Drizzle 定义）
--   2. 本文件                       —— 线上实际结构的只读快照，用于比对
--   3. db/migrations/*.sql         —— 已对线上执行过的增量 DDL
--   e2e 测试库由 `drizzle-kit push` 从 schema.ts 生成，不走 migrations/，
--   所以 schema.ts 与 migrations/ 必须同步改（见 db/README.md）。
--
-- 生成方式（只读，不会改库）：
--   在服务器上以 .env.local 里的 DATABASE_URL 执行
--     mysqldump --no-data --skip-comments --single-transaction --routines --triggers typenow
--   然后把 ` AUTO_INCREMENT=<数字>` 去掉（本文件已做）：
--     自增计数器是**数据**不是结构，每次导出都会变（analytics_events 从 259 变成 266
--     只是因为线上又来了几条埋点）。留着它，每次重新生成的 diff 里都会混进这种噪音，
--     真正的结构改动反而容易被看漏 —— 这份文件只该记录结构。
--
-- 生成时间：2026-10-26（00059 之后）
-- 对应迁移：00009 / 00011 ～ 00059 全部已应用
--   · 00024 analytics_events.visitor_id
--   · 00025 task_logs 每日唯一约束限定回分享任务
--   · 00026 ai_chat_logs AI 私教对话日志
--   · 00027 coins（双货币：coin_logs + users.coins + check_in_goal）
--   · 00028 member_daily_grant（diamond_logs.type + grant_day）
--   · 00029 quarterly_plan（两处 enum 追加 quarterly）
--   · 00030 textbook_version（courses.textbook_version）
--   · 00031 sentence_search（sentences.search_text + FULLTEXT ngram）
--   · 00032 lifecycle_notifications（notifications 表 + users 两个退订/到期列）
--   · 00033 pronunciation_scores（跟读评分，**按练习项**一行，sentence_id VARCHAR(64)）
--   · 00051 partner_redeem（partner_commissions.status 追加 redeemed）
--   · 00054 partner_no_cooling（status 默认值 cooling → available）
--   · 00055 tts_cache_audio_data_mediumtext（audio_data TEXT → MEDIUMTEXT）
--   · 00056 partner_split_and_auth（withdrawal_transfers + partner_transfer_authorizations）
--   · 00058 practice_completed_rounds（completed_rounds + first_completed_at）
--   · 00059 practice_session_round_token（last_round_id）
--
-- ⚠️ 2026-10-26 这次是**全量重出**，diff 里多出的表都不是新增，而是补记：
--   00033 之后每次迁移只手工改过单行（例如 00055 只改了 audio_data 一行），
--   从没按上面的命令整份重生成，于是 00034～00050 建的表（study_plans、
--   knowledge_lessons、user_notices、partner_debts …）一直没进本文件。
--   它们早就在线上存在，业务一直在用。
--
-- 已知缺口（线上真实存在，但没有对应迁移文件，重建库时会漏）：
--   · `client_error_reports`（前端错误上报）
--   · `sentence_favorites`（句子收藏）
--   · `withdrawal_requests_pre_00052`（00052 拆表时的备份表，非业务表）
--   前两张值得补一份建表迁移；第三张属于历史遗留，确认不用后可删。
-- ============================================================================

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;
DROP TABLE IF EXISTS `admin_audit_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `admin_audit_logs` (
  `id` char(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `admin_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `admin_label` varchar(191) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `action` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `target_type` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `target_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `target_label` varchar(191) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `detail` json DEFAULT NULL,
  `ip` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_agent` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_audit_created` (`created_at`),
  KEY `idx_audit_admin_created` (`admin_id`,`created_at`),
  KEY `idx_audit_target` (`target_type`,`target_id`,`created_at`),
  KEY `idx_audit_action_created` (`action`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_chat_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_chat_logs` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `question` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `answer` text COLLATE utf8mb4_unicode_ci,
  `model` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `history_count` int NOT NULL DEFAULT '0',
  `diamonds_cost` int NOT NULL DEFAULT '0',
  `used_free_quota` tinyint NOT NULL DEFAULT '0',
  `status` enum('ok','error') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'ok',
  `error_message` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `latency_ms` int DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ai_chat_user_created` (`user_id`,`created_at`),
  KEY `idx_ai_chat_created` (`created_at`),
  KEY `idx_ai_chat_status_created` (`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `ai_usage_log`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `ai_usage_log` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `feature` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `model` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `prompt_tokens` int NOT NULL DEFAULT '0',
  `completion_tokens` int NOT NULL DEFAULT '0',
  `cache_hit_tokens` int NOT NULL DEFAULT '0',
  `ok` tinyint NOT NULL DEFAULT '1',
  `error_message` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `latency_ms` int DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_ai_usage_feature_created` (`feature`,`created_at`),
  KEY `idx_ai_usage_created` (`created_at`),
  KEY `idx_ai_usage_user_created` (`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `analytics_events`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `analytics_events` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `event_type` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `properties` json DEFAULT (_utf8mb4'{}'),
  `page_url` text COLLATE utf8mb4_unicode_ci,
  `session_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `visitor_id` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '匿名访客长期身份（typ_vid cookie，见 lib/visitor.ts）',
  PRIMARY KEY (`id`),
  KEY `idx_ae_type_time` (`event_type`,`created_at`),
  KEY `idx_ae_user` (`user_id`),
  KEY `idx_ae_created_at` (`created_at`),
  KEY `idx_ae_visitor` (`visitor_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `captcha_challenges`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `captcha_challenges` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `answer_x` int NOT NULL,
  `ip` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `expires_at` datetime NOT NULL,
  `used` tinyint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_captcha_challenges_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `check_ins`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `check_ins` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `date` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_check_ins_user_date` (`user_id`,`date`),
  KEY `idx_check_ins_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `client_error_reports`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `client_error_reports` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `url` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `user_agent` varchar(300) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `message` varchar(1000) COLLATE utf8mb4_unicode_ci NOT NULL,
  `stack` text COLLATE utf8mb4_unicode_ci,
  `digest` varchar(120) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `source` varchar(40) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_client_errors_created` (`created_at`),
  KEY `idx_client_errors_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `coin_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `coin_logs` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` int NOT NULL COMMENT '正=获得，负=消耗',
  `type` enum('check_in','sentence','lesson_complete','course_complete','share_invite','redeem_membership','redeem_item') COLLATE utf8mb4_unicode_ci NOT NULL,
  `ref_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `duration_seconds` int DEFAULT NULL COMMENT '本次练习耗时（秒），仅 sentence 有意义。练习时长只在领奖请求里上报，practice_records 没有这一列；此前记在 diamond_logs，拆分后跟着搬到本表',
  `streak` int NOT NULL DEFAULT '0' COMMENT '打卡时的连续天数快照，仅 check_in 有意义',
  `date` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '上海日历日 YYYY-MM-DD，用于每日统计与每月兑换上限',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_coin_logs_user_id` (`user_id`),
  KEY `idx_coin_logs_user_created` (`user_id`,`created_at`),
  KEY `idx_coin_logs_user_date` (`user_id`,`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='金币流水（免费货币）。钻石流水见 diamond_logs，两者用途不交叉。';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `course_ai_meta`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `course_ai_meta` (
  `course_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `intro` mediumtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `model` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`course_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `courses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `courses` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `description` text COLLATE utf8mb4_unicode_ci,
  `cover_url` mediumtext COLLATE utf8mb4_unicode_ci,
  `source` enum('official','user') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'official',
  `source_name` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '官方',
  `source_avatar` text COLLATE utf8mb4_unicode_ci,
  `category_key` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sub_category_key` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `learner_count` int NOT NULL DEFAULT '0',
  `usage_count` int NOT NULL DEFAULT '0',
  `is_published` tinyint NOT NULL DEFAULT '0',
  `created_by` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at` datetime(3) DEFAULT NULL,
  `deleted_batch` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `textbook_version` varchar(50) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '教材版本（人教版/译林版/外研版…）。认不出的写 other，不猜测。见 00030 与 lib/textbook-taxonomy.ts',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `diamond_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `diamond_logs` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` int NOT NULL,
  `duration_seconds` int DEFAULT NULL,
  `type` enum('sentence','lesson_complete','course_complete','share_invite','chat','member_grant','evaluate','analyze','writeoff') COLLATE utf8mb4_unicode_ci NOT NULL,
  `ref_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `streak` int NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `grant_day` varchar(10) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '仅 member_grant 有值：会员每日赠钻的幂等键（上海日历日，见 00028 注释）',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_diamond_grant_day` (`user_id`,`grant_day`),
  KEY `idx_diamond_logs_user_id` (`user_id`),
  KEY `idx_diamond_logs_user_created` (`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `free_time_usage`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `free_time_usage` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `date` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL COMMENT '上海日历日 YYYY-MM-DD，次日 0 点自动重置',
  `used_seconds` int NOT NULL DEFAULT '0' COMMENT '当日累计练习秒数（按心跳间隔入账）',
  `last_beat_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近一次心跳，记账间隔 = now - last_beat_at',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_free_time_user_date` (`user_id`,`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `invite_rewards`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `invite_rewards` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `inviter_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `invitee_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `reward_type` enum('register','activate','first_purchase') COLLATE utf8mb4_unicode_ci NOT NULL,
  `reward_days` int NOT NULL,
  `purchase_plan` enum('monthly','yearly') COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_ir_invitee_type` (`invitee_id`,`reward_type`),
  KEY `idx_ir_inviter` (`inviter_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `knowledge_lessons`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `knowledge_lessons` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `channel_key` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `slug` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `summary` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `tags` json DEFAULT NULL,
  `minutes` int NOT NULL DEFAULT '5',
  `content` json NOT NULL,
  `sort_order` int NOT NULL DEFAULT '0',
  `status` enum('draft','published') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'draft',
  `model` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_kl_channel_slug` (`channel_key`,`slug`),
  KEY `idx_kl_channel` (`channel_key`,`status`,`sort_order`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `lesson_ai_insights`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lesson_ai_insights` (
  `lesson_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `grammar` json DEFAULT NULL,
  `complexity` json DEFAULT NULL,
  `model` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`lesson_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `lessons`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `lessons` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `course_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `summary` text COLLATE utf8mb4_unicode_ci,
  `sort_order` int NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `deleted_at` datetime(3) DEFAULT NULL,
  `deleted_batch` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_lessons_course_id` (`course_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `material_imports`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `material_imports` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `lesson_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `filename` varchar(255) COLLATE utf8mb4_unicode_ci NOT NULL,
  `file_type` enum('pdf','txt') COLLATE utf8mb4_unicode_ci NOT NULL,
  `raw_text` text COLLATE utf8mb4_unicode_ci,
  `status` enum('pending','processing','done','error') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `error_msg` text COLLATE utf8mb4_unicode_ci,
  `sentence_count` int DEFAULT NULL,
  `created_by` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `notifications`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `notifications` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `scenario` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `channel` enum('template','customer_service','sms') COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('pending','sent','failed','skipped') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `title` varchar(200) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `body` text COLLATE utf8mb4_unicode_ci,
  `error` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `attempts` int NOT NULL DEFAULT '0',
  `period_key` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `sent_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_notification` (`user_id`,`scenario`,`period_key`),
  KEY `idx_notifications_user_created` (`user_id`,`created_at`),
  KEY `idx_notifications_status` (`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `partner_commissions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `partner_commissions` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `partner_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `order_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `referred_user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `gross_amount` int NOT NULL,
  `commission_amount` int NOT NULL,
  `rate` decimal(4,2) NOT NULL,
  `commission_type` enum('first','renewal') COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('cooling','available','withdrawn','clawed_back','redeemed') CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'available',
  `available_at` datetime NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `idx_pc_order_id` (`order_id`),
  KEY `idx_pc_partner_id` (`partner_id`),
  KEY `idx_pc_referred_user` (`referred_user_id`),
  KEY `idx_pc_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `partner_debts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `partner_debts` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `partner_id` varchar(36) NOT NULL,
  `order_id` varchar(36) NOT NULL,
  `amount` int NOT NULL,
  `reason` varchar(255) DEFAULT NULL,
  `settled_at` datetime DEFAULT NULL,
  `settled_withdrawal_id` varchar(36) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_pd_order` (`order_id`,`partner_id`),
  KEY `idx_pd_partner` (`partner_id`),
  KEY `idx_pd_settled` (`settled_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `partner_redeems`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `partner_redeems` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `partner_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount_fen` int NOT NULL COMMENT '本次消耗的佣金总额（分）',
  `days` int NOT NULL COMMENT '兑换到的会员天数',
  `commission_ids` text CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci COMMENT '本次消耗的佣金行 id JSON 数组',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_pred_partner_id` (`partner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='佣金兑换会员时长流水';
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `partner_risk_flags`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `partner_risk_flags` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `flag_type` enum('duplicate_ip','abnormal_frequency','manual','self_referral') COLLATE utf8mb4_unicode_ci NOT NULL,
  `detail` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_prf_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `partner_transfer_authorizations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `partner_transfer_authorizations` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `partner_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `openid` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `out_authorization_no` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `authorization_id` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `state` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `scene_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pta_out_authorization_no` (`out_authorization_no`),
  KEY `idx_pta_partner_state` (`partner_id`,`state`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `payment_orders`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payment_orders` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `plan` enum('monthly','yearly','partner','quarterly') COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` int NOT NULL,
  `out_trade_no` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `transaction_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `code_url` text COLLATE utf8mb4_unicode_ci,
  `payment_channel` enum('native','jsapi','h5') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'native',
  `h5_url` text COLLATE utf8mb4_unicode_ci,
  `payer_openid` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('pending','paid','expired','cancelled') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `paid_at` datetime DEFAULT NULL,
  `expires_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `payment_orders_out_trade_no_unique` (`out_trade_no`),
  UNIQUE KEY `idx_payment_orders_out_trade_no` (`out_trade_no`),
  KEY `idx_payment_orders_user_id` (`user_id`),
  KEY `idx_payment_orders_status` (`status`),
  KEY `idx_payment_orders_status_paid_at` (`status`,`paid_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `payment_refunds`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `payment_refunds` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `order_id` varchar(36) NOT NULL,
  `subscription_id` varchar(36) DEFAULT NULL,
  `user_id` varchar(36) NOT NULL,
  `out_refund_no` varchar(64) NOT NULL,
  `wx_refund_id` varchar(64) DEFAULT NULL,
  `amount` int NOT NULL,
  `status` enum('processing','success','failed') NOT NULL DEFAULT 'processing',
  `reason` varchar(255) DEFAULT NULL,
  `operator_id` varchar(36) DEFAULT NULL,
  `error` varchar(500) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_pr_order` (`order_id`),
  UNIQUE KEY `uniq_pr_out_refund_no` (`out_refund_no`),
  KEY `idx_pr_status` (`status`),
  KEY `idx_pr_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `post_likes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `post_likes` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `post_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_post_like` (`post_id`,`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `posts`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `posts` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `content` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `like_count` int NOT NULL DEFAULT '0',
  `comment_count` int NOT NULL DEFAULT '0',
  `status` enum('published','deleted') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'published',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_posts_user` (`user_id`),
  KEY `idx_posts_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `practice_records`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `practice_records` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sentence_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_input` text COLLATE utf8mb4_unicode_ci,
  `score` int DEFAULT NULL,
  `mistakes` int NOT NULL DEFAULT '0',
  `is_review` tinyint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `attempt_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_practice_records_user_attempt` (`user_id`,`attempt_id`),
  KEY `idx_practice_records_user_id` (`user_id`),
  KEY `idx_practice_records_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `practice_sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `practice_sessions` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `course_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `lesson_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `current_index` int NOT NULL DEFAULT '0',
  `state` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `sentence_count` int NOT NULL DEFAULT '0',
  `mistake_count` int NOT NULL DEFAULT '0',
  `elapsed_seconds` int NOT NULL DEFAULT '0',
  `started_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `mode` varchar(16) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'dictation',
  `completed_rounds` int NOT NULL DEFAULT '0' COMMENT '该(user,lesson,mode)练到完成页的轮次数；半途退出不计',
  `first_completed_at` datetime DEFAULT NULL COMMENT '第一次练完该课的时间；从未练完为 NULL',
  `last_round_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '最近一次计入完成轮次的那一轮的客户端凭证；用于幂等，不代表练习内容',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_practice_session` (`user_id`,`lesson_id`,`mode`),
  KEY `idx_practice_session_user` (`user_id`,`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `pronunciation_scores`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `pronunciation_scores` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sentence_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `score` int NOT NULL,
  `accuracy` int DEFAULT NULL,
  `fluency` int DEFAULT NULL,
  `integrity` int DEFAULT NULL,
  `speed` decimal(6,2) DEFAULT NULL,
  `words` json DEFAULT NULL,
  `comment` varchar(500) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_pronunciation_user_sentence` (`user_id`,`sentence_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `review_queue`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `review_queue` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sentence_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_wrong` text COLLATE utf8mb4_unicode_ci,
  `review_count` int NOT NULL DEFAULT '0',
  `consecutive_ok` int NOT NULL DEFAULT '0',
  `next_review_at` datetime DEFAULT NULL,
  `status` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `interval_days` int NOT NULL DEFAULT '1',
  `ease_factor` decimal(4,2) NOT NULL DEFAULT '2.50',
  `last_attempt_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_review_user_sentence` (`user_id`,`sentence_id`),
  KEY `idx_review_queue_user_id` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sentence_favorites`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sentence_favorites` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sentence_id` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `course_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `lesson_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `sentence_text` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_favorite_user_sentence` (`user_id`,`sentence_id`),
  KEY `idx_favorite_user_time` (`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sentence_knowledge`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sentence_knowledge` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `sentence_hash` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `sentence_text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `data` json NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `sentence_knowledge_sentence_hash_unique` (`sentence_hash`),
  UNIQUE KEY `idx_sentence_knowledge_hash` (`sentence_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sentences`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sentences` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `chinese` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `english` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `words_count` int DEFAULT NULL,
  `category` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `difficulty` int DEFAULT '1',
  `tags` json DEFAULT NULL,
  `lesson_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `words` json DEFAULT NULL,
  `chunks` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `sort_order` int NOT NULL DEFAULT '0',
  `dependency_analysis` json DEFAULT NULL,
  `sentence_structure` json DEFAULT NULL,
  `deleted_at` datetime(3) DEFAULT NULL,
  `deleted_batch` char(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `search_text` text COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS (concat(`chinese`,_utf8mb4' ',`english`)) STORED COMMENT '全库模糊搜索用：chinese + 空格 + english。配套 FULLTEXT ngram 索引，见 00031',
  PRIMARY KEY (`id`),
  KEY `idx_sentences_lesson_id` (`lesson_id`),
  KEY `idx_sentences_lesson_sort` (`lesson_id`,`sort_order`),
  KEY `idx_sentences_created_at` (`created_at`),
  FULLTEXT KEY `ft_sentences_search` (`search_text`) /*!50100 WITH PARSER `ngram` */ 
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `sessions` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` datetime NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_sessions_user_id` (`user_id`),
  KEY `idx_sessions_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `site_config`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `site_config` (
  `key` varchar(100) COLLATE utf8mb4_unicode_ci NOT NULL,
  `value` json NOT NULL,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `strengthen_sessions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `strengthen_sessions` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `type` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `analysis` json DEFAULT NULL,
  `content` json DEFAULT NULL,
  `result` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `study_plan_answers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `study_plan_answers` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `plan_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `word` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `mode` enum('unit','review','wrong','free') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'unit',
  `is_correct` tinyint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_study_plan_answers_time` (`plan_id`,`created_at`),
  KEY `idx_study_plan_answers_user_time` (`user_id`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `study_plan_words`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `study_plan_words` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `plan_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `word` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `lesson_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `review_count` int NOT NULL DEFAULT '0',
  `consecutive_ok` int NOT NULL DEFAULT '0',
  `interval_days` int NOT NULL DEFAULT '0',
  `ease_factor` decimal(4,2) NOT NULL DEFAULT '2.50',
  `next_review_at` datetime DEFAULT NULL,
  `correct_count` int NOT NULL DEFAULT '0',
  `wrong_count` int NOT NULL DEFAULT '0',
  `last_answered_at` datetime DEFAULT NULL,
  `status` enum('learning','mastered') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'learning',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_study_plan_word` (`plan_id`,`word`),
  KEY `idx_study_plan_words_due` (`plan_id`,`next_review_at`),
  KEY `idx_study_plan_words_lesson` (`plan_id`,`lesson_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `study_plans`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `study_plans` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `course_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('active','archived') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_study_plan_user` (`user_id`),
  KEY `idx_study_plan_course` (`course_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `subscriptions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `subscriptions` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `plan` enum('monthly','yearly','partner','quarterly') COLLATE utf8mb4_unicode_ci NOT NULL,
  `status` enum('active','cancelled','expired') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'active',
  `payment_order_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `starts_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` datetime NOT NULL,
  `cancelled_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_subscriptions_payment_order` (`payment_order_id`),
  KEY `idx_subscriptions_user_id` (`user_id`),
  KEY `idx_subscriptions_expires` (`expires_at`),
  KEY `idx_subscriptions_created_at` (`created_at`),
  KEY `idx_subscriptions_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `task_logs`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `task_logs` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `task_type` enum('share_invite','invite_register','invite_purchase') COLLATE utf8mb4_unicode_ci NOT NULL,
  `reward_type` enum('diamond','trial_days','coin') COLLATE utf8mb4_unicode_ci NOT NULL,
  `reward_amount` int NOT NULL,
  `date` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `ref_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `share_day` varchar(10) COLLATE utf8mb4_unicode_ci GENERATED ALWAYS AS (if((`task_type` = _utf8mb4'share_invite'),`date`,NULL)) VIRTUAL COMMENT '仅 share_invite 有值：把「每天一次」约束限定在分享任务上（见 00025 注释）',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_task_ref_type` (`task_type`,`ref_id`),
  UNIQUE KEY `uk_task_share_day` (`user_id`,`share_day`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `tts_cache`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `tts_cache` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `cache_key` varchar(64) COLLATE utf8mb4_unicode_ci NOT NULL,
  `text` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `voice_name` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL,
  `audio_data` mediumtext COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `tts_cache_cache_key_unique` (`cache_key`),
  UNIQUE KEY `idx_tts_cache_key` (`cache_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_acquired_courses`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_acquired_courses` (
  `id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `user_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `course_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_course_acquired` (`user_id`,`course_id`),
  KEY `idx_user_acquired_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_course_progress`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_course_progress` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `course_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `last_studied_at` datetime NOT NULL,
  `sentence_count` int NOT NULL DEFAULT '0',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_user_course` (`user_id`,`course_id`),
  KEY `idx_ucp_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_feedback`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_feedback` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `category` enum('bug','feature','suggestion','other') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'other',
  `content` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `source` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'unknown',
  `status` enum('open','in_progress','resolved','ignored') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'open',
  `handled_by` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `handled_at` datetime DEFAULT NULL,
  `admin_note` text COLLATE utf8mb4_unicode_ci,
  `via` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'user' COMMENT '整理方式：user=用户手动提交，ai=AI小咪识别整理落库',
  PRIMARY KEY (`id`),
  KEY `idx_feedback_created` (`created_at`),
  KEY `idx_feedback_status` (`status`),
  KEY `idx_feedback_status_created` (`status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_notes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_notes` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `title` varchar(200) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  `content` text COLLATE utf8mb4_unicode_ci NOT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_user_notes_user` (`user_id`,`updated_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `user_notices`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `user_notices` (
  `id` varchar(36) NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) NOT NULL,
  `kind` varchar(40) NOT NULL,
  `title` varchar(200) NOT NULL,
  `body` varchar(500) NOT NULL,
  `link` varchar(200) DEFAULT NULL,
  `read_at` datetime DEFAULT NULL,
  `sms_status` enum('none','sent','skipped','failed') NOT NULL DEFAULT 'none',
  `sms_error` varchar(300) DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_un_user_read` (`user_id`,`read_at`),
  KEY `idx_un_created` (`created_at`),
  KEY `idx_un_sms` (`user_id`,`sms_status`,`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `users`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `users` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `phone` varchar(20) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `email` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `name` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `avatar` text COLLATE utf8mb4_unicode_ci,
  `wechat_openid` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wechat_openid_appid` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wechat_unionid` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `level` int NOT NULL DEFAULT '1',
  `total_score` int NOT NULL DEFAULT '0',
  `is_pro` tinyint NOT NULL DEFAULT '0',
  `pro_expires` datetime DEFAULT NULL,
  `role` enum('user','admin') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'user',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `invite_code` varchar(12) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referred_by` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `referral_locked_until` datetime DEFAULT NULL,
  `is_partner` tinyint NOT NULL DEFAULT '0',
  `partner_agreed_at` datetime DEFAULT NULL,
  `diamonds` int NOT NULL DEFAULT '0',
  `check_in_goal` int NOT NULL DEFAULT '50' COMMENT '每日打卡目标＝当日练习句数（默认 50、最低 20、无上限；语义见 lib/coins.ts）',
  `wechat_access_token` text COLLATE utf8mb4_unicode_ci,
  `wechat_refresh_token` text COLLATE utf8mb4_unicode_ci,
  `wechat_token_expires_at` datetime DEFAULT NULL,
  `trial_claimed_at` datetime DEFAULT NULL,
  `signup_channel` varchar(30) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '注册渠道：wechat_oa_qr/wechat_oa_oauth/wechat_open_qr/phone/dev',
  `signup_source` json DEFAULT NULL COMMENT '注册来源明细（白名单键，见 lib/signup-source.ts）',
  `coins` int NOT NULL DEFAULT '0' COMMENT '金币余额（免费货币），只用于兑换会员天数与道具；产出见 lib/coins.ts',
  `notify_opt_out_at` datetime DEFAULT NULL COMMENT '退订主动触达的时间；非 NULL = 已退订。所有发送路径入口必须检查，见 lib/notify.ts',
  `last_expiry_at` datetime DEFAULT NULL COMMENT '上一次会员到期时刻。checkAndExpirePro 清空 pro_expires 时同步写入，用于「已到期挽回」场景',
  PRIMARY KEY (`id`),
  UNIQUE KEY `users_phone_unique` (`phone`),
  UNIQUE KEY `users_email_unique` (`email`),
  UNIQUE KEY `users_wechat_openid_unique` (`wechat_openid`),
  UNIQUE KEY `idx_users_wechat_openid` (`wechat_openid`),
  UNIQUE KEY `users_invite_code_unique` (`invite_code`),
  UNIQUE KEY `idx_users_wechat_unionid` (`wechat_unionid`),
  KEY `idx_users_created_at` (`created_at`),
  KEY `idx_users_trial_claimed_at` (`trial_claimed_at`),
  KEY `idx_users_signup_channel` (`signup_channel`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `verification_codes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `verification_codes` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `phone` varchar(20) COLLATE utf8mb4_unicode_ci NOT NULL,
  `code` varchar(10) COLLATE utf8mb4_unicode_ci NOT NULL,
  `expires_at` datetime NOT NULL,
  `used` tinyint NOT NULL DEFAULT '0',
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `ip` varchar(50) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
  PRIMARY KEY (`id`),
  KEY `idx_verification_codes_phone` (`phone`),
  KEY `idx_verification_codes_expires` (`expires_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `withdrawal_requests`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `withdrawal_requests` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `partner_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` int NOT NULL,
  `wechat_openid` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `partner_trade_no` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wx_transfer_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('pending','processing','completed','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `fail_reason` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `handled_at` datetime DEFAULT NULL,
  `handled_note` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `claimed_commission_ids` text COLLATE utf8mb4_unicode_ci COMMENT '发起提现时占用的佣金行 id JSON 数组；处置「确认未打款」时按它精确回滚佣金',
  `handled_by` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '资金处置操作人（admin user id），与 handled_at/handled_note 构成行级审计',
  `out_bill_no` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wx_transfer_state` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wx_package_info` text COLLATE utf8mb4_unicode_ci,
  PRIMARY KEY (`id`),
  UNIQUE KEY `withdrawal_requests_partner_trade_no_unique` (`partner_trade_no`),
  UNIQUE KEY `uk_wr_out_bill_no` (`out_bill_no`),
  KEY `idx_wr_partner_id` (`partner_id`),
  KEY `idx_wr_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `withdrawal_requests_pre_00052`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `withdrawal_requests_pre_00052` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `partner_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` int NOT NULL,
  `wechat_openid` varchar(100) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `partner_trade_no` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wx_transfer_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `status` enum('pending','processing','completed','failed') COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'pending',
  `fail_reason` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `completed_at` datetime DEFAULT NULL,
  `handled_at` datetime DEFAULT NULL,
  `handled_note` varchar(255) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `claimed_commission_ids` text COLLATE utf8mb4_unicode_ci COMMENT '发起提现时占用的佣金行 id JSON 数组；处置「确认未打款」时按它精确回滚佣金',
  `handled_by` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL COMMENT '资金处置操作人（admin user id），与 handled_at/handled_note 构成行级审计',
  PRIMARY KEY (`id`),
  UNIQUE KEY `withdrawal_requests_partner_trade_no_unique` (`partner_trade_no`),
  KEY `idx_wr_partner_id` (`partner_id`),
  KEY `idx_wr_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `withdrawal_transfers`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `withdrawal_transfers` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `withdrawal_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `seq` int NOT NULL,
  `out_bill_no` varchar(32) COLLATE utf8mb4_unicode_ci NOT NULL,
  `amount` int NOT NULL,
  `state` varchar(32) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `wx_transfer_id` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `fail_reason` text COLLATE utf8mb4_unicode_ci,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_wt_out_bill_no` (`out_bill_no`),
  UNIQUE KEY `uk_wt_withdrawal_seq` (`withdrawal_id`,`seq`),
  KEY `idx_wt_withdrawal` (`withdrawal_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `word_dictionary_cache`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `word_dictionary_cache` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `word` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `phonetic` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `phonetic_uk` varchar(64) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `translations` json NOT NULL,
  `pos` json DEFAULT NULL,
  `synonyms` json DEFAULT NULL,
  `examples` json DEFAULT NULL,
  `web_translations` json DEFAULT NULL,
  `raw` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_word` (`word`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `wordbook_items`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `wordbook_items` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `word` varchar(128) COLLATE utf8mb4_unicode_ci NOT NULL,
  `source_sentence_id` varchar(36) COLLATE utf8mb4_unicode_ci DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uniq_user_word` (`user_id`,`word`),
  KEY `idx_wordbook_user` (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
DROP TABLE IF EXISTS `writing_entries`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `writing_entries` (
  `id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT (uuid()),
  `user_id` varchar(36) COLLATE utf8mb4_unicode_ci NOT NULL,
  `topic` text COLLATE utf8mb4_unicode_ci,
  `original_text` text COLLATE utf8mb4_unicode_ci,
  `ai_report` json DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
/*!40101 SET character_set_client = @saved_cs_client */;
--
-- WARNING: can't read the INFORMATION_SCHEMA.libraries table. It's most probably an old server 8.0.46.
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

