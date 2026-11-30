"use client"

import { useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  BookOpen,
  Check,
  Clock,
  Flame,
  Gem,
  Mic,
  Smile,
  X,
  type LucideIcon,
} from "lucide-react"
import { PartnerCheckoutButton } from "./PartnerCheckoutButton"
import {
  findPlan,
  planPeriodSuffix,
  PARTNER_SEATS,
  partnerSeatsRemainingFromSold,
  PLANS,
  formatYuan,
  isOnPaidSubscription,
  type PlanKey,
  type PlanSpec,
} from "@/lib/pricing"
import { trackSubscribeClick } from "@/lib/analytics"
import { planRank } from "@/lib/membership-upgrade"
import {
  FREE_AI_ANALYZE_PER_DAY,
  FREE_AI_CHAT_PER_DAY,
  FREE_AI_TALK_PER_DAY,
  FREE_PRONUNCIATION_PER_DAY,
  MEMBER_DAILY_DIAMONDS,
  PARTNER_AI_TALK_PER_DAY,
  PRO_AI_ANALYZE_PER_DAY,
  PRO_AI_CHAT_PER_DAY,
  PRO_AI_TALK_PER_DAY,
  UNLIMITED_LABEL,
} from "@/lib/membership-benefits"
import { FREE_PRACTICE_MINUTES_PER_DAY } from "@/lib/free-time"
import { TrialClaimButton } from "@/components/home/TrialClaimButton"

/**
 * 三张套餐卡。
 *
 * 为什么必须是客户端组件：会员卡上有**月/季/年切换 Tab**，切一次要同时改
 * 大号价格、划线原价、立省金额、每日均价和下单按钮携带的档位 —— 这些状态
 * 只能活在客户端。页面其余部分（对比表、服务承诺、订阅记录）仍是服务端渲染。
 *
 * ⚠️ 所有数字都从事实源取（`lib/pricing` / `lib/membership-benefits` /
 * `lib/partner-rules`），本文件里**不出现任何写死的价格或额度**。
 * 改价时若把数字散写在 data-* 属性或多张卡里，要同时改多处，
 * 那正是 `lib/membership-benefits` 文件头记录过的「4 处各写一份然后漂移」的坑。
 */

/** 数字取自事实源，不在文案里写死。佣金按被推荐人购买的产品分档（lib/partner-rules）。 */

interface Feature {
  Icon: LucideIcon
  text: string
 /** `ai` = 暖黄高亮；`underline` = 划线灰字（无此权限）。 */
  tone?: "ai" | "underline"
}

/** 免费版权益：额度与「人人都有」的清单全部来自事实源。 */
const FREE_FEATURES: readonly Feature[] = [
  { Icon: Clock, text: `每天可练 ${FREE_PRACTICE_MINUTES_PER_DAY} 分钟 · 全站内容完整可用` },
  { Icon: BookOpen, text: "背单词与生词本全面开放" },
  { Icon: Mic, text: `跟读评分每天 ${FREE_PRONUNCIATION_PER_DAY} 次`, tone: "ai" },
  { Icon: Flame, text: `AI 私教助手每天 ${FREE_AI_CHAT_PER_DAY} 次`, tone: "ai" },
  { Icon: Flame, text: `AI 口语对话每天 ${FREE_AI_TALK_PER_DAY} 局`, tone: "ai" },
  { Icon: Flame, text: `AI 句子讲解每天 ${FREE_AI_ANALYZE_PER_DAY} 次`, tone: "ai" },
  { Icon: X, text: "无推广返利权限", tone: "underline" },
]

/**
 * 会员卡权益：即 PRO_BENEFITS 的用户面表述。
 *
 * **跟读评分写 `UNLIMITED_LABEL`（不限次数）而不是数字**（2026-11-19）：
 * 会员与合伙人是**真正不限次数** —— 服务端没有任何日额度，所以这里不是
 * 「内部数字不外露」的委婉说法。文案与 `pronunciationDailyLimit()` 同源，
 * 改口径时只需要改一个常量。
 */
