-- 00048_free_time_usage.sql
-- 免费档每日练习时长记账表：一个 (user, 上海日历日) 一行。
--
-- ── 为什么需要它 ─────────────────────────────────────────────────────────────
--
-- 2026-10 会员调整：免费档从「每课试学前 5 句」（内容截断，lib/free-trial 已删除）
-- 改为「每天 30 分钟、全站课程完整可用」。原来不存在按用户按天聚合的练习时长 ——
-- practice_sessions.elapsed_seconds 只记单次会话，coin_logs.duration_seconds 只按
-- 句子碎片记账，都无法回答「这个用户今天还剩多少免费时长」。
--
-- 记账口径（与 lib/free-time-server 一致，这里只是存储）：
--   - 客户端每 15 秒报一次心跳（只报「还在练」，不传秒数）；
--   - 服务端用 now - last_beat_at 自量间隔，>0 且 ≤60 秒才入账 ——
--     挂后台/关页后再回来，漏掉的时间不补记，也不允许一次心跳刷掉额度；
--   - date 用上海日历日（与打卡/金币统计同口径，lib/practice-stats.toShanghaiDateStr），
--     跨 0 点天然换行 → 逐日重置，不需要任何重置任务。
--
-- 会员不写这张表（免费额度对会员无意义，接口返回 null 即「不限」）。
--
-- ── 执行顺序（db/README.md 第四条）───────────────────────────────────────────
--
-- **先执行本 DDL，再部署会读写这张表的代码**（/api/free-time、/api/courses/sentences）。
-- 旧代码不读不写此表 → 先执行也安全（新表对线上系统零影响）。
--
-- ── 预检 ────────────────────────────────────────────────────────────────────
--
--   SHOW TABLES LIKE 'free_time_usage';
--   -- 期望空集。已有行说明本文件执行过，直接跳过即可
--   （CREATE TABLE 遇已存在表会报错终止，不会破坏结构或数据）。
--   -- 全新空表，无存量数据要核对。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM free_time_usage;
--   SHOW INDEX FROM free_time_usage WHERE Key_name = 'uk_free_time_user_date';
--   -- uk_free_time_user_date：一个用户一天只允许一行 —— 首拍并发插入靠唯一键兜底，
--   -- 服务端遇重行重试一次；没有它，「首拍插 0 行 + 心跳入账」会写出行数膨胀。
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   DROP TABLE free_time_usage;
--   -- 只丢免费档的当日记账：额度当天回到 0，无资金/内容损失。回滚前想清楚。

CREATE TABLE free_time_usage (
  id VARCHAR(36) NOT NULL DEFAULT (UUID()) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  date VARCHAR(10) NOT NULL COMMENT '上海日历日 YYYY-MM-DD，次日 0 点自动重置',
  used_seconds INT NOT NULL DEFAULT 0 COMMENT '当日累计练习秒数（按心跳间隔入账）',
  last_beat_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '最近一次心跳，记账间隔 = now - last_beat_at',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_free_time_user_date (user_id, date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
