import { NextResponse } from "next/server"
import { getSession } from "@/lib/auth/session"
import { peekRateLimit } from "@/lib/rate-limit"
import { db } from "@/lib/db"
import { users } from "@/lib/db/schema"
import { eq } from "drizzle-orm"
import { isProActive } from "@/lib/subscription"
import { toShanghaiDateStr } from "@/lib/practice-stats"
import {
  AI_OVERAGE_DIAMOND_COST,
  DAY_MS,
  membershipTier,
  pronunciationDailyLimit,
  pronunciationQuotaExhaustedMessage,
} from "@/lib/membership-benefits"

/**
 * 跟读评分的剩余额度（**只读**）。
 *
 * ── 为什么需要这个接口 ──────────────────────────────────────────────────────
 *
 * 口语模式必须在**开口之前**就能显示「今日评测次数已用完」卡片。
 * 若不做这一步，只能等用户按下录音、被 `POST /api/youdao/evaluate`
 * 用 429 `quota_exhausted` 拒绝后才知道没额度 —— 那是一次白录，
 * 用户对着麦克风读完一整句才被告知「今天没次数了」。
 *
 * ── 为什么不能用 `checkRateLimit` ───────────────────────────────────────────
 *
 * 它是「判 + 记账」一体：拿它来查询会**白扣一次额度**。用户每刷新一次页面
 * 就少一次评测机会，这比没有卡片更糟。所以用 `peekRateLimit`
 * （`lib/rate-limit.ts`），它与 `checkRateLimit` 共用同一个桶和同一条判据，
 * 保证「查询说还有额度」与「真的能评」不会自相矛盾。
 *
 * ── 返回口径与 evaluate 路由严格同源 ────────────────────────────────────────
 *
 * 桶名 `youdao-evaluate-user-daily`、键 `${userId}:${上海日历日}`、窗口一天、
 * 额度按**档位**区分（免费 / 会员 / 合伙人） —— 额度与档位一律取自
 * `lib/membership-benefits`（`pronunciationDailyLimit` / `membershipTier`），
 * 与 `api/youdao/evaluate/route.ts` 共用同一份判定。
 * 两处一旦漂移，会出现「这里说还有次数、点下去却被 429」的鬼故事。
 *
 * **2026-11-19：会员与合伙人都改为不限次数**（用户明确要求「我们会员卡和合伙人
 * 都不限使用次数」）。这条同时改了 evaluate 路由与这里 —— 两处必须同源，
 * 否则又会出现「卡片说无限、点下去 429」的撒谎界面。
 * 免费档维持每天 FREE_PRONUNCIATION_PER_DAY 次的硬停。
 *
 * ── 钻石兜底口径（2026-10）────────────────────────────────────────────────
 *
 * `allowed` 仍然只回答「免费每日额度还有没有」；能不能继续由
 * `canPayWithDiamonds` 表达（会员 且 钻石余额 ≥ AI_OVERAGE_DIAMOND_COST）。
 * 客户端（SpeakingPractice）对 `!allowed && canPayWithDiamonds` 的会员放行录音
 * 并提示「将消耗钻石」；免费用户恒为 false，行为与从前一致。
 * 余额只在「isPro 且额度已用完」时才查 —— 这是每次刷新页面都会打到的接口，
 * 少一次查询是一次查询。文案走 pronunciationQuotaExhaustedMessage，
 * 与 evaluate 路由的 429 天然同源。
 */
export async function GET() {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  const [viewer] = db
    ? await db
        .select({
          isPro: users.isPro,
          proExpires: users.proExpires,
          isPartner: users.isPartner,
        })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1)
    : []
  const isPro = isProActive(viewer)
  const tier = membershipTier(isPro, viewer?.isPartner === 1)
  const isPartner = tier === "partner"
  const isMember = tier !== "free"
  // 会员/合伙人（含合伙人版）真正不限次数 —— null 即整段跳过计数，
  // 没有 500/1000 这类内部软上限（见 lib/membership-benefits 文件头）。
  const dailyLimit = pronunciationDailyLimit(isMember)

  // 不限次数：不查桶、也不显示剩余次数（maxCount/remaining 为 null，
  // 客户端据此渲染「不限次数」而不是「剩余 0 次」）。
  if (dailyLimit === null) {
    return NextResponse.json({
      allowed: true,
      unlimited: true,
      used: null,
      maxCount: null,
      remaining: null,
      message: "",
      needUpgrade: false,
      isPro,
      isPartner,
      // 不限次数时不存在"超额扣钻石"，这两个字段恒为 false/0；
      // 保留是为了客户端不必按 unlimited 分叉两套数据结构。
      diamondBalance: 0,
      canPayWithDiamonds: false,
      diamondCost: AI_OVERAGE_DIAMOND_COST,
    })
  }

  const peek = peekRateLimit(
    "youdao-evaluate-user-daily",
    `${session.userId}:${toShanghaiDateStr()}`,
    dailyLimit,
    DAY_MS,
  )

  return NextResponse.json({
    allowed: peek.allowed,
    unlimited: false,
    used: peek.used,
    maxCount: dailyLimit,
    remaining: peek.remaining,
    // 与 evaluate 路由的 429 文案同源（membership-benefits 的 builder），
    // 保证「卡片上的说法」与「被拒时的说法」一致。
    message: peek.allowed ? "" : pronunciationQuotaExhaustedMessage(false),
    // 免费用户被拒时才引导升级。
    needUpgrade: !peek.allowed,
    isPro,
    isPartner,
    diamondBalance: 0,
    canPayWithDiamonds: false,
    diamondCost: AI_OVERAGE_DIAMOND_COST,
  })
}
