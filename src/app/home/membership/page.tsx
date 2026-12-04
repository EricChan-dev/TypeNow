import { redirect } from "next/navigation"
import { BookOpen, Gem, ShieldCheck, Zap } from "lucide-react"
import { getUser } from "@/app/actions/auth"
import { getActiveSubscription, getUpgradeBasis } from "@/lib/subscription"
import { findPlan, formatYuan, memberTierLabel, type MemberTier } from "@/lib/pricing"
import { getPartnerSeatsSold } from "@/lib/partner-seats"
import { UPGRADE_CREDIT_ENABLED, quotePurchase } from "@/lib/membership-upgrade"
import { COMPARISON_NOTE, COMPARISON_ROWS, NOT_APPLICABLE } from "@/lib/membership-benefits"
import { MembershipHistory } from "./MembershipHistory"
import { MembershipPlans } from "./MembershipPlans"
import { TrialClaimButton } from "@/components/home/TrialClaimButton"
import "./membership-upgrade.css"

/**
 * 会员权益页。
 *
 * 版式沿用登录页（app/login）与首页内容区（app/home/home-ref.css）的先例：
 * 只搬**表现层**，业务逻辑、路由与全部数字仍走本项目的事实源。
 *
 * 写这个页面时守住的几条规矩：
 * 1. 定价不写死在 button 的 `data-price` 属性里 —— 那种写法改价时必然漂移，
 *      数字一律从 `lib/pricing` 取。
 * 2. 对比表不写我们**没有的功能**
 *      （如「发音偏好选择」「高级 AI 语音引擎」）。写上去等于虚假宣传，
 *      正是 `lib/membership-benefits` 文件头记录过的「7 条里 4 条是代码里不存在的
 *      功能」那个坑。所以表格里只渲染 `COMPARISON_ROWS` 的行。
 *      （「分段练习」已上线并改名「拆句重组」，不再是“没有的功能”；是否
 *      写进对比表另议，不在本页注释的约束范围内。）
 * 3. 「练习时长 30 分钟」这类免费限额我们没有（打字练习人人不限次），
 *      首页 hero 的三枚胶囊相应改成我们真实的差异点。
 *
 * 三张套餐卡在 `./MembershipPlans`（客户端组件）—— 会员卡上有月/季/年切换。
 */

/** 当前身份的一句话摘要（压成 hero 下方一行，不占版面）。 */
function statusLine(memberTier: MemberTier, proExpires: Date | null): string {
  if (memberTier === "partner") return `${memberTierLabel(memberTier)} · 永久有效，无需续费`
  if (memberTier === "free") return `${memberTierLabel(memberTier)} · 尚未开通付费权益`
  const plan = memberTierLabel(memberTier)
  if (!proExpires) return plan
  const d = proExpires
  return `${plan} · 有效期至 ${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`
}

/** 服务承诺（4 张卡的结构与长度；措辞按我们的真实能力写，不写不可验证的承诺）。
 *  2026-11-30 去 AI 腔：删掉「高可用架构/就近接入节点/压缩到极致/服务于每一位
 *  学习者」这类空话，只留用户能验证的事实（免费额度、实时响应、续费同价）。 */
const SERVICE_PROMISES = [
  {
    Icon: ShieldCheck,
    title: "免费版一直都在",
    body: "不订阅也能每天练 30 分钟，课程和内容照常更新。先免费练出效果，再决定要不要付费。",
  },
  {
    Icon: Zap,
    title: "练习不卡顿",
    body: "句子朗读、语音评测和 AI 讲解都是在线实时返回，做完一题马上进下一题，不用排队等结果。",
  },
  {
    Icon: BookOpen,
    title: "内容持续更新",
    body: "课程库和句子一直在加新。会员有效期内的新内容直接可用，不需要再花一笔钱。",
  },
  {
    Icon: Gem,
    title: "定价透明",
    body: "三档会员首购和续费同价，没有隐藏消费；成本控制得紧，价格比行业均价低。",
  },
] as const

/** 需要按「金额胶囊」渲染合伙人列的佣金类行（值为「会员卡 X% · 合伙人版 Y%」）。 */
const COMMISSION_FEATURES = new Set(["首次付款佣金", "续费佣金"])

