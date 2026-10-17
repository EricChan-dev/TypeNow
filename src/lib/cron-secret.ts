import { createHash, timingSafeEqual } from "crypto"

/**
 * 常量时间比较内部定时任务的密钥（`x-cron-secret`）。
 *
 * ⚠️ 必须先各自哈希到定长再比：`timingSafeEqual` 在两个 buffer 长度不同时抛
 * RangeError。webhook-server.js 里为这个坑写过一段注释 —— 那里它位于 req 的
 * end 回调里，抛出去就是未捕获异常、直接打挂进程，于是"任何人发一个长度不对的
 * 头就能让 webhook 崩溃重启"。哈希后比较同时也不泄露密钥长度。
 *
 * 从 lifecycle-scan 抽出来是因为 order-sweep 也要用同一套判定；
 * 两处各写一份必然漂移（这正是本项目反复踩过的形状）。
 */
export function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false
  const a = createHash("sha256").update(provided).digest()
  const b = createHash("sha256").update(expected).digest()
  return timingSafeEqual(a, b)
}
