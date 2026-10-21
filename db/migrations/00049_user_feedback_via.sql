-- 00049_user_feedback_via.sql
-- user_feedback 增加「整理方式」标记：AI 小咪识别反馈后自动整理落库。
--
-- ── 背景（m04522）────────────────────────────────────────────────────────────
--
-- AI 小咪聊天面板原本内嵌一个反馈表单（分类下拉 + 500 字文本框），用户路径是
-- 「点『没解决？提交反馈』→ 填表 → 提交」。用户要求去掉这个表单：聊天里识别出
-- 反馈/建议时，由小咪自己整理成一条结构化反馈直接落库，并标识为「AI整理」。
--
-- 落库走 /api/chat：模型在回复末尾追加【AI整理反馈】JSON 标记块，服务端截走
-- 后写入 user_feedback（via='ai'），用户看到的回复剥离标记。原 /api/feedback
-- 手动提交路径保留（门户端「建议反馈」页仍用它），via 默认 'user'。
--
-- ── 执行顺序（db/README.md 第四条）───────────────────────────────────────────
--
-- **先执行本 DDL，再部署会写 via 列的代码**（/api/chat）。
-- 旧代码不读不写此列 → 先执行也安全（NOT NULL DEFAULT 'user' 对存量行零影响）。
--
-- ── 预检 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM user_feedback LIKE 'via';
--   -- 期望空集。已有行说明本文件执行过，直接跳过即可。
--
-- ── 校验 ────────────────────────────────────────────────────────────────────
--
--   SHOW COLUMNS FROM user_feedback LIKE 'via';
--   -- 期望：via | varchar(10) | NO | | user
--   SELECT via, count(*) FROM user_feedback GROUP BY via;
--   -- 部署后 AI 整理的条目 via='ai'，手动提交恒为 'user'。
--
-- ── 回滚 ────────────────────────────────────────────────────────────────────
--
--   ALTER TABLE user_feedback DROP COLUMN via;
--   -- 只丢标记本身，反馈内容不受影响；回滚前先确认没有依赖 via 的查询。

ALTER TABLE `user_feedback`
  ADD COLUMN `via` VARCHAR(10) NOT NULL DEFAULT 'user'
  COMMENT '整理方式：user=用户手动提交，ai=AI小咪识别整理落库';
