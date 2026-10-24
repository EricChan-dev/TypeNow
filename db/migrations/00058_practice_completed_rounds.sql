-- 00058：练习会话加「完成轮次」计数
--
-- 为什么：产品要显示「已练 N 次」。practice_sessions 的唯一键是
-- (user_id, lesson_id, mode)，重练同一课同一模式是**就地 upsert**，
-- current_index 被重置、completed_at 在下一轮变 active 时被清空 ——
-- 行本身不留任何「练过几遍」的痕迹，所以次数必须单独计数。
--
-- 口径（产品拍板）：练到完成页算 1 次，半途退出不计；按模式分别计数，
-- 展示时求和（听写 3 轮 + 拼图 1 轮 = 已练 4 次）。
-- 幂等闸门在应用层：只有「本轮第一次上报 completed」才 +1（见
-- src/app/api/practice/sessions/route.ts 的 POST），所以这一列不会因重放翻倍。
--
-- 回滚（会丢计数，但不动任何练习进度）：
--   ALTER TABLE practice_sessions
--     DROP COLUMN completed_rounds,
--     DROP COLUMN first_completed_at;
--
-- 重复执行：MySQL 8 的 ADD COLUMN 不支持 IF NOT EXISTS，第二次执行会报
-- ERROR 1060 (Duplicate column name) 并整条语句失败 —— 也就是「无副作用地
-- 拒绝执行」，不会把计数清零。下面的 UPDATE 带 `completed_rounds = 0` 守卫，
-- 可以重复跑，不会把已有轮次改大。

ALTER TABLE practice_sessions
  ADD COLUMN completed_rounds INT NOT NULL DEFAULT 0
    COMMENT '该(user,lesson,mode)练到完成页的轮次数；半途退出不计',
  ADD COLUMN first_completed_at DATETIME NULL
    COMMENT '第一次练完该课的时间；从未练完为 NULL';

-- 回填：现在还能确定「至少完成过 1 次」的，只有 state='completed' 的行。
-- 老数据无法还原真实轮次（没有历史），所以按「1 次」保守记，不发明数字。
UPDATE practice_sessions
   SET completed_rounds = 1,
       first_completed_at = COALESCE(first_completed_at, completed_at)
 WHERE state = 'completed'
   AND completed_at IS NOT NULL
   AND completed_rounds = 0;
