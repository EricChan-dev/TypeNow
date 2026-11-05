-- TypeNow · 移动端练习漏斗（device × orientation）· 线上只读
-- 用法: mysql --default-character-set=utf8mb4 -h <host> -u <user> -p typenow < practice-funnel-by-device.sql
--
-- ── 这份 SQL 回答什么 ────────────────────────────────────────────────────────
--
-- 一个问题：手机上练不下去，是①手机这个设备不适合打字，还是②竖屏排不下？
-- 这两件事修法完全不同 —— 前者要重设计交互，后者只要重排布局（见
-- practice-portrait.css 计划）。只有 device 一个维度时，它们在数据上完全同形，
-- 无论怎么看都分不开。所以 2026-11 起 track() 给**每个**事件都挂了 orientation
-- （见 src/lib/analytics.ts 的 currentOrientation 与 lib/desktop-only.ts 的
-- orientationOf / PORTRAIT_MEDIA_QUERY）。
--
-- ── ⚠ 口径警告（不看这段会得出错误结论）─────────────────────────────────────
--
--  1. orientation 是**本轮才上线**的。上线之前的所有事件 properties 里没有
--     这个键，会被归到 '(未埋点)' —— 它 **不等于横屏**，也不等于竖屏。
--     要判断"竖屏掉了多少人"，只能用上线之后产生 lesson_start 的新用户。
--  2. properties 里 device 也走同一套兜底。'(无埋点)' 同理，不可当 desktop。
--  3. 全部时间窗口以**首次进入练习**（第一次 lesson_start）那一刻的
--     device/orientation 为准。用户中途转屏不会被算成两个人 —— 转屏行为
--     单独在第 3 节统计，那本身就是个信号（说明用户被逼着自己转了）。
--  4. "练完一句"用 practice_records 判定（db 口径），不用埋点 —— 库里有行
--     就是真练了，埋点可能丢包。这条与 lib/analytics-events.ts 的
--     FUNNEL_STEPS 里 practiced 用 db 口径一致。

SET SESSION TRANSACTION READ ONLY;

SET @since = DATE_SUB(NOW(), INTERVAL 30 DAY);

-- ============ 1. 覆盖度自检：orientation 到底有没有生效 ============
-- 先跑这一节。若 portrait+landscape 恒为 0，说明前端没发版或 track 被
-- analytics-guard 拦了，第 2 节以后全部无意义 —— 别急着解读空表。
-- 注意每个 SUM 都套了 COALESCE(..., 0)：上线前那些天没有任何一行带
-- orientation，SUM(NULL 比较) 会返回 NULL，看起来像"这列没采集"，实际是 0。
-- 混在一起会让人误判成埋点坏了。
SELECT
  DATE(created_at)                                                                      AS d,
  COUNT(*)                                                                              AS events,
  COALESCE(SUM(JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) IS NULL), 0)     AS no_orientation,
  COALESCE(SUM(JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) = 'portrait'), 0) AS portrait,
  COALESCE(SUM(JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) = 'landscape'), 0) AS landscape,
  COALESCE(SUM(JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) = 'unknown'), 0) AS unknown
FROM analytics_events
WHERE created_at >= @since
GROUP BY DATE(created_at)
ORDER BY d DESC;

-- ============ 2. 核心漏斗：进入练习 → 练完至少一句 ============
-- 这是本次改动唯一要看的那张表。
-- 读法：
--   · 若 touch/portrait 的 practiced_rate 显著低于 touch/landscape
--     → 根因是竖屏排不下，做 practice-portrait.css 直接受益，值得投 3-5 天；
--   · 若两者接近、且都远低于 desktop
--     → 根因是手机这个设备本身不适合打字，重排布局救不回来，
--       该转去做拼图/填空模式（见 PRACTICE_MODES 的设备分流讨论）；
--   · 若 touch/portrait 样本量 < 30
--     → 什么都别定，先攒数据。小样本上的百分比是噪声。
WITH first_ls AS (
  SELECT user_id, created_at, device, orientation
  FROM (
    SELECT
      user_id,
      created_at,
      JSON_UNQUOTE(JSON_EXTRACT(properties, '$.device'))      AS device,
      JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) AS orientation,
      ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at) AS rn
    FROM analytics_events
    WHERE event_type = 'lesson_start'
      AND user_id IS NOT NULL          -- 匿名事件没有 user_id，串不到 practice_records
      AND created_at >= @since
  ) t
  WHERE rn = 1
)
SELECT
  COALESCE(l.device, '(无埋点)')                                                       AS device,
  COALESCE(l.orientation, '(未埋点)')                                                  AS orientation,
  COUNT(*)                                                                             AS entered,
  SUM(EXISTS (
    SELECT 1 FROM practice_records p
    WHERE p.user_id = l.user_id AND p.created_at >= l.created_at
  ))                                                                                   AS practiced_after_enter,
  ROUND(100.0 * SUM(EXISTS (
    SELECT 1 FROM practice_records p
    WHERE p.user_id = l.user_id AND p.created_at >= l.created_at
  )) / COUNT(*), 1)                                                                    AS practiced_rate_pct