export default async function MembershipPage() {
  const user = await getUser()
  if (!user) redirect("/login")

  let memberTier: MemberTier = "free"
  if (user.isPartner) memberTier = "partner"
  else if (user.isPro) {
    const sub = await getActiveSubscription(user.id)
    memberTier = (sub?.plan as "monthly" | "quarterly" | "yearly") ?? "trial"
  }

  const isPartner = memberTier === "partner"
  // 还能领体验会员吗？与 /api/auth/me 同口径（非会员 + 从未领过）。
  // 这里是**额外的**入口：全站顶部还有一条常驻横幅（TrialPromoBanner）。
  const trialAvailable = memberTier === "free" && user.trialClaimedAt == null

  // 升级到合伙人版时，「当前会员剩余权益」能抵多少钱（分）。
  //
  // 只用于**展示**：真正报给微信的金额由 /api/payment/create-order 用同一个
  // 纯函数重算（`lib/membership-upgrade` 的 quotePurchase），页面传什么都不影响
  // 价格 —— 定价权不能在浏览器手里。
  //
  // 已经是合伙人时没有可折算的订阅，直接跳过这次查询。
  const partnerBaseFen = findPlan("partner")?.firstAmount ?? 0
  // 抵扣已关闭（见 lib/membership-upgrade 的 UPGRADE_CREDIT_ENABLED）。
  // 关掉时连 getUpgradeBasis 那次查询都不做 —— 否则为了一次不展示的折扣多查一次库。
  const upgradeBasis = UPGRADE_CREDIT_ENABLED && !isPartner ? await getUpgradeBasis(user.id) : null
  const partnerCreditFen =
    upgradeBasis && partnerBaseFen > 0
      ? quotePurchase({ targetPlan: "partner", baseFen: partnerBaseFen, current: upgradeBasis })
          .creditFen
      : 0

  // 推广期已售席位：口径与招募页共用 `getPartnerSeatsSold()`。对所有人（含已开通
  // 合伙人）都查真实数字 —— 旧写法对合伙人走 `partnerSeatsSold(0)` 显示冻结的基线
  // 378，导致他看到的「剩余 122」永远不动（2026-11-30 用户实测发现）。「不对合伙人
  // 喊紧迫话术」只该体现在渲染样式上，不该用假数字。
  const partnerSeats = await getPartnerSeatsSold()
 // 「价格」行在 `COMPARISON_ROWS` 里按价格页的历史顺序排在最后；这里把它调到
  // 对比表的**第一行**渲染。只调整顺序，不另写一份数字 —— 曾经额外补过一行价格，
  // 结果是同一个表格里出现两遍价格。
  const priceRow = COMPARISON_ROWS.find((row) => row.feature === "价格")
  const comparisonRows = priceRow
    ? [priceRow, ...COMPARISON_ROWS.filter((row) => row !== priceRow)]
    : COMPARISON_ROWS

  const monthlyPlan = findPlan("monthly")
  const quarterlyPlan = findPlan("quarterly")
  const yearlyPlan = findPlan("yearly")
  const proPriceSummary =
    monthlyPlan && yearlyPlan
      ? `${formatYuan(monthlyPlan.firstAmount)}/月 · ${quarterlyPlan ? `${formatYuan(quarterlyPlan.firstAmount)}/季 · ` : ""}${formatYuan(yearlyPlan.firstAmount)}/年`
      : undefined
  const partnerPlan = findPlan("partner")
  const partnerPriceSummary = partnerPlan ? `${formatYuan(partnerPlan.firstAmount)} 终身买断` : undefined

  return (
    <div className="mainBox membership-upgrade-page">
      <div className="maxWidth">
        {/* ── Hero ─────────────────────────────────────────────────────────── */}
        <section className="upgrade-hero">
          <div className="upgrade-title-block">
            <h2>
              坚持这件事，值得<em>一次性投资</em>
            </h2>
          </div>
          <p className="upgrade-lead">
            免费版每天可练 30 分钟；升级会员解锁不限时长与更高 AI 额度，三档会员卡学习权益完全一致。
          </p>
          <p className="hero-status">{statusLine(memberTier, user.proExpires ?? null)}</p>
          {/* 会员中心是「想付费的人」最集中的一页：把免费体验的入口放在这里，
              让还没下定决心的人先零成本试 3 天，而不是只能直接买。 */}
          {trialAvailable && (
            <div className="hero-trial-cta">
              <TrialClaimButton className="trial-claim-btn" />
            </div>
          )}
        </section>

        <div className="introduce simple-upgrade-page">
          {/* ── 三张套餐卡（客户端：会员卡可切月/季/年）────────────────────── */}
          {/* 只传 memberTier，不传 isPro：体验会员的 is_pro 也是 1，
              拿 isPro 判「当前方案」会把会员卡误标成当前档，体验期用户升不了级
              （2026-11 用户反馈）。判断依据统一收敛到 memberTier。 */}
          <MembershipPlans
            memberTier={memberTier}
            isPartner={isPartner}
            trialAvailable={trialAvailable}
            partnerCreditFen={partnerCreditFen}
            partnerSeatsSold={partnerSeats}
          />

          {/* 虚拟商品不支持退款 —— 用户要求写在购买页最下方。
              条款页（/terms）里本来就有，但没人会在付款前翻条款；
              这里用一行小字说清「买了不退、有争议找客服」，比事后扯皮便宜。 */}
          <p className="membership-refund-note">
            会员与合伙人版均为虚拟商品，开通后不支持退款；如有争议请联系客服协商处理。
          </p>

          {/* ── 感谢语 ──────────────────────────────────────────────────────── */}
          <div className="gratitude-msg-box">
            <Gem />
            <span>
              你的每一笔付费都会花在产品迭代和内容更新上。谢谢支持！
            </span>
          </div>

          {/* ── 详细权益对比 ────────────────────────────────────────────────── */}
          <div className="function compact-comparison">
            <div className="comparison-heading-row">
              <h3>详细权益对比</h3>
              <span className="comparison-scroll-hint" aria-hidden="true">
                ← 左右滑动查看 →
              </span>
            </div>
            <div
              className="upgrade-comparison-scroll"
              tabIndex={0}
              role="region"
              aria-label="详细权益对比，可左右滑动查看"
            >
              <div className="inner">
                <div className="head three-col-head">
                  <label>
                    <small>核心功能</small>
                  </label>
                  <span>
                    <b>免费版</b>
                  </span>
                  <span>
                    <b>会员卡</b>
                  </span>
                  <span>
                    <b>合伙人版</b>
                  </span>
                </div>

                <div className="body three-col-body">
                  {comparisonRows.map((row) => (
                    <p key={row.feature}>
                      <label>
                        <strong>{row.feature}</strong>
                      </label>
                      {(
                        [
                          ["col-free", row.free],
                          [
                            "col-pro",
                            row.feature === "价格" && proPriceSummary ? proPriceSummary : row.quarterly,
                          ],
                          [
                            "col-partner",
                            row.feature === "价格" && partnerPriceSummary
                              ? partnerPriceSummary
                              : row.lifetime,
                          ],
                        ] as const
                      ).map(([cls, value]) => (
                        <span key={cls} className={cls}>
                          {value === NOT_APPLICABLE ? (
                            <span className="tc-text-muted">—</span>
                          ) : COMMISSION_FEATURES.has(row.feature) && cls === "col-partner" ? (
                            <span className="tc-badge-pill highlight">
                              <span className="tc-badge-data">{value}</span>
                            </span>
                          ) : (
                            <b>{value}</b>
                          )}
                        </span>
                      ))}
                    </p>
                  ))}
                </div>
              </div>
            </div>
            <p className="comparison-note">{COMPARISON_NOTE}</p>
          </div>

          {/* ── 我们的服务承诺 ──────────────────────────────────────────────── */}
          <div className="service-promise-title">
            <h3>
              我们的服务承诺
              <span />
            </h3>
          </div>
          <div className="upgrade-service-grid">
            {SERVICE_PROMISES.map(({ Icon, title, body }) => (
              <div key={title} className="upgrade-svc-card">
                <div>
                  <span>
                    <Icon />
                  </span>
                  <strong>{title}</strong>
                </div>
                <p>{body}</p>
              </div>
            ))}
          </div>

          {/* ── 免费推广申请：整块已撤（2026-11-23）──────────────────────────
              用户口径最后落到「只介绍权益」，所以连 11-21 那枚「申请资格」小字
              也一起收掉了：这个页面上不再有任何一个申请入口。
              合规出路没断 —— 合伙人招募页（PartnerRecruitV2/V3）与合伙人中心
              （PartnerJoin）仍然挂着 FreePartnerApply，客服也会主动告知。
              别顺手把入口补回来：付费页上的任何「不交钱也能拿到」都是卖点，
              而这正是「变相交纳费用取得发展他人加入资格」的构成材料。 */}

          {/* ── 订阅记录（无记录时组件自行折叠，避免未付费用户看到空白框）──── */}
          <MembershipHistory />
        </div>
      </div>
    </div>
  )
}
