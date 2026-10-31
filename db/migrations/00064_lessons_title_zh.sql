-- 00064：课时的中文标题（视频课用）
--
-- 为什么需要：
--   视频课的 `lessons.title` 是句乐部那边的**英文剧集名**（`Muddy Puddles`），
--   而句子课的课时名本来就是中文（`Unit 1【教材例句】`）。视频课详情页的目录
--   于是只有英文一行，用户要「课时显示中英文标题」。中文名在源站没有，只能
--   翻译后落库 —— 放进代码里的 JSON 表撑不住新导入的剧集。
--
-- 为什么可空、默认 NULL：
--   文本课（分级阅读 / 教材同步）的 title 已经是中文，不需要第二行；
--   新导入的视频课在回填前也必须是 NULL，页面据此只渲染英文。
--
-- 为什么这条 ALTER 在生产上是安全的：
--   `lessons` 是小表（几百行），加可空列走 ALGORITHM=INSTANT，不重建表、
--   不锁写。与 `sentences` 那种 54 万行 + FULLTEXT（只能 COPY）的表完全不同。
ALTER TABLE `lessons`
  ADD COLUMN `title_zh` VARCHAR(255) NULL COMMENT '课时中文标题（视频课的英文剧集名的译名；文本课为空）' AFTER `title`;