FROM first_ls l
GROUP BY device, orientation
ORDER BY entered DESC;

-- ============ 3. 用户是被逼着自己转屏的吗 ============
-- 同一用户的练习事件里出现过几种 orientation。
-- 若触屏用户里"两种都出现过"的占比很高，说明横屏提示在起作用、用户已经在
-- 手动转 —— 那么竖屏布局救的是"提示了也不转"的那批人，规模要先量出来再定优先级。
WITH per_user AS (
  SELECT
    user_id,
    JSON_UNQUOTE(JSON_EXTRACT(properties, '$.device'))      AS device,
    COUNT(DISTINCT JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation'))) AS orientation_kinds
  FROM analytics_events
  WHERE event_type IN ('lesson_start', 'practice_complete')
    AND user_id IS NOT NULL
    AND created_at >= @since
  GROUP BY user_id, device
)
SELECT
  COALESCE(device, '(无埋点)')                        AS device,
  COUNT(*)                                            AS users,
  SUM(orientation_kinds >= 2)                         AS users_switched_orientation,
  ROUND(100.0 * SUM(orientation_kinds >= 2) / COUNT(*), 1) AS switched_pct
FROM per_user
GROUP BY device
ORDER BY users DESC;

-- ============ 4. 付费按设备拆（CAC/LTV 结构是否成立） ============
-- 用 payment_orders 判定，与 admin/analytics/funnel 路由的 paid 口径一致。
-- 注意：这里按**谁付过钱**算，不区分订单类型；看金额结构请用后台漏斗页。
WITH first_ls AS (
  SELECT user_id, device, orientation
  FROM (
    SELECT
      user_id,
      JSON_UNQUOTE(JSON_EXTRACT(properties, '$.device'))      AS device,
      JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) AS orientation,
      ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at) AS rn
    FROM analytics_events
    WHERE event_type = 'lesson_start'
      AND user_id IS NOT NULL
      AND created_at >= @since
  ) t
  WHERE rn = 1
)
SELECT
  COALESCE(l.device, '(无埋点)')      AS device,
  COUNT(*)                            AS entered_users,
  COUNT(DISTINCT o.user_id)           AS paid_users,
  ROUND(100.0 * COUNT(DISTINCT o.user_id) / COUNT(*), 2) AS pay_rate_pct,
  COALESCE(SUM(o.amount), 0)          AS revenue_fen
FROM first_ls l
LEFT JOIN payment_orders o
  ON o.user_id = l.user_id AND o.status = 'paid'
GROUP BY device
ORDER BY entered_users DESC;

-- ============ 5. 首次练习耗时（进入 → 第一句练完） ============
-- 竖屏排不下的最直接症状不是"不练"，而是"要很久才练完第一句"。
-- 若中位数在触屏竖屏上明显偏高，即使完成率没差，也说明交互在跟用户对抗。
-- 只看第一句，避免把"练了很多句"误读成"很慢"。
WITH first_ls AS (
  SELECT user_id, created_at, device, orientation
  FROM (
    SELECT
      user_id,
      created_at,
      JSON_UNQUOTE(JSON_EXTRACT(properties, '$.device'))      AS device,
      JSON_UNQUOTE(JSON_EXTRACT(properties, '$.orientation')) AS orientation,
      ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at) AS rn
    FROM analytics_events
    WHERE event_type = 'lesson_start'
      AND user_id IS NOT NULL
      AND created_at >= @since
  ) t
  WHERE rn = 1
),
first_practice AS (
  -- 只算「进入练习之后」的第一条练习记录。
  -- 不能直接 MIN(practice_records.created_at)：老用户可能在别处已经练过，
  -- 那条记录早于本次 lesson_start，JOIN 时整行被丢掉 —— 于是"练得最多的
  -- 那批人"会从这张表里静默消失，样本反而偏向新手。
  SELECT p.user_id, MIN(p.created_at) AS first_at
  FROM practice_records p
  JOIN first_ls l ON l.user_id = p.user_id AND p.created_at >= l.created_at
  WHERE p.created_at >= @since
  GROUP BY p.user_id
)
SELECT
  COALESCE(l.device, '(无埋点)')                                                  AS device,
  COALESCE(l.orientation, '(未埋点)')                                              AS orientation,
  COUNT(f.first_at)                                                                AS users_with_first_practice,
  ROUND(AVG(TIMESTAMPDIFF(SECOND, l.created_at, f.first_at)), 0)                   AS avg_seconds,
  ROUND(AVG(TIMESTAMPDIFF(SECOND, l.created_at, f.first_at)) / 60, 1)              AS avg_minutes
FROM first_ls l
JOIN first_practice f ON f.user_id = l.user_id
WHERE TIMESTAMPDIFF(SECOND, l.created_at, f.first_at) BETWEEN 0 AND 7200  -- 掐掉超过 2 小时的跨界样本
GROUP BY device, orientation
HAVING users_with_first_practice >= 3
ORDER BY users_with_first_practice DESC;