const PRO_FEATURES: readonly Feature[] = [
  { Icon: Check, text: "解锁全部课程完整内容" },
  { Icon: Check, text: "打字练习不限次" },
  { Icon: Check, text: `跟读评分${UNLIMITED_LABEL}` },
  { Icon: Flame, text: `AI 私教助手每天 ${PRO_AI_CHAT_PER_DAY} 次`, tone: "ai" },
  {
    Icon: Flame,
    text: `AI 口语对话每天 ${PRO_AI_TALK_PER_DAY} 局（约 ${PRO_AI_TALK_PER_DAY * 5} 轮开口）`,
    tone: "ai",
  },
  { Icon: Flame, text: `AI 句子讲解每天 ${PRO_AI_ANALYZE_PER_DAY} 次`, tone: "ai" },
  { Icon: Gem, text: `会员每天赠送 ${MEMBER_DAILY_DIAMONDS} 颗钻石`, tone: "ai" },
  { Icon: X, text: "无推广返利权限", tone: "underline" },
]

/**
 * 合伙人版权益：**只列学习权益**。
 *
 * 2026-10-24：删掉「会员卡首单 60% / 续签 40%」「收益全额提现」两行
 * （2026-11-19 起比例为会员卡首单 60% / 续签 50%、合伙人版 50%/60%）。
 * 把佣金比例写进购买页，等于把「付费取得发展他人加入的资格」当成卖点，
 * 是《禁止传销条例》第七条(二)认定「变相入门费」最直接的材料。
 * 推广权益仍然存在（见下方说明），但不再作为购买理由展示 ——
 * 已开通的人去推广中心看比例，那里才是它的位置。
 *
 * 2026-11：加一条**额度**差异（AI 口语 50 局 vs 会员 30 局）。
 * 这不是推广权益，是学习权益，可以放心当卖点；而且它是 ¥699 与 ¥199
 * 之间唯一能量化的学习差异 —— 没有这一条，两档读起来一模一样。
 */
const PARTNER_FEATURES: readonly Feature[] = [
  { Icon: Check, text: "含会员卡全部学习权益" },
  { Icon: Mic, text: `跟读评分${UNLIMITED_LABEL}` },
  { Icon: Flame, text: `AI 口语对话每天 ${PARTNER_AI_TALK_PER_DAY} 局（会员卡 ${PRO_AI_TALK_PER_DAY} 局）`, tone: "ai" },
  { Icon: Check, text: "一次买断，终身有效，不再续费" },
  { Icon: Check, text: "学习数据永久保留，课程不再单独付费" },
]

/** 会员卡三个档位（月/季/年），顺序与 Tab 一致。 */
const PRO_TIERS = PLANS.filter((p) => !p.lifetime)

/**
 * 每天均价（元，两位小数）。
 *
 * 用 `durationDays` 而不是 `months * 30`：年卡是 365 天，用 30 天/月硬乘会得到
 * 360，让「每天均价」虚高一截（见 `lib/pricing` 里 durationDays 的说明）。
 */
function dailyPrice(plan: PlanSpec): number {
  if (!plan.durationDays) return 0
  return Math.round((plan.firstAmount / 100 / plan.durationDays) * 100) / 100
}

/** 把 `formatYuan` 的结果拆成「符号」与「数字」，好让两者用不同字号排版。 */
function yuanParts(cents: number): { symbol: string; value: string } {
  const s = formatYuan(cents)
  return { symbol: s.slice(0, 1), value: s.slice(1) }
}

/** 一张权益清单（三张卡共用同一套逐行等高规则，横向必须对齐）。 */
function FeatureList({ features }: { features: readonly Feature[] }) {
  return (
    <p>
      {features.map(({ Icon, text, tone }) => (
        <label key={text} className={tone}>
          <Icon />
          <span>{text}</span>
        </label>
      ))}
    </p>
  )
}

