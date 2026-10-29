-- 00063：动画跟练的句级时间轴（旁表）
--
-- 为什么单独一张表：
--   最初的设计是给 `sentences` 加 `start_ms` / `end_ms`，在**生产库上执行失败**
--   并把写链路堵停了 9 分钟，原因是 DDL 语义而不是数据：
--     · `sentences` 带 FULLTEXT 索引（`search_text` 生成列），InnoDB 因此
--       **既不支持 ALGORITHM=INSTANT 也不支持 ALGORITHM=INPLACE**
--       （实测报错：`InnoDB presently supports one FULLTEXT index creation at a time`），
--       只能退化成 COPY；
--     · COPY = 拷进临时表再换名，**期间整表锁写**。该表 54 万行 / 2.6 GB，
--       拷了 9 分钟没完，九条后台 UPDATE 全堵在 metadata lock 上，只能 KILL。
--   换成旁表后就是一条 CREATE TABLE：秒级完成、零锁风险。
--   另外时间轴只有视频课的句子才有（文本课一行都不占），本来就不该加宽主表。
--
-- 为什么不建外键：
--   句子的导入是「整课硬删再灌」（scripts/import-animation-course.ts），有外键
--   时删句子会连带删时间轴、顺序稍错就撞约束；而且线上历史数据里
--   `sentences.lesson_id` 存在指向已软删课时的脏行，外键会直接建不上。
--   一致性由导入脚本保证：删句子前先按 lesson_id 删时间轴，同批写入。
--
-- 重复执行：`CREATE TABLE IF NOT EXISTS`，重复执行无副作用。
--
-- 回滚：
--   DROP TABLE sentence_timelines;

-- 排序规则必须与 `sentences` 一致（utf8mb4_unicode_ci），**不能**用 MySQL 8 的
-- 默认值 utf8mb4_0900_ai_ci。2026-10-29 线上踩过：两表规则不同，读句子的接口把
-- 时间轴 LEFT JOIN 上去时直接报
--   Illegal mix of collations (utf8mb4_0900_ai_ci,IMPLICIT) and
--   (utf8mb4_unicode_ci,IMPLICIT) for operation '='
-- 于是整个跟练页 500（/api/courses/sentences 500），而导入、写入全部正常
-- —— 错误只发生在 JOIN 的比较上。线上已执行：
--   ALTER TABLE sentence_timelines
--     CONVERT TO CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sentence_timelines` (
  `sentence_id` VARCHAR(36) NOT NULL
    COMMENT '与 sentences.id 一一对应；主键即约束：一句只能有一条时间轴',
  `lesson_id` VARCHAR(36) NOT NULL
    COMMENT '冗余课时 id：播放器一次要整课的时间轴，避免两段式回查',
  `start_ms` INT NOT NULL
    COMMENT '该句在媒体里的起点（毫秒，左闭）',
  `end_ms` INT NOT NULL
    COMMENT '该句在媒体里的终点（毫秒，右开）',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`sentence_id`),
  KEY `idx_sentence_timelines_lesson` (`lesson_id`, `start_ms`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='动画跟练：句级时间轴（只存视频课的句子）';
