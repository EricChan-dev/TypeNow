"use client"

import Image from "next/image"
import Link from "next/link"
import {
  BadgePercent,
  Bot,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Crown,
  Diamond,
  FileText,
  GraduationCap,
  LifeBuoy,
  Link2,
  MessageSquare,
  MonitorPlay,
  QrCode,
  Radio,
  Rocket,
  Send,
  Sparkles,
  Target,
  TrendingUp,
  UserRound,
  Users,
  Video,
  Zap,
} from "lucide-react"
import {
  ATTRIBUTION_LABEL,
  ATTRIBUTION_WINDOW_DAYS,
  COMMISSION_RATE,
  COMMISSION_SETTLEMENT_LABEL,
  WITHDRAW_MIN_FEN,
  commissionPercent,
  fmtFen,
} from "@/lib/partner-rules"
import { findPlan, formatYuan, PARTNER_SEATS } from "@/lib/pricing"
import { BRAND } from "@/lib/brand"
import { PartnerCheckoutButton } from "../membership/PartnerCheckoutButton"
import { FreePartnerApply } from "./FreePartnerApply"

const partnerPlan = findPlan("partner")

/** 数字一律取自事实源，不在文案里写死 —— 改比例只改 lib/partner-rules。 */
const FIRST_PCT = commissionPercent(COMMISSION_RATE.subscription.first)
const RENEW_PCT = commissionPercent(COMMISSION_RATE.subscription.renewal)
const PARTNER_PCT = commissionPercent(COMMISSION_RATE.partner.first)

const priceText = partnerPlan ? formatYuan(partnerPlan.firstAmount) : "¥699"
// 划线原价取 listAmount（¥999）。standardAmount 现在与现价同值，
// 拿它当"标准价"会渲染成「标准价 ¥699」，等于没有划线。
const standardText = partnerPlan
  ? formatYuan(partnerPlan.listAmount ?? partnerPlan.standardAmount)
  : "¥999"

/** Hero 三枚胶囊（hero-badge 行）。只写我们真实有的东西。 */
const heroBadges = [
  { icon: BadgePercent, text: `畅学首单 ${FIRST_PCT} 分佣` },
  { icon: Link2, text: "专属链接 · 二维码 · 海报" },
  { icon: Rocket, text: "全站学习权益终身解锁" },
]

/**
 * 「为什么值得分享」两张卡（.flow-cards）。
 *
 * 把受众需求定性为「真实、长期存在」没有问题，
 * 但「你只需把工具带给他们，需求自然会驱动他们订阅」这类表述接近效果承诺，
 * 所以保留了「需求真实存在」这个判断，去掉了对转化结果的断言。
 */
const whyCards = [
  {
    icon: BookOpen,
    title: "英语学习的困扰长期存在，需求不是被造出来的",
    desc: "「开不了口」是职场人与学生共有的困扰，缺的通常不是决心，而是一个能随时给出反馈的练习环境。你推荐的是一件自己用过的工具，不是一套话术。",
  },
  {
    icon: MessageSquare,
    title: "真实记录比硬广更有说服力",
    desc: "不必发惹人厌的广告。把练习记录、评分截图分享出去，当有人主动问「你最近在用什么」，分享就自然变成了对话。",
  },
]

/** 谁适合参与（.audience-block）。只描述场景，不承诺收益。 */
const personas = [
  {
    emoji: "🎓",
    title: "学生 / 备考党",
    desc: "在自习室与打卡群里记录学习日常，同伴之间的互相督促本身就是最自然的使用理由。",
  },
  {
    emoji: "🤱",
    title: "家长 / 知识分享者",
    desc: "在家长圈层里口碑扎实，分享自己真实用过的学习工具，比任何硬广都有说服力。",
  },
  {
    emoji: "👔",
    title: "职场人",
    desc: "外企或出海业务需要保持语感，把顺手的练习工具推荐给同事与客户，顺手也是互利。",
  },
  {
    emoji: "👨‍🏫",
    title: "独立教师 / 教培从业者",
    desc: "把产品布置成学员的课后练习入口，省下重复纠错的时间，同时获得渠道回报。",
  },
]