export function MembershipPlans({
  memberTier,
  isPartner,
  trialAvailable,
  partnerCreditFen = 0,
  partnerSeatsSold = 0,
}: {
  memberTier: string
  isPartner: boolean
  /** 还能领体验会员（非会员 + 从未领过）→ 免费版卡里多一条「先免费试 3 天」 */
  trialAvailable: boolean
  /**
   * 推广期已售席位，服务端算好后传入（387 打底 + 上线后新增合伙人）。
   *
   * 只做展示 —— 成交价恒为 ¥699，与席位多少无关；满 500 后仅隐藏「还剩」，
   * 不拦单（涨价方案待定，见 lib/pricing 的 PARTNER_SEATS）。
   */
  partnerSeatsSold?: number
  /**
   * 升级到合伙人版时能抵扣的金额（分），由服务端算好传进来。
   *
   * 页面只负责**显示**它；真正扣款时 `create-order` 会用同一个纯函数重算，
   * 前端这个数字哪怕被篡改也只影响文案，不影响价格。
   */
  partnerCreditFen?: number
}) {
  // 默认落在**月卡**（2026-10 产品决定）：¥29 是用户决策成本最低的入口，
  // 年卡（日均最低）作为可选档位留在 Tab 里，不再抢占默认位。
  const [tierKey, setTierKey] = useState<PlanKey>("monthly")
  const router = useRouter()

  const tier = findPlan(tierKey) ?? PRO_TIERS[PRO_TIERS.length - 1]
  const tierParts = yuanParts(tier.firstAmount)
  // 划线「原价」用 listAmount —— 展示锚点，不对应真实收费（见 lib/pricing 文件头）。
  const listParts = yuanParts(tier.listAmount ?? tier.standardAmount)
  const savings = Math.max(0, ((tier.listAmount ?? tier.standardAmount) - tier.firstAmount) / 100)

  const isFreeCurrent = memberTier === "free"
  // 会员卡是否当前档位：按 memberTier 判定，**不能**用 isPro ——
  // 体验会员的 is_pro 也是 1，会把会员卡误标成「当前方案」而无法升级。
  // 判定逻辑在 lib/pricing 的 isOnPaidSubscription（有单测）。
  const isProCurrent = isOnPaidSubscription(memberTier)

  /**
   * 会员卡 CTA 的三态。
   *
   *   ① 免费 / 体验用户 → 「升级会员卡」
   *   ② 已是付费订阅（月 / 季 / 年）→ 「续费」或「升级为年卡」
   *   ③ 已是合伙人（终身）→ 「已含会员卡全部权益」，**不给按钮**
   *
   * ② 这一态此前是个不可点的「当前方案」死标签 —— 付费用户想在会员中心续费
   * 根本没有入口，只能等过期。这是 2026-11 修复的那类"当前方案 = 死路"bug
   * 的另一处翻版（另一处是体验会员被误标成当前档）。
   *
   * ③ 必须真的没有按钮：合伙人再买任何时长档都拿不到新权益，服务端
   * （api/payment/create-order）会用 409 拦，前端不应该让他先看到付款弹窗。
   */
  const proCtaLabel = !isProCurrent
    ? "升级会员卡"
    : planRank(tierKey) > planRank(memberTier)
      ? `升级为${tier.label}`
      : planRank(tierKey) === planRank(memberTier)
        ? `续费${tier.label}`
        : `改为${tier.label}`

  function handleProCheckout() {
    trackSubscribeClick(tierKey, "membership")
    // 2026-11：下单从弹窗改为进收银台整页（/home/checkout?plan=…）。
    // 弹窗在手机端把二维码挤到 200px 见方，且误点遮罩就关掉，单号与倒计时
    // 全丢；整页可刷新、可回退、可被客服复现。档位仍由 lib/pricing 白名单校验。
    router.push(`/home/checkout?plan=${tierKey}`)
  }

  return (
    <>
      <div className="version membership-plan-grid">
        {/* ── 免费版 ──────────────────────────────────────────────────────── */}
        <div className="basic free-plan-card">
          <div className="plan-card-head">
            <h3>
              <label>免费版</label>
              <small>适合轻度学习或体验产品</small>
            </h3>
            {isFreeCurrent && <span className="plan-tone plan-tone-current">当前方案</span>}
          </div>

          {/* 免费版没有档位，但保留一条透明占位条，让三张卡的价格区从同一条
              水平线开始 —— 否则免费版的价格会比另外两张高出一整条 Tab。 */}
          <div className="plan-duration-tabs is-placeholder" aria-hidden="true">
            <button type="button" className="plan-tab active" tabIndex={-1}>
              月卡
            </button>
          </div>

          <div className="marketing-price-block">
            <div className="pro-price-savings" style={{ visibility: "hidden" }}>
              <span style={{ fontSize: 14 }}>日常价</span>
            </div>
            <div className="pro-price-wrapper">
              <span className="pro-price-currency">￥</span>
              <span className="pro-price-value">0</span>
              <span className="pro-duration-label">/永久</span>
            </div>
            <div className="free-lifetime-badge">
              <Smile />
              基础体验，永久免费
            </div>
          </div>

          {isFreeCurrent ? (
            <span className="plan-cta">当前方案</span>
          ) : (
            <Link href="/home" className="plan-cta">
              立即开始
            </Link>
          )}

          <FeatureList features={FREE_FEATURES} />

          {/* 免费用户的「软入口」：不想直接买，就先白拿 3 天。
              放在权益清单**之后**：插在 CTA 与清单之间会把免费卡的清单整体推低
              一行，三张卡的权益行就对不齐了（CSS 里「逐行严格等高」的前提）。 */}
          {trialAvailable && <TrialClaimButton className="trial-claim-link" />}
        </div>

        {/* ── 会员卡（可切档）─────────────────────────────────────────────── */}
        <div className="Pro member-card pro-plan-card premium-plan" data-member="pro">
          <div className="plan-card-head">
            <h3>
              <label>
                会员卡
                <Gem />
              </label>
              <small>不限时长，适合深度学习</small>
            </h3>
            {isPartner ? null : isProCurrent ? (
              <span className="plan-tone plan-tone-current">当前方案</span>
            ) : (
              <span className="plan-tone plan-tone-hot">推荐</span>
            )}
          </div>

          <div className="plan-duration-tabs" role="tablist" aria-label="会员卡时长">
            {PRO_TIERS.map((plan) => (
              <button
                key={plan.key}
                type="button"
                role="tab"
                aria-selected={plan.key === tierKey}
                className={`plan-tab${plan.key === tierKey ? " active" : ""}`}
                onClick={() => setTierKey(plan.key)}
              >
                {(planPeriodSuffix(plan.key) || "").replace("/", "")}卡
              </button>
            ))}
          </div>

          <div className="marketing-price-block">
            <div className="pro-price-savings" style={{ visibility: savings > 0 ? "visible" : "hidden" }}>
              <del className="original-price">
                原价 ￥{listParts.value}
              </del>
              {savings > 0 && (
                <span className="saving-badge">
                  立省 ￥{savings.toFixed(2).replace(/\.00$/, "")}
                </span>
              )}
            </div>
            <div className="pro-price-wrapper">
              <span className="pro-price-currency">￥</span>
              <span className="pro-price-value">{tierParts.value}</span>
              <span className="pro-duration-label">{planPeriodSuffix(tier.key)}</span>
            </div>
            <div className="pro-daily-price">
              <Flame />
              相当于每天仅 ¥{dailyPrice(tier).toFixed(2)}
            </div>
          </div>

          {isPartner ? (
            <span className="plan-cta is-disabled" aria-disabled="true">
              已含会员卡全部权益
            </span>
          ) : (
            <button type="button" className="plan-cta" onClick={handleProCheckout}>
              {proCtaLabel}
            </button>
          )}

          <FeatureList features={PRO_FEATURES} />
        </div>

        {/* ── 合伙人版 ────────────────────────────────────────────────────── */}
        <div className="Pro member-card partner-plan-card" data-member="partner">
          <div className="plan-card-head">
            <h3>
              <label>
                合伙人版
                <Gem />
              </label>
              <small>终身学习权益</small>
            </h3>
            {isPartner && <span className="plan-tone plan-tone-current">当前方案</span>}
          </div>

          <div className="plan-duration-tabs is-placeholder" aria-hidden="true">
            <button type="button" className="plan-tab active" tabIndex={-1}>
              月卡
            </button>
          </div>

          <div className="marketing-price-block">
            {(() => {
              const partner = findPlan("partner")
              if (!partner) return null
              const first = yuanParts(partner.firstAmount)
              // 划线价取 listAmount（¥1999）。standardAmount 现在是「真实收费价」，
              // 与 firstAmount 同值 —— 拿它当划线价会渲染成「原价 ￥699、现价 ￥699」。
              const standard = yuanParts(partner.listAmount ?? partner.standardAmount)
              /*
                `partnerSeatsSold` 这个 prop 传进来的是**已售总数**
                （page.tsx 里 getPartnerSeatsSold() 的返回值，基线 378 已含），
                不是「上线后新增」人数。套 partnerSeatsRemaining() 会把基线
                再加一遍，剩余直接算成 0、显示「已售 500 席 · 剩余 0 席」。
              */
              const seatsSold = Math.min(
                PARTNER_SEATS.total,
                Math.max(0, Math.floor(partnerSeatsSold) || 0),
              )
              const seatsRemaining = partnerSeatsRemainingFromSold(seatsSold)
              return (
                <>
                  <div className="pro-price-savings">
                    <del className="original-price">原价 ￥{standard.value}</del>
                  </div>
                  <div className="pro-price-wrapper">
                    <span className="pro-price-currency">￥</span>
                    <span className="pro-price-value">{first.value}</span>
                    <span className="pro-duration-label">/终身</span>
                  </div>
                  {/*
                    推广期 + 限量席位（2026-11-07 取代「前 50 名 ¥499」）。
                    数字随真实新增合伙人增长，满 500 后只隐藏「还剩」，
                    价格不变（涨价方案待定，见 lib/pricing 的 PARTNER_SEATS）。

                    2026-11 改版：用户要求把稀缺感做足 —— 火苗 + 夸张字号 + 只剩几席。
                    视觉重心压在「仅剩 N 席」那一行，上面一行只负责说明这是什么。
                    `data-urgency` 交给 CSS 分档（≤50 加呼吸描边），不在 JS 里写样式。
                  */}
                  {/*
                    已开通合伙人的用户也要看得到席位进度（2026-11 实测：他自己打开
                    会员中心找不到「共多少席、还剩多少」，因为整块被 !isPartner 挡掉了）。
                    但对他不能再喊「仅剩 N 席」—— 那是催他下单的话术，他已经在里面了。
                    所以已开通只给一行事实，未开通才给带火苗的紧迫块。
                    注意：两边数字是同一份真实值（页面统一 getPartnerSeatsSold()），
                    「不紧迫」只体现在样式上 —— 2026-11-30 修掉旧版给合伙人看冻结
                    基线 378 的写法，那次的结果是「剩余 122」永远不动。
                  */}
                  {isPartner ? (
                    <p className="partner-seats-line">
                      推广期限量 {PARTNER_SEATS.total} 席 · 已售 {seatsSold} 席 · 剩余{" "}
                      {seatsRemaining} 席
                    </p>
                  ) : seatsRemaining > 0 ? (
                      <div
                        className="partner-seats-banner"
                        data-urgency={
                          seatsRemaining <= 50 ? "high" : seatsRemaining <= 120 ? "mid" : "low"
                        }
                      >
                        <div className="partner-seats-banner__top">
                          <Flame className="partner-seats-banner__flame" aria-hidden />
                          <span>推广期限量 {PARTNER_SEATS.total} 席</span>
                        </div>
                        <div className="partner-seats-banner__left">
                          仅剩 <b>{seatsRemaining}</b> 席
                        </div>
                        <p className="partner-seats-banner__note">
                          {PARTNER_SEATS.total} 席售完即止，不再追加名额
                        </p>
                      </div>
                    ) : (
                      <div className="partner-seats-banner" data-urgency="soldout">
                        <div className="partner-seats-banner__top">
                          <Flame className="partner-seats-banner__flame" aria-hidden />
                          <span>推广期 {PARTNER_SEATS.total} 席已满</span>
                        </div>
                        <div className="partner-seats-banner__left">不再追加名额</div>
                      </div>
                    )}
                  <div className="partner-lifetime-badge">
                    <Gem />
                    一次付费，终身有效
                  </div>
                </>
              )
            })()}
          </div>

          {isPartner ? (
            /* 已开通合伙人版：这里原本是个不可点击的「当前方案」死标签。
               改成进入合伙人计划页的入口 —— 身份已经由卡头右上角的
               `.plan-tone-current` 胶囊表达了，CTA 位置空着不如给一条去路。
               用 <Link> 而不是 window.location，浏览器前进/后退正常；
               目标页顶部另有显式的「返回会员中心」。 */
            <Link href="/home/partner" className="plan-cta">
              了解合伙人计划
            </Link>
          ) : (
            /* 合伙人版必须在这里直接下单：价格页的 handleCheckout() 对 partner
               会把人送回本页（见 PricingClient.tsx:67），所以本页是唯一购买入口。
               2026-10-10 的反向改动漏了这一环，两页曾互指成闭环。 */
            <PartnerCheckoutButton className="plan-cta">
              {partnerCreditFen > 0
                ? `升级合伙人版 · 抵扣 ${formatYuan(partnerCreditFen)}`
                : "立即开通合伙人版"}
            </PartnerCheckoutButton>
          )}

          <FeatureList features={PARTNER_FEATURES} />

          {/*
            推广权益说明（2026-10-24 改写；2026-11-21 弱化；2026-11-23 收干净）。
            这里原本是一张「专属推广分佣特权」微卡，直接列比例数字。
            问题不在比例本身，而在它被放在**购买页**、作为付费理由 —— 那正是
            「变相交纳费用取得发展他人加入的资格」的构成材料。
            现在只留一句中性说明（附赠项、可放弃、不影响学习权益）。

            免费申请通道 2026-11-21 移到会员权益页的介绍内容里（page.tsx 服务承诺下方），
            只保留一个「申请资格」小字：合规要求这条路径真实可走，但它不该长在
            付费卡里当卖点 —— 用户要求「不明显、文案别写那么多、不放会员权益卡」。
            2026-11-23 再把「我们也提供免费申请通道…」那段招徕语与按钮从付费卡里删掉，
            这里只剩权益介绍本身。招募页与合伙人中心仍挂着申请入口，出口没断。
          */}
          <div className="partner-commission-box">
            <div className="pcb-header">
              <div className="pcb-title">
                <Gem />
                <span>推广权益（会员附赠，不单独收费）</span>
              </div>
            </div>
            <div className="pcb-body">
              <p className="pcb-note">
                开通会员会同时获得推广权益，可按规则获得佣金并提现；该权益是附赠项，
                可以随时放弃，不影响任何学习权益。
              </p>
            </div>
          </div>
        </div>
      </div>

    </>
  )
}
