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
  pronunciationDailyCap,
  pronunciationQuotaExhaustedMessage,
} from "@/lib/membership-benefits"
import { getDiamondBalance } from "@/lib/diamond-ledger"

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
 * `lib/membership-benefits`（`pronunciationDailyCap` / `membershipTier`），
 * 与 `api/youdao/evaluate/route.ts` 共用同一份判定。
 * 两处一旦漂移，会出现「这里说还有次数、点下去却被 429」的鬼故事。
 *
 * **2026-11 起合伙人单独一档**：此前这里刻意不豁免合伙人，因为 evaluate
 * 路由只认 `isProActive`、显示「无限次」而路由照旧 429 就是撒谎。
 * 现在两边同时按三档取值，界面与路由不会再各说各话。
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
  const tier = membershipTier(isPro, Boolean(viewer?.isPartner))
  // maxCount 是**软上限**（会员 500 / 合伙人 1000），对外口径是「不限次」。
  // 之所以还返回它：客户端拿它做兜底文案；只要服务端给了 message，
  // 用户看到的就是 message（buildSpeakingLimitMessage 优先用 message），
  // 软上限的具体数字不落到界面上。
  const maxCount = pronunciationDailyCap(tier)

  const peek = peekRateLimit(
    "youdao-evaluate-user-daily",
    `${session.userId}:${toShanghaiDateStr()}`,
    maxCount,
    DAY_MS,
  )

  // 钻石余额只在「会员 且 免费额度已用完」时才查（见文件头注释的口径说明）。
  const diamondBalance = isPro && !peek.allowed ? await getDiamondBalance(session.userId) : 0
  const canPayWithDiamonds = isPro && !peek.allowed && diamondBalance >= AI_OVERAGE_DIAMOND_COST

  return NextResponse.json({
    allowed: peek.allowed,
    used: peek.used,
    maxCount,
    remaining: peek.remaining,
    // 与 evaluate 路由的 429 文案同源（membership-benefits 的 builder），
    // 保证「卡片上的说法」与「被拒时的说法」一致；会员分支自动带钻石口径。
    message: peek.allowed ? "" : pronunciationQuotaExhaustedMessage(isPro, diamondBalance),
    // 免费用户被拒时才引导升级；会员被拒升级也没用 —— 想继续走钻石兜底。
    needUpgrade: !peek.allowed && !isPro,
    isPro,
    // 钻石兜底口径：客户端据此放行录音 + 拼提示文案。
    diamondBalance,
    canPayWithDiamonds,
    diamondCost: AI_OVERAGE_DIAMOND_COST,
  })
}