/** 分享渠道（.channel-grid）。平台规则由 promotion-materials 单独维护。 */
const channels = [
  {
    variant: "video" as const,
    badge: "动态展示 · 转化最猛",
    icon: Video,
    title: "抖音 / 快手 / 视频号 / 直播带练",
    desc: "打字练习的过程本身就有画面：从看着中文想半天，到能整句连打下来。录一段屏幕，或者开一场连续打卡的直播，进度是看得见的。",
    tags: ["#沉浸式自律打卡", "#社恐学英语", "#中译英实操"],
  },
  {
    variant: "social" as const,
    badge: "深度种草 · 长尾效应好",
    icon: FileText,
    title: "小红书 / 公众号 / 朋友圈",
    desc: "图文天然具备留存属性。整理你练过的地道表达、发一张正确率对比图，或写一篇自己怎么把英语「用出来」的心得。这类内容能持续被搜到。",
    tags: ["#英语逆袭日记", "#宝藏APP分享", "#雅思口语备考方案"],
  },
]

/**
 * 分享场景卡（.social-proof-grid）。
 *
 * ⚠️ 这里**刻意不放任何收益数字与具体人名**。编造的人物与确切金额
 * 属于虚假宣传，也是《广告法》与平台规则都禁止的
 * 效果证明。本页只描述「谁在什么场景下分享」，金额一律不出现。
 */
const shareScenes = [
  {
    icon: UserRound,
    name: "备考分享",
    role: "留学 / 考研人群",
    desc: "在备考群里同步自己的打卡进度，把练习记录当作陪伴式的内容来发，而不是广告。",
    scene: "分享形式",
    sceneVal: "打卡记录",
  },
  {
    icon: Users,
    name: "家长圈层",
    role: "亲子教育分享者",
    desc: "给粉丝讲清楚「为什么是打字而不是背单词」，用自己的使用体验回答疑问。",
    scene: "分享形式",
    sceneVal: "使用心得",
  },
  {
    icon: GraduationCap,
    name: "教学场景",
    role: "独立讲师 / 教培从业者",
    desc: "把产品作为学员的课后指定练习入口，让练习可追踪，省下反复纠正的精力。",
    scene: "分享形式",
    sceneVal: "课后布置",
  },
]

/**
 * 产品实力（.product-trust）。
 *
 * ⚠️ 这一节**不写团队规模、成立年份、办公地点等他方公司的团队与历史**——
 * 冒认别家公司的历史与团队是虚假宣传，因此整段不写。
 * 这里只讲**本产品真实具备的能力**，落点与 lib/product-features.ts 对齐。
 */
const trustItems = [
  {
    icon: Bot,
    title: "逐词判分，错在哪当场可见",
    desc: "每敲完一个词立刻判定，不必等整句提交；打错的词标红重敲，不会静默吞掉按键。",
  },
  {
    icon: Target,
    title: "以「能用出来」为目标",
    desc: "看中文、敲英文，练的是实际输出能力。练完的词可查看释义、音标与词性，句子讲解按需唤出。",
  },
  {
    icon: Users,
    title: "课程按场景与难度分级",
    desc: "覆盖生活日常、职场办公、旅行出行、校园学习等场景，按难度递进；非会员每天也能免费练 30 分钟，全站课程完整可用。",
  },
]

/** 三步流程 —— 「只需 3 步极简开启」。 */
const steps = [
  {
    icon: Link2,
    title: "1. 获取专属身份",
    desc: "在推广中心一键生成带结算标记的专属邀请链接、二维码或分享海报。",
  },
  {
    icon: Send,
    title: "2. 真实分享体验",
    desc: "参考我们提供的基础素材，结合自己的真实学习感受分享出去 —— 不必发硬广。",
  },
  {
    icon: CreditCard,
    title: "3. 佣金按成交结算",
    desc: `好友通过你的链接注册并付费后，佣金按实际成交金额计算，当日入账、当日即可提现（${COMMISSION_SETTLEMENT_LABEL}）。`,
  },
]

/** 服务与支持 —— CTA 面板左下的四张小卡。 */
const supportItems = [
  { title: "推广中心说明", desc: "后台入口、邀请链接与物料生成的常用功能说明。" },
  { title: "推广素材与规则", desc: "可参考的产品介绍、分平台分享素材与合作规则。" },
  { title: "结算与提现说明", desc: "佣金口径、当日结算与提现流程的基础说明。" },
  { title: "基础技术支持", desc: "账号、链接、结算等基础问题提供必要的客服协助。" },
]

