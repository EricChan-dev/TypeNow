-- 00046_study_plan_answers.sql
-- 学习计划「学习记录」逐次作答流水：哪天练了哪个词、哪种模式、对还是错。
--
-- ── 为什么需要它 ─────────────────────────────────────────────────────────────
--
-- 计划详情页的学习记录 Tab 要展示逐次历史（按天分组：word、√/×、模式、时刻）。
-- study_plan_words 只留**累计计数**（correct_count / wrong_count / review_count），
-- 无法回答「今天练了哪些词、练得怎么样」；把历史塞进去又会撞 (plan_id, word)
-- 唯一语义（一词一行，每次作答只能 UPDATE 同一行），历史天然存不下。
-- 所以单独建一张 append-only 流水表：每次作答 INSERT 一行、从不 UPDATE，
-- 形态与 practice_records（句子维度流水）同族。
--
-- ── 执行顺序（db/README.md 第四条）───────────────────────────────────────────
--
-- **先执行本 DDL，再部署会写这张表的代码**（answer 路由的流水 INSERT）。
-- 旧代码不读不写此表 → 先执行也安全（新表对线上系统零影响）。
-- 顺序反了不会 500 —— 流水 INSERT 包在 try/catch 里软失败（记录失败不阻断
-- 作答本身），但窗口期内的作答记录会静默丢失，学习记录 Tab 出现缺口。
-- 所以仍守纪律：DDL 先于部署。
--
-- ── 预检 ────────────────────────────────────────────────────────────────────
--
--   SHOW TABLES LIKE 'study_plan_answers';
--   -- 期望空集。已有行说明本文件执行过，直接跳过即可
--   （CREATE TABLE 遇已存在表会报错终止，不会破坏结构或数据）。
--   -- 全新空表，无存量数据要核对（00044 的唯一索引预检在这里不适用）。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM study_plan_answers;
--   SHOW INDEX FROM study_plan_answers WHERE Key_name IN ('idx_study_plan_answers_time','idx_study_plan_answers_user_time');
--   -- idx_study_plan_answers_time：学习记录 Tab 按「计划 × 时间」正/反序拉流水；
--   -- idx_study_plan_answers_user_time：user_id 冗余专门服务按用户的查询与清理
--   --                  （注销、封禁时删一个用户的所有作答），不必每次 join study_plans。
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   DROP TABLE study_plan_answers;
--   -- 流水是派生数据：丢的只是逐次历史，study_plan_words 的累计数与 SRS 状态
--   -- 不受影响；但已丢的历史找不回来，回滚前想清楚。
--
-- 是否需要手动执行：需要（仓库没有迁移执行器，见 db/README.md）。

CREATE TABLE study_plan_answers (
  id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
  plan_id VARCHAR(36) NOT NULL,
  user_id VARCHAR(36) NOT NULL,
  word VARCHAR(128) NOT NULL,
  mode ENUM('unit','review','wrong','free') NOT NULL DEFAULT 'unit',
  is_correct TINYINT NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_study_plan_answers_time (plan_id, created_at),
  KEY idx_study_plan_answers_user_time (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
