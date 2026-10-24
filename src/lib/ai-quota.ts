import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { checkRateLimit } from "@/lib/rate-limit"

/**
 * 「按需生成 + 落库当缓存」这一类 AI 接口的统一配额闸。
 *
 * 为什么需要：`/api/sentences/[id]/structure`、`/api/courses/[id]/ai-intro`、
 * `/api/lessons/[id]/ai`、`/api/lessons/[id]/insight` 四个接口都只校验了登录，
 * 既不限流也不扣钻、没有日额度。而它们是「按 id 逐条生成」的：登录任意免费账号，
 * 遍历所有已发布句子的 id 逐个 POST，就等于免费获得一台批量补数机器人 ——
 * 同一个活人工跑要 11 小时、¥500–850（见 docs/backfill-sentence-structure.md）。
 *
 * 对照组的防护是齐的：knowledge/analyze（限流 + 日额度 + 钻石）、chat（日额度 +
 * 钻石）、youdao/evaluate（IP 限流 + 日额度 + 钻石）。缺的恰好是这四个新接口。
 *
 * 设计取舍：
 *   · **不加钻石扣费**。这四个功能此前对用户免费，改收费是产品决策，不该夹在
 *     安全修复里；先上「额度」把成本封顶，收费另议。
 *   · **按 userId 限流，不按 IP**。它们是登录后接口，按 IP 会让同一 NAT 下的
 *     用户互相挤占。
 *   · **日额度用滚动 24 小时窗口**，不是自然日 0 点重置。`rate-limit` 的清理
 *     逻辑会读桶自己的 windowMs（曾经硬编码 1 小时，把"每日"悄悄截短成 1 小时，
 *     见 lib/rate-limit 里 Bucket.windowMs 的注释），所以 24h 窗口是成立的。
 *   · **进程内内存**。与全仓其它限流同源，pm2 单实例成立；扩多实例前必须换 Redis。
 */

/** 每个功能的额度。数值按「正常用户一天的真实用量 × 3~5 倍」取，不卡正常使用。 */
const QUOTAS = {
  /** 复习屏「查看语法结构」：一句一次，命中缓存不调用模型 */
  "sentence-structure": { perMinute: 10, perDay: 200 },
  /** 课程详情页的 AI 简介：一门课一次 */
  "course-intro": { perMinute: 5, perDay: 30 },
  /** 课节 AI 分析：一节一次 */
  "lesson-ai": { perMinute: 10, perDay: 100 },
  /** 课节核心词汇/短语派生：一节一次 */
  "lesson-insight": { perMinute: 10, perDay: 100 },
} as const

export type AiFeature = keyof typeof QUOTAS

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * 占用一次额度。返回 null 表示放行，否则返回应直接回给客户端的 429 响应。
 *
 * 独立导出是为了让不用包装器的调用点（例如需要先做参数校验的 route）
 * 也能复用同一套判据，不至于各写一份。
 */
export function reserveAiQuota(feature: AiFeature, userId: string): NextResponse | null {
  const q = QUOTAS[feature]

  const perMinute = checkRateLimit(`${feature}:min`, userId, q.perMinute, 60_000)
  if (!perMinute.allowed) {
    return NextResponse.json(
      {
        error: "请求过于频繁，请稍后再试",
        code: "rate_limited",
        retryAfter: perMinute.retryAfter,
      },
      { status: 429, headers: { "Retry-After": String(perMinute.retryAfter ?? 60) } },
    )
  }

  const perDay = checkRateLimit(`${feature}:day`, userId, q.perDay, DAY_MS)
  if (!perDay.allowed) {
    // 留一条日志：额度打满可能是正常重度用户，也可能是有人在遍历 id。
    // 两者只能靠这条日志 + 访问日志一起看，所以必须记。
    console.warn(
      `[ai-quota] ${feature} 日额度用尽 user=${userId} limit=${q.perDay} ` +
        `retryAfter=${perDay.retryAfter}s`,
    )
    return NextResponse.json(
      {
        error: "今天的 AI 生成次数已用完，明天再来",
        code: "quota_exhausted",
        retryAfter: perDay.retryAfter,
      },
      { status: 429, headers: { "Retry-After": String(perDay.retryAfter ?? 3600) } },
    )
  }

  return null
}

/**
 * 路由包装器：登录校验 + 配额，全过才进业务。
 *
 * 用包装器而不是每个 route 里手写三行，是因为「新接口漏掉老接口都有的闸」
 * 已经发生过一次（这四个接口就是这么漏的）。包起来之后，新加一个按需生成的
 * AI 接口只有「记得用 withAiQuota」这一种可能漏法，而不是两种。
 */
export function withAiQuota<P>(
  feature: AiFeature,
  handler: (
    req: Request,
    ctx: { params: Promise<P> },
    session: { userId: string },
  ) => Promise<Response>,
) {
  return async (req: Request, ctx: { params: Promise<P> }): Promise<Response> => {
    const session = await getSession()
    if (!session) {
      return NextResponse.json({ error: "请先登录" }, { status: 401 })
    }
    const denied = reserveAiQuota(feature, session.userId)
    if (denied) return denied
    return handler(req, ctx, session)
  }
}
