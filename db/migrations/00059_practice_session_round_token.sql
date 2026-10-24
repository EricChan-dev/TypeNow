-- 00059：练习会话加「本轮 token」，把完成轮次的幂等判定从时间戳换成显式凭证
--
-- 为什么需要（00058 的闸门有洞）：
--   00058 用「旧行 completed_at 是否为空」判断「这一轮是不是第一次上报完成」。
--   对多句课节成立（重练时第一句会先报 active，把 completed_at 清空），
--   但**只有一句的课节**重练时，客户端唯一一次上报就是 completed ——
--   completed_at 还是上一轮留下的非空值，闸门把这一轮直接吞掉，「已练 N 次」
--   原地不动。实测：2ec1ed89（单句课节）连练两轮，completed_rounds 停在 1。
--
-- 改法：客户端每次进入练习页生成一个 uuid 当「本轮凭证」，随每次上报带上；
--   服务端只在 `round_id <> last_round_id` 时 +1。同一轮的重复上报（网络重放、
--   学习模式连发两次 completed）凭证相同 → 不重复计数。
--   这与 practice_records.attempt_id / review_queue.last_attempt_id 是同一套思路。
--
-- 回滚：
--   ALTER TABLE practice_sessions DROP COLUMN last_round_id;
--
-- 重复执行：ADD COLUMN 会报 1060（Duplicate column name）并整条失败，
-- 无副作用；老客户端不带 round_id 时服务端回退到 completed_at 闸门（见 route.ts）。

ALTER TABLE practice_sessions
  ADD COLUMN last_round_id varchar(36) COLLATE utf8mb4_unicode_ci NULL
    COMMENT '最近一次计入完成轮次的那一轮的客户端凭证；用于幂等，不代表练习内容';
