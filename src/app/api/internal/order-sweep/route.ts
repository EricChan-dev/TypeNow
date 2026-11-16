import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { runExpirySweep } from "@/lib/expiry-sweep"
import { reconcilePendingOrders } from "@/lib/payment-reconcile"
import { secretMatches } from "@/lib/cron-secret"

/**
 * 每小时一次的过期清理（三件事，见 lib/expiry-sweep）。
 *
 *   ① 超时未支付订单 pending → expired
 *   ② 到期未回收的订阅 active → expired
 *   ③ 已过期但 `users.is_pro` 仍为 1 的标记回收（同时保留 last_expiry_at）
 *
 * 为什么需要一个定时任务：这三个状态位都只在**有人访问**时才会被修正。
 * 于是 `payment_orders.status` 有 `expired` 枚举却从没被写过（后台按过期筛选
 * 永远是 0 条、用户「我的订单」永远挂着一笔待支付）；而再也不回来的用户会
 * 一直挂着 `is_pro=1` —— 线上实测有 18 行早已过期的体验会员，把后台会员数
 * 从真实的 3 抬到 21，且任何不先调 checkAndExpirePro 就直读标记的接口都会
 * 继续给过期用户发权益。
 *
 * 用户自己的两个入口（下单前、轮询订单状态）也会清订单，但只清**他自己的**；
 * 剩下的只能靠这里兜底。
 *
 * 鉴权与 lifecycle-scan 完全一致：fail-closed —— `CRON_SECRET` 没配就拒绝一切请求，
 * 不接受任何查询参数（避免变成"按人清理"的通用接口）。
 */
export async function POST(request: Request) {
  const expected = process.env.CRON_SECRET ?? ""
  if (!expected) {
    return NextResponse.json(
      { ok: false, code: "unconfigured", message: "CRON_SECRET 未配置，拒绝所有请求。" },
      { status: 503 },
    )
  }
  if (!secretMatches(request.headers.get("x-cron-secret"), expected)) {
    return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 })
  }

  const url = new URL(request.url)
  if ([...url.searchParams.keys()].length > 0) {
    return NextResponse.json(
      { ok: false, code: "params_not_allowed", message: "本接口不接受任何参数。" },
      { status: 400 },
    )
  }

  if (!db) {
    return NextResponse.json({ ok: false, code: "db_unavailable" }, { status: 503 })
  }

  const result = await runExpirySweep()

  // 和清理同一趟跑：把「可能已经付过款、但回调没到达」的订单主动向微信查一遍
  // （lib/payment-reconcile）。清理只把 pending 推成 expired，补偿认 pending/expired
  // 两种状态且都用条件更新抢单，先跑哪个都不会漏或重复开通。
  const reconcile = await reconcilePendingOrders()

  return NextResponse.json({ ok: true, ...result, reconcile })
}
