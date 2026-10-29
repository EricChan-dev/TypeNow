-- 00062：动画跟练（视频课）数据层
--
-- 为什么：
--   新模块「动画跟练」要放视频课 —— 一个视频文件，逐句停下让人跟打。
--   现有 schema 里 courses / lessons / sentences 三张表**一个字都没有**
--   存媒体的地方（courses 只有 cover_url 封面图，sentences 只有文本），
--   所以这一条是纯加法：三个 ALTER，全部带默认值或可为 NULL。
--
-- 三层各加什么，以及为什么加在那一层：
--   courses.content_type   —— 这门口课是文本课还是视频课。加在 course 上
--                             而不是 lesson 上，因为「动画跟练」是一个 tab /
--                             一个课程列表，列表筛选必须能在 course 层一次
--                             过滤掉 49 门分级阅读文本课。
--   lessons.media_url 等   —— 媒体文件挂在 lesson。一门视频课 = 一门课多集
--                             （《西游记》108 集各一个 mp4）。挂在 course 上
--                             就得一集一个 course，课程列表被 108 条刷屏。
--   （句级时间轴**不在**本文件里，见 00063 —— 它被挪到旁表 sentence_timelines，
--     原因是被生产环境的 DDL 约束逼的，不是设计偏好，详见 00063 的注释。）
--
-- 执行顺序：两条互相独立，顺序无关。
--
-- 重复执行：MySQL 8 的 ADD COLUMN 不支持 IF NOT EXISTS，第二次执行会报
--   ERROR 1060 (Duplicate column name) 并整条语句失败 —— 即「无副作用地
--   拒绝执行」，不会改坏任何数据。所以两条刻意分开写、不合并成一条
--   多列 ALTER，这样重复执行时前一条失败、后一条仍能补齐。
--
-- 回滚（会丢媒体地址，但不动任何句子正文 / 练习进度）：
--   ALTER TABLE lessons   DROP COLUMN media_url, DROP COLUMN poster_url, DROP COLUMN duration_ms;
--   ALTER TABLE courses   DROP COLUMN content_type;
--
-- ⚠️ 为什么原本的 `sentences.start_ms/end_ms` 被删掉了（重要教训）───────────
--   第一版就是往 sentences 上 ADD COLUMN，在生产上直接把写链路堵停：
--     · `sentences` 上有 FULLTEXT 索引（`search_text` 生成列），InnoDB 因此
--       **既不支持 ALGORITHM=INSTANT 也不支持 ALGORITHM=INPLACE**
--       （实测：`InnoDB presently supports one FULLTEXT index creation at a time`），
--       只能退化成 COPY；
--     · COPY 是「拷进临时表再换名」，期间**整表锁写**。该表 54 万行 / 2.6 GB，
--       拷了 9 分钟没完，九条后台 UPDATE 全堵在 metadata lock 上，最后 KILL。
--   结论：**不要为了加两个可空整数列去重建 2.6 GB 的主表**。时间轴改放旁表
--   sentence_timelines（00063）——新表就是 CREATE TABLE，秒级、零锁风险，
--   而且时间轴本来只有视频课的句子才有。
--
-- ⚠️ e2e 不受影响：测试库由 `drizzle-kit push` 从 src/lib/db/schema.ts 生成，
--   这些字段在 schema.ts 里已有定义。本文件的价值在「手工重建线上库」
--   与「审计」，不在 e2e。

ALTER TABLE courses
  ADD COLUMN content_type ENUM('text','video') NOT NULL DEFAULT 'text'
    COMMENT '内容载体：text=文本课（默认，既有全部课程），video=动画跟练视频课';

ALTER TABLE lessons
  ADD COLUMN media_url MEDIUMTEXT NULL
    COMMENT '视频课：本集的媒体地址（相对路径或 CDN 绝对 URL）；文本课为 NULL',
  ADD COLUMN poster_url MEDIUMTEXT NULL
    COMMENT '视频课：封面帧；为空则播放器黑底',
  ADD COLUMN duration_ms INT NULL
    COMMENT '视频课：媒体总时长（毫秒）；文本课为 NULL';