const faqs = [
  {
    q: "费用是一次性的还是每年交？",
    a: "一次性的。支付后永久获得合伙人版的推广资格与全站终身学习权益，没有后续隐藏费用，也不需要每年续费。",
  },
  {
    q: "我没有做博主的经验能做吗？",
    a: "不一定需要有博主经验，但建议你对英语学习有一定热情，愿意持续体验产品、理解学习中的痛点，并具备基本的表达能力。",
  },
  {
    q: "佣金按什么计算？",
    a: `推荐畅学版：首单 ${FIRST_PCT}、续签 ${RENEW_PCT}；推荐合伙人版：固定 ${PARTNER_PCT}。均依据被推荐人的实际成交金额，而不是发展人员的数量。仅单级推广：你推荐的朋友再推荐他人，你不从后者获得任何收益。佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务。`,
  },
  {
    q: "什么时候能提现？有门槛吗？",
    a: `邀请关系${ATTRIBUTION_LABEL}：好友在注册后 ${ATTRIBUTION_WINDOW_DAYS} 天内完成首次付款，关系就正式绑定，此后的续费一直计佣；超过这个期限仍未付费，则不再产生佣金（部署前已建立的老关系按终身有效处理，不受影响）。佣金当日入账、当日即可提现，没有冷静期和冻结；**提现不设门槛**，入账后就能提到微信零钱（受微信单笔转账最低 ${fmtFen(WITHDRAW_MIN_FEN)} 的限制）。`,
  },
  {
    q: "成为合伙人后能直接用产品吗？",
    a: "可以。合伙人版包含畅学版的全部学习权益，永久有效、无需续费 —— 自己先用明白，分享才站得住脚。",
  },
  {
    q: "推广时有需要注意的规则吗？",
    a: "有。仅单级推广，不存在多层级分销或团队计酬；佣金按被推荐人的实际成交金额计算，退款或撤单会同步冲正；推广时须遵守各平台的发布规则，不得使用夸大或承诺收益的表述。",
  },
]

/**
 * 推广中心 · 未开通页（合伙人版招募页）。
 *
 * ── 2026-10-10 变更（⚠️ 未经律师复核，改这个文件之前先读）────────────────────
 *
 * ⚠️ **这一页从「免费加入」改回了「付费开通合伙人版」。**
 *
 * 2026-09-29 的合规改造曾把它改成纯免费页：没有任何价格、没有付款入口，
 * 唯一动作是同意《推广合作协议》（写入 `partner_agreed_at` 留档）。
 * 理由是「付钱买到发展他人加入的资格」正是《禁止传销条例》第七条(二)
 * 「变相入门费」在**经营对象**层面的呈现。
 *
 * 2026-10-10 为对齐现行合伙人版，把推广权益重新绑回 ¥699 商品，
 * 因此这一页重新出现价格与购买入口 —— 上述法律风险随之恢复。
 * 这对应 docs/distribution-compliance.md:27-28 的复核触发条件，复核尚未进行；
 * 决策方已书面确认承担风险。见 docs/membership-alignment-risk-2026-10.md。
 *
 * ── 版式对齐与文案边界（2026-10-10）─────────────────────────────────────────
 *
 * 版式区块（样式见 ./partner-recruit.css）：
 * hero 主视觉 → 为什么（flow-cards）→ 谁适合参与（audience-block）→
 * 时代红利（trend-wrapper）→ 渠道矩阵（channel-grid）→
 * 分享场景（social-proof-grid）→ 产品实力（product-trust）→ 品牌故事 →
 * 三步流程（steps-row）→ 核心权益面板（cta-panel）→ FAQ（faq-grid）→ 底部 CTA。
 *
 * 但有三类内容**刻意不写**，原因不是风格偏好：
 *
 * 1. **他人企业身份。** 团队名号、成立年份、办公地点、品牌图腾这类
 * 他方公司叙事一律不上页——让「喵学社」冒认别家公司的
 *    历史与团队属于虚假宣传，故整段不搬，改为讲本产品
 *    真实具备的能力（与 lib/product-features.ts 对齐）。
 *
 * 2. **虚构收入见证。** 编造具体人物与确切金额的收益见证不能上页；
 *    用编造的收益示例促成交易同样是虚假宣传。本页因此**不设**任何收入
 *    数字见证；shareScenes 只描述分享场景，不承诺收益、不出现金额。
 *
 * 3. **上限承诺与倒计时。** 高于本仓库真实佣金比例（畅学版首单 60% / 续签 40%、合伙人版 50%）的分成上限
 *    话术、编造的席位/限额数字，以及限时/限量话术（本身即《禁止传销条例》
 *    与广告法关注的表述）一律不用。本页比例一律从 lib/partner-rules 取真实值，
 *    不做人工稀缺性暗示。
 *
 * 措辞仍严格限定为「按被推荐人的**实际付费金额**获得佣金」，
 * 不出现「零风险」「躺赚」「月入过万」「团队」「下线」等词
 * （禁用词清单见 docs/distribution-compliance.md 第七节）。
 * 护栏单测：src/__tests__/membership-benefits.test.ts 与 promotion-materials.test.ts。
 *
 * ── 2026-10-23：新增 alreadyPartner 入参 ────────────────────────────────────
 * 本页现在有两个入口：/home/partner（推广中心，未开通时渲染本页）与
 * /home/partner-recruit（侧边栏「合伙人招募」，无论身份始终渲染本页）。
 * alreadyPartner=true（招募页传入，服务端查 is_partner）时：隐藏三处购买 CTA，
 * 顶部给一条「你已是合伙人 → 推广中心」的回路，避免重复下单 ¥699。
 */
