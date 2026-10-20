/**
 * 客户端尝试凭证（attemptId）的归一化 —— 纯函数，无 IO。
 *
 * 为什么收敛在一处：/api/review/complete 与 /api/practice/record 都靠它把
 * 「可选的幂等凭证」从请求体里安全地取出来。它必须对垃圾输入返回 null（接口
 * 当作老客户端处理，行为完全不变），而不是抛错或返回 undefined 让调用方各自
 * 猜测语义。
 *
 * 36 是列宽上限（VARCHAR(36)，与表里其它 UUID 列同宽）：超长的值一律拒绝，
 * 不截断 —— 截断会让两个不同的长 id 碰撞成同一条幂等记录，第二次合法请求
 * 会被误判成重放。
 */
export function normalizeAttemptId(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 36) return null
  return trimmed
}
