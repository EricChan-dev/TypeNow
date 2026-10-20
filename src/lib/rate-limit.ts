/**
 * Simple in-memory rate limiter — single server, no Redis needed.
 * Each window tracks up to `maxAttempts` per key.
 * Cleanup runs every 5 minutes to remove expired buckets.
 */

interface Bucket {
  timestamps: number[]
  /**
   * 这个桶的窗口长度。**必须随桶存，不能用固定值清理**。
   *
   * 清理函数此前硬编码 `3600_000`，于是任何超过 1 小时的窗口都会被悄悄截短成
   * 1 小时：`checkRateLimit` 自己按传入的 windowMs 判断是对的，但每 5 分钟一次的
   * 清理会把更早的时间戳直接删掉 —— 结果「每天 30 次」的每日额度在第一个小时后
   * 就被清空，等于没有额度。现有调用点窗口都 ≤ 1 小时，所以这个 bug 一直没暴露，
   * 但它会静默改变语义，而不是报错。
   */
  windowMs: number
}

const stores = new Map<string, Map<string, Bucket>>()

function getStore(name: string): Map<string, Bucket> {
  if (!stores.has(name)) {
    stores.set(name, new Map())
  }
  return stores.get(name)!
}

// Periodic cleanup
setInterval(() => {
  const now = Date.now()
  for (const store of stores.values()) {
    for (const [key, bucket] of store) {
      // 用桶自己的窗口，而不是固定的 1 小时（见 Bucket.windowMs 的说明）。
      bucket.timestamps = bucket.timestamps.filter((t) => now - t < bucket.windowMs)
      if (bucket.timestamps.length === 0) store.delete(key)
    }
  }
}, 300_000)

/**
 * Check if a key has exceeded the rate limit.
 * Returns `{ allowed: true }` or `{ allowed: false, retryAfter: seconds }`.
 */
export function checkRateLimit(
  storeName: string,
  key: string,
  maxAttempts: number,
  windowMs: number,
): { allowed: boolean; retryAfter?: number } {
  const store = getStore(storeName)
  const now = Date.now()

  let bucket = store.get(key)
  if (!bucket) {
    bucket = { timestamps: [], windowMs }
    store.set(key, bucket)
  } else {
    // 同一 key 被不同 windowMs 调用时以最后一次为准（现有调用点每个 store 只用一个窗口）
    bucket.windowMs = windowMs
  }

  // Clean expired timestamps from this bucket
  bucket.timestamps = bucket.timestamps.filter((t) => now - t < windowMs)

  if (bucket.timestamps.length >= maxAttempts) {
    const oldest = bucket.timestamps[0]
    const retryAfter = Math.ceil((oldest + windowMs - now) / 1000)
    return { allowed: false, retryAfter }
  }

  bucket.timestamps.push(now)
  return { allowed: true }
}

/**
 * 看一眼额度，**不消费**。
 *
 * 为什么需要它：口语模式的「今日评测次数已用完」卡片必须在**开口之前**就
 * 显示出来（idle 状态下就得先查一次额度）。而 `checkRateLimit` 是「判 + 记账」一体，拿它去查询会白扣一次额度
 * —— 那是**比没有卡片更糟**的 bug：用户每次刷新页面都少一次评测机会。
 *
 * 返回值与 `checkRateLimit` 的判据完全同源（同一个桶、同一条
 * `timestamps.length >= maxAttempts`），保证「查询说还有额度」与「真的能评」
 * 不会给出矛盾答案。桶不存在时按「一次都没用过」回答，而**不**顺手建桶 ——
 * 未开始练习的用户不该在内存里留下痕迹。
 */
export function peekRateLimit(
  storeName: string,
  key: string,
  maxAttempts: number,
  windowMs: number,
): { allowed: boolean; used: number; remaining: number; retryAfter?: number } {
  const bucket = stores.get(storeName)?.get(key)
  const now = Date.now()
  const used = bucket
    ? bucket.timestamps.filter((t) => now - t < windowMs).length
    : 0
  const remaining = Math.max(0, maxAttempts - used)
  if (used >= maxAttempts) {
    // 与 checkRateLimit 同一条公式：最早那次消费出窗即恢复。
    const oldest = (bucket?.timestamps ?? []).filter((t) => now - t < windowMs)[0] ?? now
    return { allowed: false, used, remaining: 0, retryAfter: Math.ceil((oldest + windowMs - now) / 1000) }
  }
  return { allowed: true, used, remaining }
}

/**
 * 退还一次额度（撤回最近一次 `checkRateLimit` 的记账）。
 *
 * 场景：AI 私教/跟读在「命中每日免费额度」后调用上游失败 —— 用户什么都没拿到，
 * 却白扣一次当日次数。原先这类失败一律不退（只有扣钻石的路径退款），
 * 结果是「AI 挂一次，用户就少一次提问机会」。
 *
 * 只回退**最近一次**：限流语义是「窗口内的消费记录」，失败发生在最后一次消费之后，
 * 退掉它等价于这次请求没发生。多退会把别人的消费抹掉（同一 key 串行请求时）。
 */
export function releaseRateLimit(storeName: string, key: string, count = 1): void {
  const store = stores.get(storeName)
  const bucket = store?.get(key)
  if (!store || !bucket) return
  const n = Math.max(0, Math.min(count, bucket.timestamps.length))
  if (n === 0) return
  bucket.timestamps.splice(bucket.timestamps.length - n, n)
  if (bucket.timestamps.length === 0) store.delete(key)
}

/**
 * Get the client IP from a Next.js request.
 */
export function getClientIP(request: Request): string {
  // 绝不取 X-Forwarded-For 的最左值：nginx 以
  //   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  // 填充该头部，其语义是「客户端自带的取值 + ", " + 真实对端地址」，
  // 因此最左段完全由请求方控制。取最左等于信任攻击者输入，
  // 使所有基于 IP 的限流可被一个随机头部逐请求绕过。
  //
  // X-Real-IP 由 nginx 以 proxy_set_header X-Real-IP $remote_addr 覆盖写入，
  // 请求方无法伪造，故优先采用；XFF 仅作兜底且取最右（可信）段。
  const realIp = request.headers.get("x-real-ip")
  if (realIp) return realIp.trim()

  const forwarded = request.headers.get("x-forwarded-for")
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]
  }

  return "127.0.0.1"
}
