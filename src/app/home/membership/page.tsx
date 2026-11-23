import { redirect } from "next/navigation"
import { BookOpen, Gem, ShieldCheck, Zap } from "lucide-react"
import { getUser } from "@/app/actions/auth"
import { getActiveSubscription, getUpgradeBasis } from "@/lib/subscription"
import { findPlan, memberTierLabel, partnerSeatsSold, type MemberTier } from "@/lib/pricing"
import { getPartnerSeatsSold } from "@/lib/partner-seats"
import { UPGRADE_CREDIT_ENABLED, quotePurchase } from "@/lib/membership-upgrade"
import { COMPARISON_NOTE, COMPARISON_ROWS, NOT_APPLICABLE } from "@/lib/membership-benefits"
import { MembershipHistory } from "./MembershipHistory"
import { MembershipPlans } from "./MembershipPlans"
import { TrialClaimButton } from "@/components/home/TrialClaimButton"
import { FreePartnerApply } from "../partner/FreePartnerApply"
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

/** 服务承诺（4 张卡的结构与长度；措辞按我们的真实能力写，不写不可验证的承诺）。 */
const SERVICE_PROMISES = [
  {
    Icon: ShieldCheck,
    title: "提供永久免费体验",
    body: "还在犹豫是否订阅？没关系。平台保留了永久免费的体验版本。每天都有可练习的内容，不用花一分钱也能持续学习。",
  },
  {
    Icon: Zap,
    title: "高可用极速体验",
    body: "采用高可用云服务架构与就近接入节点，语音评测与 AI 讲解均为在线实时响应，让您的学习不因等待而中断。",
  },
  {
    Icon: BookOpen,
    title: "长期研发与教研投入",
    body: "团队持续迭代产品与课程内容，不断补充新的句子与 AI 语料。您只需一次付费，即可持续享受新增内容带来的价值。",
  },
  {
    Icon: Gem,
    title: "坚持底线的亲民定价",
    body: "拒绝暴利溢价和隐藏消费。我们把运营成本压缩到极致，价格远低行业均值，只为让 AI 能力服务于每一位学习者。",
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

 /** 推广期已售席位：口径与招募页共用 `getPartnerSeatsSold()`。 */
  const partnerSeats = isPartner ? partnerSeatsSold(0) : await getPartnerSeatsSold()
 // 「价格」行在 `COMPARISON_ROWS` 里按价格页的历史顺序排在最后；这里把它调到
  // 对比表的**第一行**渲染。只调整顺序，不另写一份数字 —— 曾经额外补过一行价格，
  // 结果是同一个表格里出现两遍价格。
  const priceRow = COMPARISON_ROWS.find((row) => row.feature === "价格")
  const comparisonRows = priceRow
    ? [priceRow, ...COMPARISON_ROWS.filter((row) => row !== priceRow)]
    : COMPARISON_ROWS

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
            中译英打字练习。免费版每天 30 分钟，够你把一段话练完；需要更长时间与更多额度时再升级
            —— 三档会员卡的学习权益完全一致，只差时长与价格；合伙人版额外享有更高的 AI 口语额度。
          </p>
 {/* 我们没有时长限制，三枚胶囊改为三条真实的差异点（内容门禁 / 额度 / 终身）。 */}
          <div className="hero-highlights">
            <span>免费版每天可练 30 分钟</span>
            <span>会员卡不限时长</span>
            <span>合伙人版终身畅享</span>
          </div>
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
              您的每一分付费，都将促进产品体验的提升与课程内容的持续丰富。感谢您的支持！
            </span>
          </div>

          {/* ── 详细权益对比 ────────────────────────────────────────────────── */}
          <div className="function compact-comparison">
            <h3>详细权益对比</h3>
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
                          ["col-pro", row.quarterly],
                          ["col-partner", row.lifetime],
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

          {/* ── 免费推广申请（2026-11-21 弱化）────────────────────────────────
              合规上必须留一条「不付费也能拿到推广资格」的路径，但用户要求
              「不明显、文案别写那么多、不要下划线、不要放在会员权益卡里」。
              所以：从三张套餐卡里搬出来，退到介绍内容末尾，只留一枚「申请资格」
              小字。别加说明文案，也别做成链接色 —— 那就等于又在卖它了。
              FreePartnerApply 自带原生 dialog、身份字段与单独同意，一个都没少。 */}
          <div className="membership-apply-quiet">
            <FreePartnerApply
              wrapClassName=""
              triggerClassName="membership-apply-quiet__link"
              triggerLabel="申请资格"
            />
          </div>

          {/* ── 订阅记录 ────────────────────────────────────────────────────── */}
          <div className="membership-history-card">
            <h3>订阅记录</h3>
            <MembershipHistory />
          </div>
        </div>
      </div>
    </div>
  )
}