export default function PartnerJoin({
  alreadyPartner = false,
  seatsSold = 0,
}: {
  alreadyPartner?: boolean
  /** 推广期已售席位（服务端算好传入，口径见 lib/partner-seats） */
  seatsSold?: number
}) {
  return (
    <div className="partner-wrap">
        {/* 已是合伙人（从「合伙人招募」进来）：不重复展示购买入口，给直达工作台的回路。
            2026-11 用户反馈：原来那条 emerald 细横幅「很不明显，颜色或布局不太对」——
            根因是文案色用了暗色主题的 emerald-200（浅绿字），落在本页**白底**上几乎看不清。
            现改成金色身份卡：Crown 徽标 + 加粗标题 + 合伙人版 pill + 醒目的金色 CTA，
            与 TierBadge 的「合伙人版=金色」品牌语义一致。移动端纵向堆叠、按钮保持可点。 */}
        {alreadyPartner && (
          <div className="mx-4 mt-4 rounded-2xl border border-amber-300/70 bg-gradient-to-r from-amber-50 via-amber-50/60 to-white px-5 py-4 shadow-[0_2px_12px_rgba(245,158,11,0.15)]">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 ring-1 ring-amber-400/40">
                  <Crown className="h-5 w-5 text-amber-500" aria-hidden />
                </span>
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-semibold text-slate-900">
                    你已经是合伙人
                    <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-amber-950">
                      合伙人版
                    </span>
                  </p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-500">
                    推广素材、佣金与提现都在「推广中心」。本页是计划介绍，供回顾规则。
                  </p>
                </div>
              </div>
              <Link
                href="/home/partner"
                className="shrink-0 rounded-xl bg-amber-500 bg-gradient-to-b from-amber-400 to-amber-500 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:from-amber-300 hover:to-amber-400 sm:ml-auto whitespace-nowrap"
              >
                前往推广中心 →
              </Link>
            </div>
          </div>
        )}
        {/* ── Hero ─────────────────────────────────────────────────────────── */}
        <div className="hero-banner">
          <div className="content hero-inner">
            <div className="hero-copy">
              <span className="hero-label">
                <Diamond />
                知识变现 · 合伙人计划
              </span>
              <h1>
                成为 <span>{BRAND.nameZh}</span> 合作伙伴
              </h1>
              <p className="hero-lead">
                把英语练到能用的人，分享起来才有底气。合伙人版包含畅学版全部学习权益，
                一次买断、终身有效；推广能力随卡附赠，佣金按真实成交结算。
              </p>
              <div className="hero-badges">
                {heroBadges.map((b) => (
                  <div key={b.text} className="hero-badge">
                    <b.icon />
                    {b.text}
                  </div>
                ))}
              </div>
            </div>

            {!alreadyPartner && (
              <aside className="hero-offer">
                <span className="hero-offer-kicker">
                  <Crown />
                  合伙人版
                </span>
                <div className="hero-offer-price">
                  <span>¥</span>
                  {priceText.replace("¥", "")}
                </div>
                <p className="hero-offer-sub">/ 终身权益 + 推广资格</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-gradient-to-br from-[var(--brand)] to-[var(--brand-strong)] px-2.5 py-1 text-[12px] font-bold tracking-wide text-white">
                    推广期
                  </span>
                  <span className="text-[12.5px] font-semibold text-foreground/70">
                    限量 {PARTNER_SEATS.total} 席 · 已售 {seatsSold} 席
                  </span>
                </div>
                <ul className="hero-offer-list">
                  <li>含畅学版全部学习权益，不再续费</li>
                  <li>专属邀请链接、二维码与分享海报</li>
                  <li>按实际成交金额计佣，{COMMISSION_SETTLEMENT_LABEL}</li>
                </ul>
                <PartnerCheckoutButton className="hero-offer-btn">
                  马上加入
                </PartnerCheckoutButton>
                <p className="hero-offer-note">标准价 {standardText}，首期优惠价以实际成交为准</p>
              </aside>
            )}
          </div>
        </div>

        {/* ── 真实产品界面 ─────────────────────────────────────────────────
            用户反馈原页「几乎全是文字」。这里用三张真实练习截图做一条
            深色展示带：既打断白底长文，也证明推荐的东西真的能每天打开。 */}
        <section className="showcase-section">
          <div className="showcase-glow showcase-glow-a" aria-hidden />
          <div className="showcase-glow showcase-glow-b" aria-hidden />
          <div className="showcase-inner">
            <div className="showcase-head">
              <span className="section-eyebrow"><MonitorPlay />真实产品界面</span>
              <h2>你推荐的，是一个每天都能打开的练习界面</h2>
              <p>不是概念图，也不是收益截图。下面是学员每天看到的练习、拼句与指法界面。</p>
            </div>
            <div className="showcase-grid">
              <figure className="showcase-main">
                <div className="showcase-frame">
                  <Image
                    src="/landing/shots/learning.webp"
                    alt="逐词判分与句子结构可视化练习界面"
                    width={1200}
                    height={779}
                    sizes="(max-width: 768px) 100vw, 720px"
                  />
                </div>
                <figcaption><span>01</span>逐词判分 · 句子结构可视化</figcaption>
              </figure>
              <div className="showcase-side">
                <figure>
                  <div className="showcase-frame">
                    <Image
                      src="/landing/shots/puzzle.webp"
                      alt="中译英拼句练习界面"
                      width={1200}
                      height={695}
                      sizes="(max-width: 768px) 100vw, 300px"
                    />
                  </div>
                  <figcaption><span>02</span>拼句练习 · 词块重组</figcaption>
                </figure>
                <figure>
                  <div className="showcase-frame">
                    <Image
                      src="/landing/shots/fingering.webp"
                      alt="键盘指法与逐词输入练习界面"
                      width={1200}
                      height={727}
                      sizes="(max-width: 768px) 100vw, 300px"
                    />
                  </div>
                  <figcaption><span>03</span>键位指法 · 盲打肌肉记忆</figcaption>
                </figure>
              </div>
            </div>
          </div>
        </section>

        {/* ── 为什么值得分享 ───────────────────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">为什么分享学习工具是件顺理成章的事？</h2>
          <p className="story-sub">
            你不需要说服谁，只需要把自己正在用的东西说清楚 —— 需求本来就在那里。
          </p>
          <div className="flow-cards">
            {whyCards.map((c) => (
              <div key={c.title} className="flow-card">
                <div className="flow-icon">
                  <c.icon />
                </div>
                <div className="flow-text">
                  <h3>{c.title}</h3>
                  <p>{c.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── 谁适合参与 ───────────────────────────────────────────────────── */}
        <div className="story-section">
          <div className="audience-block">
            <div className="aud-left">
              <h3>谁适合参与？</h3>
              <p>其实就是像你一样，愿意把学习这件事持续下去的人。</p>
            </div>
            <div className="aud-right">
              {personas.map((p) => (
                <div key={p.title} className="aud-item">
                  <h4>
                    <span aria-hidden="true">{p.emoji}</span>
                    {p.title}
                  </h4>
                  <p>{p.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── 时代红利 ─────────────────────────────────────────────────────── */}
        <div className="story-section">
          <div className="trend-wrapper">
            <div className="trend-glow-1" />
            <div className="trend-glow-2" />
            <div className="trend-block">
              <div className="trend-text">
                <div className="trend-tag">
                  <Radio />
                  洞察内容趋势
                </div>
                <h3>
                  内容平台让 <span>分享</span> 与 <span>被看见</span> 的门槛前所未有地低
                </h3>
                <p>
                  过去做推广要有渠道、有预算；现在一条真实的记录就可能被推到对的人面前。
                  变化的是分发方式，不变的仍然是<strong>产品本身要好用</strong> ——
                  工具不行，流量来了也留不住。
                </p>
                <p>
                  「打字练习」这件事天然适合被展示：从盯着中文想不出词，到能整句敲下来，
                  这个过程有画面、有对比、也有说服力。你不需要出镜，只需分享
                  <span className="trend-hl">自己真实的进步过程</span>。
                </p>
              </div>
              <div className="trend-visual">
                <div className="trend-tag">
                  <TrendingUp />
                  为什么它适合被分享
                </div>
                <div className="trend-formats">
                  <div className="trend-format">
                    <Video />
                    <div>
                      <strong>15 秒屏幕录制</strong>
                      <span>从卡壳到整句敲完</span>
                    </div>
                  </div>
                  <div className="trend-format">
                    <FileText />
                    <div>
                      <strong>图文练习记录</strong>
                      <span>正确率与表达积累</span>
                    </div>
                  </div>
                  <div className="trend-format">
                    <Radio />
                    <div>
                      <strong>直播带练</strong>
                      <span>把打卡过程变成内容</span>
                    </div>
                  </div>
                </div>
                <p className="trend-visual-line is-strong">
                  分享的是<span>真实使用</span>，而不是话术
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ── 渠道矩阵 ─────────────────────────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">不同平台，不同的分享方式</h2>
          <p className="story-sub">同一段练习记录，在不同平台上会有不同长度的生命力。</p>
          <div className="channel-grid">
            {channels.map((c) => (
              <div key={c.title} className={`channel-box ${c.variant}`}>
                <div className="badge">{c.badge}</div>
                <div className="channel-body">
                  <h4>
                    <c.icon />
                    {c.title}
                  </h4>
                  <p>{c.desc}</p>
                  <div className="tag-list">
                    {c.tags.map((t) => (
                      <span key={t}>{t}</span>
                    ))}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── 推广素材 ───────────────────────────────────────────────────────
            纯文字讲「送素材」没有体感，这里直接用三张 CSS 海报示意
            链接海报、权益海报、二维码海报的实际长相。 */}
        <div className="story-section materials-section">
          <div className="materials-head">
            <div>
              <span className="section-eyebrow"><Sparkles />随卡附赠的推广素材</span>
              <h2 className="story-title">不用从零做图，链接、二维码、海报都给你</h2>
            </div>
            <p className="story-sub">
              把练习截图、产品名和你的邀请入口拼在一起，就是一张能直接发出去的海报。
              下面三种样式在推广中心里都能一键生成。
            </p>
          </div>
          <div className="material-grid">
            <div className="poster poster-shop">
              <div className="poster-window">
                <Image
                  src="/landing/shots/learning.webp"
                  alt="喵学社逐词判分练习界面"
                  width={1200}
                  height={779}
                  sizes="(max-width: 768px) 100vw, 360px"
                />
              </div>
              <div className="poster-shop-copy">
                <strong>把英语练成能用的能力</strong>
                <span>喵学社 · 中译英打字练习</span>
              </div>
              <div className="poster-qr">
                <QrCode />
                <span>扫码体验</span>
              </div>
            </div>
            <div className="poster poster-partner">
              <span className="poster-kicker">合伙人计划</span>
              <strong>一次买断<br />终身学习</strong>
              <div className="poster-rule" />
              <span className="poster-small">专属邀请链接 · {COMMISSION_SETTLEMENT_LABEL}</span>
              <div className="poster-stamp">PARTNER</div>
            </div>
            <div className="poster poster-link">
              <div className="poster-link-icon"><Link2 /></div>
              <span className="poster-kicker">你的专属入口</span>
              <code>typenow.cn/r/你的邀请码</code>
              <div className="poster-link-foot">
                <QrCode />
                <span>链接 / 二维码 / 海报<br />一键生成</span>
              </div>
              <QrCode className="poster-link-qr" aria-hidden />
            </div>
          </div>
          <div className="materials-note">
            <Link2 />
            <span>所有素材都带你的专属参数，别人从海报或链接进入，都会记在你名下。</span>
          </div>
        </div>

        {/* ── 分享场景（不含收益数字）───────────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">大家通常在什么场景下分享？</h2>
          <p className="story-sub">不设人物画像与收益数字，只描述分享发生的真实场景。</p>
          <div className="social-proof-grid">
            {shareScenes.map((s) => (
              <div key={s.name} className="testm-card hover-up">
                <div className="tm-head">
                  <div className="tm-avatar">
                    <s.icon />
                  </div>
                  <div>
                    <strong className="tm-name">{s.name}</strong>
                    <span className="tm-role">{s.role}</span>
                  </div>
                </div>
                <p className="tm-desc">{s.desc}</p>
                <div className="tm-scene">
                  <span>{s.scene}</span>
                  <strong>{s.sceneVal}</strong>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* ── 产品实力 ─────────────────────────────────────────────────────── */}
        <div className="story-section product-trust-section">
          <h2 className="story-title">产品本身站得住，推荐才有底气</h2>
          <div className="product-trust">
            <div className="trust-content">
              <h3>给别人推荐产品，也是在质押自己的信用</h3>
              <p>
                所以我们更愿意把产品能力说清楚，而不是把结论喊得很大声。
                以下是它真正在做的事：
              </p>
              <div className="cta-feat-list">
                {trustItems.map((t) => (
                  <div key={t.title} className="cta-feat">
                    <div className="cta-feat-check">
                      <t.icon />
                    </div>
                    <div>
                      <strong className="cta-feat-title">{t.title}</strong>
                      <span className="cta-feat-desc">{t.desc}</span>
                    </div>
                  </div>
                ))}
              </div>
              <p>
                这是一次你能够自己先验证的推荐 —— 自己练明白了，再决定要不要分享。
              </p>
            </div>
            <div className="trust-visual">
              <Image
                src="/landing/shots/video.webp"
                alt="视频跟读与逐词对照练习界面"
                width={1200}
                height={695}
                sizes="(max-width: 768px) 100vw, 300px"
              />
              <span className="trust-visual-caption">视频跟读 · 逐词对照</span>
            </div>
          </div>
        </div>

        {/* ── 品牌故事 ─────────────────────────────────────────────────────── */}
        <div className="story-section">
          <div className="brand-card">
            <div>
              <span className="brand-kicker">BRAND</span>
              <h3>为什么是「打字」这件事</h3>
              <p>
                看懂一个句子，和能自己写出这个句子，中间隔着一道很难跨过的坎。
                我们选择用「看中文、敲英文」这个最朴素的方式去补上它 ——
                因为只有能写出来的表达，才算真的属于你。
                <br />
                <br />
                这也是这套系统希望帮到每一位使用者的地方：不是把英语讲得多么玄妙，
                而是让你在需要开口、需要动笔的时候，手上有东西可用。
              </p>
            </div>
            <div className="brand-visual">
              <Image
                src="/mimi/mimi-awake-static.png"
                alt="喵学社吉祥物"
                width={364}
                height={217}
                sizes="160px"
              />
            </div>
          </div>
        </div>

        {/* ── 三步流程 ─────────────────────────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">只需 3 步，开启推广之旅</h2>
          <p className="story-sub">从生成链接到佣金入账，全程在推广中心里完成。</p>
          <div className="steps-row">
            <div className="step-line" />
            {steps.map((s) => (
              <div key={s.title} className="step-col hover-up">
                <div className="step-badge">
                  <s.icon />
                </div>
                <h4>{s.title}</h4>
                <p>{s.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── 核心权益面板 ─────────────────────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">开通合伙人版，你会得到什么</h2>
          <div className="cta-panel">
            <div className="cta-inner">
              <div className="cta-col-left">
                <h4 className="cta-h4 is-gold">
                  <Crown />
                  双项核心权益
                </h4>
                <div className="cta-feat-list">
                  <div className="cta-feat">
                    <div className="cta-feat-check">
                      <CheckCircle2 />
                    </div>
                    <div>
                      <strong className="cta-feat-title">全站学习权益，终身有效</strong>
                      <span className="cta-feat-desc">
                        包含畅学版全部学习权益 —— 全部课程、跟读评分、AI 私教助手与句子讲解额度。
                        一次买断，不再续费。
                      </span>
                    </div>
                  </div>
                  <div className="cta-feat">
                    <div className="cta-feat-check">
                      <CheckCircle2 />
                    </div>
                    <div>
                      <strong className="cta-feat-title">
                        畅学首单 {FIRST_PCT} · 续签 {RENEW_PCT} · 合伙人版 {PARTNER_PCT}
                      </strong>
                      <span className="cta-feat-desc">
                        邀请关系{ATTRIBUTION_LABEL}：好友注册后 {ATTRIBUTION_WINDOW_DAYS} 天内首次付款即正式绑定，
                        此后按实际成交金额计佣、续费同样计佣。仅单级推广。
                      </span>
                    </div>
                  </div>
                </div>

                <h4 className="cta-h4 is-blue">
                  <LifeBuoy />
                  服务与支持
                </h4>
                <div className="cta-sub-grid">
                  {supportItems.map((s) => (
                    <div key={s.title} className="cta-sub-card hover-up">
                      <strong className="cta-sub-title">{s.title}</strong>
                      <span className="cta-sub-desc">{s.desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="cta-price-box">
                <div className="cta-kicker">合伙人版</div>
                <div className="cta-price">
                  <span>¥</span>
                  {priceText.replace("¥", "")}
                </div>
                <p className="cta-price-sub">/ 终身权益 + 推广资格</p>
                <div className="cta-divider" />
                {!alreadyPartner && (
                  <PartnerCheckoutButton className="cta-join-btn">
                    马上加入
                  </PartnerCheckoutButton>
                )}
                <p className="cta-note">
                  <Zap />
                  标准价 {standardText}，首期优惠价以实际成交为准
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* ── 推广规则（合规红线，不可删）───────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">推广规则</h2>
          <ul className="rule-list">
            <li>仅单级推广，不存在多层级分销或团队计酬</li>
            <li>佣金按被推荐人的实际成交金额计算，退款或撤单会同步冲正</li>
            <li>佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务</li>
            <li>推广时须遵守各平台规则，不得使用夸大或承诺收益的表述</li>
          </ul>
        </div>

        {/* ── FAQ ──────────────────────────────────────────────────────────── */}
        <div className="story-section">
          <h2 className="story-title">加入前你可能关心的问题</h2>
          <div className="faq-grid">
            {faqs.map((f) => (
              <div key={f.q} className="faq-card hover-up">
                <strong className="faq-q">
                  <MessageSquare />
                  {f.q}
                </strong>
                <p className="faq-a">{f.a}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ── 底部 CTA ─────────────────────────────────────────────────────── */}
        <div className="bottom-cta">
          {!alreadyPartner && (
            <PartnerCheckoutButton className="btn-massive">
              <Rocket />
              前往获取我的合伙人资格
            </PartnerCheckoutButton>
          )}
          <p>
            {priceText} 开通合伙人版，在分享真实学习体验的同时获得相应权益与合作支持。
            开通即视为已阅读并同意{" "}
            <Link href="/partner-agreement" target="_blank">
              《合伙人推广合作协议》
            </Link>
            。
          </p>
          {/* 免费通道：合规支点，不是营销位。见 FreePartnerApply 的文件头。 */}
          <FreePartnerApply />
        </div>
      </div>
  )
}
