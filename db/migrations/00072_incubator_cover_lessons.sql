-- 00072: 孵化间课程封面 + 课时分组
--
-- 背景（2026-11 用户提出）：
--   ① 孵化间的课"不区分课时"—— 审核通过固定落成 1 课 1 课时，几十句塞在一起，
--      练习页一节课跑到底，没有小节切分；用户要求「默认 20 句一个课时，可手动拖拽拆分」；
--   ② 课程标题、课时标题、课程封面都没法自定义（标题只有一个 project.title，
--      封面上架时是 NULL）。
--
-- 所以补两列：
--   · cover_url    内容寻址的封面路径（/uploads/covers/<sha256>.<ext>），
--                  NULL = 没传封面，前端 `resolveCourseCover` 退回渐变色卡（即"默认封面"）。
--                  不存 base64：一张 300KB 图变 400KB 字符串，列表接口整行拖走就是 MB 级载荷。
--   · lessons_json 课时分组边界 `[{ title, start }]`，课时 i 覆盖 [start_i, start_{i+1})。
--                  只存边界不存"句→课时"映射：拖拽只是改一个整数，且天然不重叠、不缺句。
--                  为空时按 20 句默认切分。
--
-- 两列都可空，存量项目无需回填：
--   · cover_url 为 NULL 就是"没封面"，语义正确；
--   · lessons_json 为 NULL 等价于"按默认 20 句切"，不需要写一次数据迁移。
--
-- 手工执行（仓库没有迁移执行器）：
--   mysql -u typenow -p typenow < 00072_incubator_cover_lessons.sql

ALTER TABLE `incubator_projects`
  ADD COLUMN `cover_url` MEDIUMTEXT NULL COMMENT '课程封面（内容寻址路径，NULL=用默认封面）' AFTER `sentence_count`,
  ADD COLUMN `lessons_json` JSON NULL COMMENT '课时分组边界 [{title,start}]，空=按20句默认切' AFTER `cover_url`;
