"use client"

import Image from "next/image"
import { useState } from "react"
import { findPlan, formatYuan } from "@/lib/pricing"
import {
  ATTRIBUTION_LABEL,
  COMMISSION_RATE,
  COMMISSION_SETTLEMENT_LABEL,
  COMMISSION_SETTLEMENT_NOTE,
  WITHDRAW_MIN_FEN,
} from "@/lib/partner-rules"

/**
 * 合伙人招募页改版方案（P1 / P2 / P3）· 编辑杂志风
 *
 * 视觉方向：纸感底 + 墨色字 + 一抹朱红，细线分区、不用卡片堆叠。
 * 版式差异：
 *   P1 长信   —— 单栏 760px，像一封说明信，报价块嵌在权益一节里
 *   P2 双栏   —— 左窄栏常驻标题与报价，右侧内容流
 *   P3 数据册 —— 顶部四个事实数字，下方两列分栏
 *
 * ⚠️ 合规红线不变：只讲单级推广、佣金按实际成交、不得承诺收益；
 * 免费申请通道必须始终可见可点。金额与比例沿用 lib/partner-rules。
 * 只有大标题与引导语换成了更克制的说法（用户已同意调整这两处文案）。
 */

/* ── 内容（逐字） ─────────────────────────────────────────────── */

const HERO = {
  pills: ["会员卡首单 50% · 续费 30%", "合伙人版 50% 分佣", "全站学习权益终身解锁"],
  cta: "立即开通合伙人版",
}

const PARTNER_PLAN = findPlan("partner")
const PARTNER_PRICE = PARTNER_PLAN ? formatYuan(PARTNER_PLAN.firstAmount) : "¥699"
const PARTNER_LIST_PRICE = PARTNER_PLAN?.listAmount ? formatYuan(PARTNER_PLAN.listAmount) : "¥999"
const PARTNER_RATE = `${Math.round(COMMISSION_RATE.partner.first * 100)}%`
const SUBSCRIPTION_FIRST_RATE = `${Math.round(COMMISSION_RATE.subscription.first * 100)}%`
const SUBSCRIPTION_RENEWAL_RATE = `${Math.round(COMMISSION_RATE.subscription.renewal * 100)}%`
const WITHDRAW_MIN = formatYuan(WITHDRAW_MIN_FEN)

const QUOTE = {
  name: "合伙人版",
  price: PARTNER_PRICE.replace("¥", ""),
  suffix: "/ 终身权益 + 推广资格",
  standard: `展示价 ${PARTNER_LIST_PRICE}；实收价格以结算页为准`,
  cta: "马上加入",
}

const WHY = [
  {
    title: "英语学习的困扰长期存在，需求不是被造出来的",
    body: "「开不了口」是职场人与学生共有的困扰，缺的通常不是决心，而是一个能随时给出反馈的练习环境。你推荐的是一件自己用过的工具，不是一套话术。",
  },
  {
    title: "真实记录比硬广更有说服力",
    body: "不必发惹人厌的广告。把练习记录、评分截图分享出去，当有人主动问「你最近在用什么」，分享就自然变成了对话。",
  },
]

const WHO = [
  { title: "学生 / 备考党", body: "在自习室与打卡群里记录学习日常，同伴之间的互相督促本身就是最自然的使用理由。" },
  { title: "家长 / 知识分享者", body: "在家长圈层里口碑扎实，分享自己真实用过的学习工具，比任何硬广都有说服力。" },
  { title: "职场人", body: "外企或出海业务需要保持语感，把顺手的练习工具推荐给同事与客户，顺手也是互利。" },
  { title: "独立教师 / 教培从业者", body: "把产品布置成学员的课后练习入口，省下重复纠错的时间，同时获得渠道回报。" },
]

const TREND = {
  label: "洞察内容趋势",
  p1: "过去做推广要有渠道、有预算；现在一条真实的记录就可能被推到对的人面前。变化的是分发方式，不变的仍然是产品本身要好用 —— 工具不行，流量来了也留不住。",
  p2: "「打字练习」这件事天然适合被展示：从盯着中文想不出词，到能整句敲下来，这个过程有画面、有对比、也有说服力。你不需要出镜，只需分享自己真实的进步过程。",
  visual: {
    label: "为什么它适合被分享",
    line: "看得见的进度 · 可复制的练习方式",
    foot: "分享的是真实使用，而不是话术",
  },
}

const CHANNELS = [
  {
    badge: "动态展示 · 转化最猛",
    title: "抖音 / 快手 / 视频号 / 直播带练",
    body: "打字练习的过程本身就有画面：从看着中文想半天，到能整句连打下来。录一段屏幕，或者开一场连续打卡的直播，进度是看得见的。",
    tags: ["#沉浸式自律打卡", "#社恐学英语", "#中译英实操"],
  },
  {
    badge: "深度种草 · 长尾效应好",
    title: "小红书 / 公众号 / 朋友圈",
    body: "图文天然具备留存属性。整理你练过的地道表达、发一张正确率对比图，或写一篇自己怎么把英语「用出来」的心得。这类内容能持续被搜到。",
    tags: ["#英语逆袭日记", "#宝藏APP分享", "#雅思口语备考方案"],
  },
]

const SCENES = [
  {
    name: "备考分享",
    role: "留学 / 考研人群",
    body: "在备考群里同步自己的打卡进度，把练习记录当作陪伴式的内容来发，而不是广告。",
    scene: "打卡记录",
  },
  {
    name: "家长圈层",
    role: "亲子教育分享者",
    body: "给粉丝讲清楚「为什么是打字而不是背单词」，用自己的使用体验回答疑问。",
    scene: "使用心得",
  },
  {
    name: "教学场景",
    role: "独立讲师 / 教培从业者",
    body: "把产品作为学员的课后指定练习入口，让练习可追踪，省下反复纠正的精力。",
    scene: "课后布置",
  },
]

const PRODUCT = {
  intro: {
    title: "给别人推荐产品，也是在质押自己的信用",
    lead: "所以我们更愿意把产品能力说清楚，而不是把结论喊得很大声。以下是它真正在做的事：",
  },
  items: [
    { title: "逐词判分，错在哪当场可见", body: "每敲完一个词立刻判定，不必等整句提交；打错的词标红重敲，不会静默吞掉按键。" },
    { title: "以「能用出来」为目标", body: "看中文、敲英文，练的是实际输出能力。练完的词可查看释义、音标与词性，句子讲解按需唤出。" },
    {
      title: "课程按场景与难度分级",
      body: "覆盖生活日常、职场办公、旅行出行、校园学习等场景，按难度递进；非会员每天也能免费练 30 分钟，全站课程完整可用。",
    },
  ],
  closing: "这是一次你能够自己先验证的推荐 —— 自己练明白了，再决定要不要分享。",
}

const BRAND = {
  eyebrow: "BRAND",
  title: "为什么是「打字」这件事",
  p1: "看懂一个句子，和能自己写出这个句子，中间隔着一道很难跨过的坎。我们选择用「看中文、敲英文」这个最朴素的方式去补上它 —— 因为只有能写出来的表达，才算真的属于你。",
  p2: "这也是这套系统希望帮到每一位使用者的地方：不是把英语讲得多么玄妙，而是让你在需要开口、需要动笔的时候，手上有东西可用。",
}

const STEPS = [
  { n: "1", title: "获取专属身份", body: "在推广中心一键生成带结算标记的专属邀请链接、二维码或分享海报。" },
  { n: "2", title: "真实分享体验", body: "参考我们提供的基础素材，结合自己的真实学习感受分享出去 —— 不必发硬广。" },
  {
    n: "3",
    title: "佣金按成交结算",
    body: `好友通过你的链接注册并付费后，${ATTRIBUTION_LABEL}；佣金按实际成交金额计算，${COMMISSION_SETTLEMENT_LABEL}。${COMMISSION_SETTLEMENT_NOTE}。`,
  },
]

const BENEFITS = {
  study: {
    title: "全站学习权益，终身有效",
    body: "包含畅学版全部学习权益 —— 全部课程、跟读评分、AI 私教助手与句子讲解额度。一次买断，不再续费。",
  },
  commission: {
    title: `会员卡首单 ${SUBSCRIPTION_FIRST_RATE} · 续费 ${SUBSCRIPTION_RENEWAL_RATE} · 合伙人版 ${PARTNER_RATE}`,
    body: `${ATTRIBUTION_LABEL}；佣金按被推荐人的实际成交金额计算，${COMMISSION_SETTLEMENT_LABEL}。仅单级推广。`,
  },
  support: [
    { title: "推广中心说明", body: "后台入口、邀请链接与物料生成的常用功能说明。" },
    { title: "推广素材与规则", body: "可参考的产品介绍、分平台分享素材与合作规则。" },
    { title: "结算与提现说明", body: "佣金口径、当日结算与提现流程的基础说明。" },
    { title: "基础技术支持", body: "账号、链接、结算等基础问题提供必要的客服协助。" },
  ],
}

const RULES = [
  "仅单级推广，不存在多层级分销或团队计酬",
  "佣金按被推荐人的实际成交金额计算，退款或撤单会同步冲正",
  "佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务",
  "推广时须遵守各平台规则，不得使用夸大或承诺收益的表述",
]

const FAQ = [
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
    a: `推荐会员卡：首单 ${SUBSCRIPTION_FIRST_RATE}、续费 ${SUBSCRIPTION_RENEWAL_RATE}；推荐合伙人版：固定 ${PARTNER_RATE}。均依据被推荐人的实际成交金额，而不是发展人员的数量。仅单级推广：你推荐的朋友再推荐他人，你不从后者获得任何收益。佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务。`,
  },
  {
    q: "什么时候能提现？有门槛吗？",
    a: `${ATTRIBUTION_LABEL}。佣金${COMMISSION_SETTLEMENT_LABEL}，${COMMISSION_SETTLEMENT_NOTE}；累计达到 ${WITHDRAW_MIN} 后可申请提现，转账以微信确认到账为准。`,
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

const BOTTOM = {
  cta: "前往获取我的合伙人资格",
  note: "¥699 开通合伙人版，在分享真实学习体验的同时获得相应权益与合作支持。开通即视为已阅读并同意《合伙人推广合作协议》。",
  freeTitle: "不想付费开通？",
  freeLink: "申请免费获得推广权益",
  freeNote: "（人工审核，需要提交简单材料，不影响任何学习权益）",
}

const STATS = [
  { num: `${SUBSCRIPTION_FIRST_RATE}/${SUBSCRIPTION_RENEWAL_RATE}`, label: "会员卡首单 / 续费", foot: `合伙人版 ${PARTNER_RATE}` },
  { num: "长期", label: "邀请关系有效", foot: ATTRIBUTION_LABEL },
  { num: "当日", label: "结算入账", foot: COMMISSION_SETTLEMENT_NOTE },
  { num: PARTNER_PRICE, label: "一次买断", foot: `展示价 ${PARTNER_LIST_PRICE}` },
]

/* ── 共用小件 ─────────────────────────────────────────────────── */

function Eyebrow() {
  return <span className="ed-eyebrow">合伙人计划</span>
}

function Title() {
  return (
    <h1 className="ed-h1">
      成为<em>喵学未来</em>
      <br />
      合作伙伴
    </h1>
  )
}

function Lead() {
  return (
    <p className="ed-lead">
      合伙人版包含畅学版的全部学习权益，一次买断、终身有效。推广是附赠的能力，不是付费的前提 ——
      不想开通，也有一条免费申请的通道。
    </p>
  )
}

function Pills() {
  return (
    <div className="ed-pills">
      {HERO.pills.map((p) => (
        <span key={p}>{p}</span>
      ))}
    </div>
  )
}

function VisualMosaic({ tone = "indigo" }: { tone?: "indigo" | "coral" | "teal" }) {
  return (
    <div className={`pv-mosaic pv-mosaic--${tone}`} aria-label="喵学未来学习场景">
      <div className="pv-mosaic__main">
        <Image src="/mode-cards/cat-banner.png" alt="喵学未来学习场景" fill sizes="(max-width: 700px) 100vw, 58vw" className="pv-mosaic__image" />
        <b>把学习练习，变成看得见的进步</b>
      </div>
      <div className="pv-mosaic__side pv-mosaic__side--one">
        <Image src="/mode-cards/learning.jpg" alt="课程学习模式" fill sizes="180px" className="pv-mosaic__image" />
        <span>沉浸学习</span>
      </div>
      <div className="pv-mosaic__side pv-mosaic__side--two">
        <Image src="/mode-cards/puzzle.jpg" alt="互动练习模式" fill sizes="180px" className="pv-mosaic__image" />
        <span>互动练习</span>
      </div>
      <i className="pv-mosaic__burst">REAL<br />LEARNING</i>
    </div>
  )
}

function Section({
  num,
  title,
  sub,
  children,
  className = "",
}: {
  num: string
  title: string
  sub?: string
  children?: React.ReactNode
  className?: string
}) {
  return (
    <section className={`ed-sec ${className}`.trim()}>
      <header className="ed-sec-head">
        <span className="ed-num">{num}</span>
        <h2 className="ed-h2">{title}</h2>
        {sub ? <p className="ed-sub">{sub}</p> : null}
      </header>
      {children}
    </section>
  )
}

function QuoteCard({ compact = false }: { compact?: boolean }) {
  return (
    <aside className={`pc-quote${compact ? " pc-quote--compact" : ""}`}>
      <span className="ed-eyebrow">{QUOTE.name}</span>
      <p className="ed-price">
        <i>¥</i>
        <b>{QUOTE.price}</b>
        <em>{QUOTE.suffix}</em>
      </p>
      <p className="ed-note">{QUOTE.standard}</p>
      <button type="button" className="ed-btn ed-btn--accent ed-btn--wide">
        {QUOTE.cta}
      </button>
      <ul className="ed-list pc-quote-list">
        <li>
          <i aria-hidden="true">✓</i>
          <span>{BENEFITS.study.title}</span>
        </li>
        <li>
          <i aria-hidden="true">✓</i>
          <span>具备推广资格与合作支持</span>
        </li>
      </ul>
    </aside>
  )
}

function Why() {
  return (
    <div className="pc-why">
      {WHY.map((w) => (
        <article key={w.title}>
          <b>{w.title}</b>
          <p>{w.body}</p>
        </article>
      ))}
    </div>
  )
}

function Who() {
  return (
    <div className="pc-who">
      {WHO.map((w, i) => (
        <article key={w.title}>
          <span className="ed-num">{String(i + 1).padStart(2, "0")}</span>
          <b>{w.title}</b>
          <p>{w.body}</p>
        </article>
      ))}
    </div>
  )
}

function Trend() {
  return (
    <div className="pc-trend">
      <div>
        <p>{TREND.p1}</p>
        <p>{TREND.p2}</p>
      </div>
      <aside className="pc-trend-visual">
        <span className="ed-num">{TREND.visual.label}</span>
        <b>{TREND.visual.line}</b>
        <em>{TREND.visual.foot}</em>
      </aside>
    </div>
  )
}

function Channels() {
  return (
    <div className="pc-channels">
      {CHANNELS.map((c) => (
        <article key={c.title}>
          <span className="ed-tagline ed-tagline--mute">{c.badge}</span>
          <b>{c.title}</b>
          <p>{c.body}</p>
          <div className="pc-tags">
            {c.tags.map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
        </article>
      ))}
    </div>
  )
}

function Scenes() {
  return (
    <div className="pc-scenes">
      {SCENES.map((s) => (
        <article key={s.name}>
          <b>{s.name}</b>
          <span className="pc-role">{s.role}</span>
          <p>{s.body}</p>
          <span className="pc-scene-tag">分享形式 · {s.scene}</span>
        </article>
      ))}
    </div>
  )
}

function Product() {
  return (
    <div className="pc-product">
      <div className="pc-product-intro">
        <b>{PRODUCT.intro.title}</b>
        <p>{PRODUCT.intro.lead}</p>
      </div>
      <ol className="pc-product-list">
        {PRODUCT.items.map((it, i) => (
          <li key={it.title}>
            <span className="ed-num">{String(i + 1).padStart(2, "0")}</span>
            <div>
              <b>{it.title}</b>
              <p>{it.body}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="ed-quote">{PRODUCT.closing}</p>
    </div>
  )
}

function Brand() {
  return (
    <div className="pc-brand">
      <span className="ed-eyebrow">{BRAND.eyebrow}</span>
      <b>{BRAND.title}</b>
      <p>{BRAND.p1}</p>
      <p>{BRAND.p2}</p>
    </div>
  )
}

function Steps() {
  return (
    <ol className="pc-steps">
      {STEPS.map((s) => (
        <li key={s.n}>
          <span className="pc-step-n">{s.n}</span>
          <b>{s.title}</b>
          <p>{s.body}</p>
        </li>
      ))}
    </ol>
  )
}

function Benefits() {
  return (
    <div className="pc-benefits">
      <div className="pc-benefit-main">
        <b>{BENEFITS.study.title}</b>
        <p>{BENEFITS.study.body}</p>
        <b className="pc-benefit-commission">{BENEFITS.commission.title}</b>
        <p>{BENEFITS.commission.body}</p>
      </div>
      <ul className="ed-list pc-benefit-support">
        {BENEFITS.support.map((s) => (
          <li key={s.title}>
            <i aria-hidden="true">·</i>
            <span>
              <b>{s.title}</b> —— {s.body}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Rules() {
  return (
    <ol className="pc-rules">
      {RULES.map((r, i) => (
        <li key={r}>
          <span className="ed-num">{String(i + 1).padStart(2, "0")}</span>
          {r}
        </li>
      ))}
    </ol>
  )
}

function Faq() {
  return (
    <div className="pc-faq">
      {FAQ.map((f) => (
        <article key={f.q}>
          <b>{f.q}</b>
          <p>{f.a}</p>
        </article>
      ))}
    </div>
  )
}

function BottomCta() {
  return (
    <div className="pc-bottom">
      <div className="pc-bottom-main">
        <b>{BOTTOM.cta}</b>
        <p>{BOTTOM.note}</p>
        <button type="button" className="ed-btn ed-btn--accent">
          {BOTTOM.cta}
        </button>
      </div>
      <div className="pc-bottom-free">
        <b>{BOTTOM.freeTitle}</b>
        <a href="#free-apply">{BOTTOM.freeLink}</a>
        <span>{BOTTOM.freeNote}</span>
      </div>
    </div>
  )
}

/* ── P1 · 长信（单栏 760） ────────────────────────────────────── */

export function P1() {
  return (
    <div className="ed p1">
      <div className="ed-inner">
        <header className="p1-hero">
          <Eyebrow />
          <Title />
          <Lead />
          <Pills />
        </header>

        {/* 通栏图片带：长信版也要有一张「真实站内截图」撑住首屏，
            否则整页只有文字，和其余版本放在一起会显得没做视觉。 */}
        <figure className="pv-band-img">
          <Image src="/mode-cards/cat-banner.png" alt="喵学未来练习界面" fill sizes="(max-width: 900px) 100vw, 760px" className="pv-band-img__image" priority />
          <figcaption>真实练习界面 · 逐词判分 · 错词当场重敲</figcaption>
        </figure>

        <Section num="01" title="为什么值得分享">
          <Why />
        </Section>

        <Section num="02" title="谁适合参与">
          <Who />
        </Section>

        <Section num="03" title={TREND.label}>
          <Trend />
        </Section>

        <Section num="04" title="不同平台，不同的分享方式">
          <Channels />
        </Section>

        <Section num="05" title="通常出现在这些场景">
          <Scenes />
        </Section>

        <Section num="06" title={PRODUCT.intro.title}>
          <Product />
        </Section>

        <Section num="07" title={BRAND.title}>
          <Brand />
        </Section>

        <Section num="08" title="三步开通">
          <Steps />
        </Section>

        <Section num="09" title="开通后得到什么">
          <Benefits />
          <QuoteCard />
        </Section>

        <Section num="10" title="推广规则">
          <Rules />
        </Section>

        <Section num="11" title="你可能关心的问题">
          <Faq />
        </Section>

        <BottomCta />
      </div>
    </div>
  )
}

/* ── P2 · 双栏（左常驻） ─────────────────────────────────────── */

export function P2() {
  return (
    <div className="ed p2">
      <div className="ed-inner">
        <div className="p2-grid">
          <aside className="p2-aside">
            <span className="pv-aside-img">
              <Image src="/mode-cards/learning.jpg" alt="喵学未来课程学习界面" fill sizes="(max-width: 1024px) 100vw, 360px" className="pv-band-img__image" priority />
              <b>真实练习界面</b>
            </span>
            <Eyebrow />
            <Title />
            <Lead />
            <QuoteCard compact />
            <Pills />
          </aside>

          <main className="p2-main">
            <Section num="01" title="为什么值得分享">
              <Why />
            </Section>
            <Section num="02" title="谁适合参与">
              <Who />
            </Section>
            <Section num="03" title={TREND.label}>
              <Trend />
            </Section>
            <Section num="04" title="不同平台，不同的分享方式">
              <Channels />
            </Section>
            <Section num="05" title="通常出现在这些场景">
              <Scenes />
            </Section>
            <Section num="06" title={PRODUCT.intro.title}>
              <Product />
            </Section>
            <Section num="07" title={BRAND.title}>
              <Brand />
            </Section>
            <Section num="08" title="三步开通">
              <Steps />
            </Section>
            <Section num="09" title="开通后得到什么">
              <Benefits />
            </Section>
            <Section num="10" title="推广规则">
              <Rules />
            </Section>
            <Section num="11" title="你可能关心的问题">
              <Faq />
            </Section>
            <BottomCta />
          </main>
        </div>
      </div>
    </div>
  )
}

/* ── P3 · 数据册（顶部事实栏 + 两列） ────────────────────────── */

export function P3() {
  return (
    <div className="ed p3">
      <div className="ed-inner">
        <header className="p3-hero">
          <Eyebrow />
          <Title />
          <Lead />
          <Pills />
        </header>

        <div className="p3-stats">
          {STATS.map((s) => (
            <div key={s.label}>
              <b>{s.num}</b>
              <span>{s.label}</span>
              <em>{s.foot}</em>
            </div>
          ))}
        </div>

        <div className="p3-cols">
          <Section num="01" title="为什么值得分享">
            <Why />
          </Section>
          <Section num="02" title="谁适合参与">
            <Who />
          </Section>
          <Section num="03" title={TREND.label}>
            <Trend />
          </Section>
          <Section num="04" title="不同平台，不同的分享方式">
            <Channels />
          </Section>
          <Section num="05" title="通常出现在这些场景">
            <Scenes />
          </Section>
          <Section num="06" title={PRODUCT.intro.title}>
            <Product />
          </Section>
          <Section num="07" title={BRAND.title}>
            <Brand />
          </Section>
          <Section num="08" title="三步开通">
            <Steps />
          </Section>
        </div>

        <Section num="09" title="开通后得到什么">
          <Benefits />
          <QuoteCard />
        </Section>

        <Section num="10" title="推广规则">
          <Rules />
        </Section>

        <Section num="11" title="你可能关心的问题">
          <Faq />
        </Section>

        <BottomCta />
      </div>
    </div>
  )
}

/* ── P5–P10：六种补充布局，共用同一套事实与文案 ─────────────── */
function CompactHero({ title }: { title: string }) {
  return (
    <header className="pv-hero">
      <div className="pv-hero-art">
        <Image src="/mode-cards/cat-banner.png" alt="喵学未来学习场景" width={720} height={260} priority className="pv-hero-image" />
        <span className="pv-sticker pv-sticker--yellow">真实学习 · 自然分享</span>
        <span className="pv-sticker pv-sticker--pink">¥699 终身</span>
      </div>
      <div className="pv-hero-copy"><Eyebrow /><h1 className="ed-h1">{title}</h1><Lead /><Pills /></div>
    </header>
  )
}
function CoreSections({ start = 1 }: { start?: number }) {
  return <><Section num={String(start).padStart(2, "0")} title="为什么值得分享"><Why /></Section><Section num={String(start + 1).padStart(2, "0")} title="产品本身站得住"><Product /></Section><Section num={String(start + 2).padStart(2, "0")} title="推广规则"><Rules /></Section><Section num={String(start + 3).padStart(2, "0")} title="加入前你可能关心的问题"><Faq /></Section><BottomCta /></>
}
/* P5 · 价格先行（橙）：左边拼贴图，右边直接给价格与两条 CTA */
export function P5() {
  return (
    <div className="ed pv pv5">
      <div className="ed-inner">
        <header className="pv-hero">
          <VisualMosaic tone="coral" />
          <div className="pv-hero-copy">
            <span className="pv-tape">一次买断 · 终身有效</span>
            <Eyebrow />
            <h1 className="ed-h1">先把权益看明白，再决定是否加入</h1>
            <Lead />
            <Pills />
            <QuoteCard compact />
          </div>
        </header>

        <div className="pv-facts">
          <span><b>{PARTNER_PRICE}</b>一次买断</span>
          <span><b>{PARTNER_RATE}</b>合伙人版分佣</span>
          <span><b>长期</b>邀请关系</span>
          <span><b>{WITHDRAW_MIN}</b>起可提现</span>
        </div>

        <Section num="01" title="你会得到什么" className="pv-tint"><Benefits /></Section>
        <Section num="02" title="为什么值得分享" className="pv-solid"><Why /></Section>
        <Section num="03" title="谁适合参与" className="pv-tint"><Who /></Section>
        <Section num="04" title="三步开始，一条关系长期有效">
          <span className="pv-note">注册即绑定，不设有效期</span>
          <Steps />
        </Section>
        <Section num="05" title="产品本身站得住" className="pv-solid"><Product /></Section>
        <Section num="06" title="推广规则"><Rules /></Section>
        <Section num="07" title="加入前你可能关心的问题"><Faq /></Section>
        <BottomCta />
      </div>
    </div>
  )
}

/* P6 · 步骤时间线（绿）：整页像一张流程图，绿色实心块切分节奏 */
export function P6() {
  return (
    <div className="ed pv pv6">
      <div className="ed-inner">
        <header className="pv-hero">
          <div className="pv-hero-copy">
            <span className="pv-tape">STEP BY STEP</span>
            <Eyebrow />
            <h1 className="ed-h1">三步开始，一条关系长期有效</h1>
            <Lead />
            <Pills />
          </div>
          <VisualMosaic tone="teal" />
        </header>

        <Section num="01" title="从注册到结算" className="pv-tint"><Steps /></Section>
        <Section num="02" title="不同平台，不同的分享方式" className="pv-solid"><Channels /></Section>
        <Section num="03" title="谁适合参与"><Who /></Section>
        <Section num="04" title="为什么值得分享" className="pv-tint"><Why /></Section>
        <Section num="05" title="产品能力"><Product /></Section>
        <Section num="06" title="权益与价格" className="pv-tint"><Benefits /><QuoteCard /></Section>
        <Section num="07" title="规则与问题"><Rules /><Faq /></Section>
        <BottomCta />
      </div>
    </div>
  )
}

/* P7 · 权益对比（紫 + 金）：两栏对照表是首屏主角 */
export function P7() {
  return (
    <div className="ed pv pv7">
      <div className="ed-inner">
        <header className="pv-hero">
          <div className="pv-hero-copy">
            <span className="pv-tape">会员卡 vs 合伙人版</span>
            <Eyebrow />
            <h1 className="ed-h1">终身学习权益，附赠真实分享能力</h1>
            <Lead />
            <Pills />
          </div>
          <div className="pv-facts pv-facts--stack">
            <span><b>{PARTNER_PRICE}</b>合伙人版 · 终身</span>
            <span><b>{SUBSCRIPTION_FIRST_RATE}</b>会员卡首单分佣</span>
            <span><b>{SUBSCRIPTION_RENEWAL_RATE}</b>会员卡续费分佣</span>
            <span><b>{PARTNER_RATE}</b>合伙人版分佣</span>
          </div>
        </header>

        <section className="pv-compare">
          <div>
            <span className="ed-eyebrow">会员卡</span>
            <h2>按月 / 季 / 年订阅</h2>
            <p>会员卡首单 {SUBSCRIPTION_FIRST_RATE}，续费 {SUBSCRIPTION_RENEWAL_RATE}，适合先体验学习。</p>
          </div>
          <div className="pv-compare--accent">
            <span className="ed-eyebrow">合伙人版</span>
            <h2>{PARTNER_PRICE} · 终身</h2>
            <p>包含畅学版全部学习权益，并获得合伙人推广资格与合作支持。</p>
            <button type="button" className="ed-btn ed-btn--accent">{HERO.cta}</button>
          </div>
        </section>

        <Section num="01" title="学习权益与推广权益" className="pv-tint"><Benefits /></Section>
        <Section num="02" title="谁适合参与" className="pv-solid"><Who /></Section>
        <Section num="03" title="为什么值得分享"><Why /></Section>
        <Section num="04" title="分享方式" className="pv-tint"><Channels /></Section>
        <Section num="05" title="产品本身站得住"><Product /></Section>
        <Section num="06" title="推广规则"><Rules /></Section>
        <Section num="07" title="加入前你可能关心的问题"><Faq /></Section>
        <BottomCta />
      </div>
    </div>
  )
}

/* P8 · 疑虑优先（粉）：首屏就把结论摊开，FAQ 卡是主角 */
export function P8() {
  return (
    <div className="ed pv pv8">
      <div className="ed-inner">
        <header className="pv-hero">
          <div className="pv-hero-copy">
            <span className="pv-tape">先把疑问解决掉</span>
            <Eyebrow />
            <h1 className="ed-h1">你可能先想问这些问题</h1>
            <Lead />
            <Pills />
          </div>
          <div className="pv-hero-aside">
            <QuoteCard compact />
            <span className="pv-note">{WITHDRAW_MIN} 起可申请提现</span>
          </div>
        </header>

        <div className="pv-facts">
          <span><b>长期</b>邀请关系</span>
          <span><b>{COMMISSION_SETTLEMENT_LABEL}</b>结算方式</span>
          <span><b>{WITHDRAW_MIN}</b>起可申请提现</span>
          <span><b>{PARTNER_RATE}</b>合伙人版分佣</span>
        </div>

        <Section num="01" title="常见问题" className="pv-tint"><Faq /></Section>
        <Section num="02" title="产品和分享方式" className="pv-solid"><Product /><Channels /></Section>
        <Section num="03" title="谁适合参与"><Who /></Section>
        <Section num="04" title="推广规则" className="pv-tint"><Rules /></Section>
        <Section num="05" title="权益与价格"><Benefits /></Section>
        <BottomCta />
      </div>
    </div>
  )
}

/* P9 · 场景故事（蓝 + 粉）：图片卡 + 场景叙述 */
export function P9() {
  return (
    <div className="ed pv pv9">
      <div className="ed-inner">
        <header className="pv-hero">
          <VisualMosaic tone="indigo" />
          <div className="pv-hero-copy">
            <span className="pv-tape">真实场景 · 顺手分享</span>
            <Eyebrow />
            <h1 className="ed-h1">在真实场景里，顺手分享你的进步</h1>
            <Lead />
            <Pills />
          </div>
        </header>

        <Section num="01" title="四类使用者" className="pv-tint"><Who /></Section>
        <Section num="02" title="三种分享场景" className="pv-solid"><Scenes /></Section>
        <Section num="03" title="为什么值得分享"><Why /></Section>
        <Section num="04" title="产品能力与权益" className="pv-tint"><Product /><Benefits /></Section>
        <Section num="05" title="规则与 FAQ"><Rules /><Faq /></Section>
        <BottomCta />
      </div>
    </div>
  )
}

/* P10 · 移动优先短落地（蓝）：一屏一个事实，报价居中 */
export function P10() {
  return (
    <div className="ed pv pv10">
      <div className="ed-inner">
        <header className="pv-hero pv-hero--center">
          <div className="pv-hero-copy">
            <span className="pv-tape">10 秒看懂</span>
            <Eyebrow />
            <h1 className="ed-h1">自己先练明白，再决定要不要分享</h1>
            <Lead />
            <Pills />
          </div>
        </header>

        <div className="pv10-price"><QuoteCard /></div>
        <div className="pv10-facts">
          <span><b>{PARTNER_PRICE}</b>终身权益</span>
          <span><b>{PARTNER_RATE}</b>合伙人版分佣</span>
          <span><b>长期</b>邀请关系</span>
          <span><b>{WITHDRAW_MIN}</b>起提现</span>
        </div>

        <Section num="01" title="你会得到什么" className="pv-tint"><Benefits /></Section>
        <Section num="02" title="只需三步" className="pv-solid"><Steps /></Section>
        <Section num="03" title="规则与问题"><Rules /><Faq /></Section>
        <BottomCta />
      </div>
    </div>
  )
}

/* ── P4 大刊版：大色块 + 超大标题 ─────────────────────────────── */

function P4Section({
  num,
  title,
  sub,
  tone = "paper",
  children,
}: {
  num: string
  title: string
  sub?: string
  tone?: "paper" | "ink" | "accent"
  children?: React.ReactNode
}) {
  return (
    <section className={`p4-band p4-band--${tone}`}>
      <div className="p4-inner">
        <header className="p4-sec-head">
          <span className="p4-ghost">{num}</span>
          <div className="p4-sec-titles">
            <h2 className="p4-h2">{title}</h2>
            {sub ? <p className="p4-sub">{sub}</p> : null}
          </div>
        </header>
        {children}
      </div>
    </section>
  )
}

export function P4() {
  return (
    <div className="p4">
      {/* 封面 */}
      <section className="p4-cover">
        <div className="p4-inner p4-cover-inner">
          <div className="p4-cover-main">
            <span className="p4-kicker">合伙人计划 · 一次买断</span>
            <h1 className="p4-title">
              成为<em>喵学未来</em>
              <br />
              合作伙伴
            </h1>
            <p className="p4-lead">
              合伙人版包含畅学版的全部学习权益，一次买断、终身有效。推广是附赠的能力，不是付费的前提 ——
              不想开通，也有一条免费申请的通道。
            </p>
            <div className="p4-cover-cta">
              <a className="p4-btn p4-btn--paper">{HERO.cta}</a>
              <span className="p4-cover-note">¥699 · 终身权益 + 推广资格 · 标准价 ¥999</span>
            </div>
          </div>
          <aside className="p4-cover-aside">
            <p className="p4-block-quote">
              推广是附赠的能力，
              <br />
              不是付费的前提。
            </p>
            <ul className="p4-pill-list">
              {HERO.pills.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </aside>
        </div>
        <div className="p4-stats">
          {STATS.map((s) => (
            <div className="p4-stat" key={s.num}>
              <b>{s.num}</b>
              <span>{s.label}</span>
              <em>{s.foot}</em>
            </div>
          ))}
        </div>
      </section>

      {/* 01 为什么 */}
      <P4Section num="01" title="为什么值得分享" sub="分享是一件顺手的事，不是一项任务。">
        <div className="p4-two">
          {WHY.map((w, i) => (
            <article className="p4-why" key={w.title}>
              <span className="p4-why-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{w.title}</h3>
              <p>{w.body}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 02 谁适合 · 墨黑 */}
      <P4Section num="02" title="谁适合参与" tone="ink">
        <div className="p4-grid4">
          {WHO.map((w, i) => (
            <article className="p4-who" key={w.title}>
              <span className="p4-who-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{w.title}</h3>
              <p>{w.body}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 03 趋势 · 大引文 */}
      <P4Section num="03" title="洞察内容趋势">
        <blockquote className="p4-pull">内容平台让分享与被看见的门槛前所未有地低</blockquote>
        <div className="p4-two p4-two--top">
          <p className="p4-body">{TREND.p1}</p>
          <p className="p4-body">{TREND.p2}</p>
        </div>
        <aside className="p4-aside-note">
          <span>{TREND.visual.label}</span>
          <b>{TREND.visual.line}</b>
          <em>{TREND.visual.foot}</em>
        </aside>
      </P4Section>

      {/* 04 渠道 · 朱红大色块 */}
      <P4Section num="04" title="不同平台，不同的分享方式" tone="accent">
        <div className="p4-two">
          {CHANNELS.map((c) => (
            <article className="p4-channel" key={c.title}>
              <span className="p4-channel-badge">{c.badge}</span>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
              <ul className="p4-tags">
                {c.tags.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 05 场景 */}
      <P4Section num="05" title="大家通常在什么场景下分享">
        <div className="p4-grid3">
          {SCENES.map((s) => (
            <article className="p4-scene" key={s.name}>
              <h3>{s.name}</h3>
              <span className="p4-scene-role">{s.role}</span>
              <p>{s.body}</p>
              <span className="p4-scene-tag">分享形式 · {s.scene}</span>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 06 产品 · 墨黑 */}
      <P4Section num="06" title="产品本身站得住，推荐才有底气" tone="ink" sub={PRODUCT.intro.lead}>
        <div className="p4-rows">
          {PRODUCT.items.map((it, i) => (
            <article className="p4-row" key={it.title}>
              <span className="p4-row-num">{String(i + 1).padStart(2, "0")}</span>
              <h3>{it.title}</h3>
              <p>{it.body}</p>
            </article>
          ))}
        </div>
        <p className="p4-closing">{PRODUCT.closing}</p>
      </P4Section>

      {/* 07 品牌 */}
      <P4Section num="07" title={BRAND.title}>
        <p className="p4-body p4-body--wide">{BRAND.p1}</p>
        <p className="p4-body p4-body--wide p4-body--muted">{BRAND.p2}</p>
      </P4Section>

      {/* 08 三步 */}
      <P4Section num="08" title="只需 3 步，开启推广之旅">
        <div className="p4-grid3 p4-steps">
          {STEPS.map((s) => (
            <article className="p4-step" key={s.n}>
              <b className="p4-step-num">{s.n}</b>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 09 权益 + 报价 */}
      <P4Section num="09" title="开通合伙人版，你会得到什么">
        <div className="p4-benefits">
          <div className="p4-benefits-main">
            <article className="p4-benefit">
              <h3>{BENEFITS.study.title}</h3>
              <p>{BENEFITS.study.body}</p>
            </article>
            <article className="p4-benefit">
              <h3>{BENEFITS.commission.title}</h3>
              <p>{BENEFITS.commission.body}</p>
            </article>
            <div className="p4-support">
              {BENEFITS.support.map((s) => (
                <div className="p4-support-item" key={s.title}>
                  <h4>{s.title}</h4>
                  <p>{s.body}</p>
                </div>
              ))}
            </div>
          </div>
          <aside className="p4-quote">
            <span className="p4-quote-name">{QUOTE.name}</span>
            <p className="p4-quote-price">
              ¥<b>{QUOTE.price}</b>
              <em>{QUOTE.suffix}</em>
            </p>
            <span className="p4-quote-note">{QUOTE.standard}</span>
            <a className="p4-btn">{QUOTE.cta}</a>
          </aside>
        </div>
      </P4Section>

      {/* 10 规则 */}
      <P4Section num="10" title="推广规则">
        <ol className="p4-rules">
          {RULES.map((r, i) => (
            <li key={r}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <p>{r}</p>
            </li>
          ))}
        </ol>
      </P4Section>

      {/* 11 FAQ */}
      <P4Section num="11" title="加入前你可能关心的问题">
        <div className="p4-faq">
          {FAQ.map((f) => (
            <article className="p4-faq-item" key={f.q}>
              <h3>{f.q}</h3>
              <p>{f.a}</p>
            </article>
          ))}
        </div>
      </P4Section>

      {/* 底部 */}
      <section className="p4-band p4-band--accent p4-end">
        <div className="p4-inner">
          <h2 className="p4-end-title">自己先用明白，再决定要不要分享</h2>
          <a className="p4-btn p4-btn--paper p4-btn--lg">{BOTTOM.cta}</a>
          <p className="p4-end-note">{BOTTOM.note}</p>
          <p className="p4-end-free">
            {BOTTOM.freeTitle}
            <a> {BOTTOM.freeLink}</a>
            {BOTTOM.freeNote}
          </p>
        </div>
      </section>
    </div>
  )
}

/* ── P11 · 工作台叙事 ─────────────────────────────────────────────
 * 参考 Accio Work 那版落地页的版式语言与交互：薄荷渐变首屏 + 右侧产品窗口、
 * 胶囊按钮、人物分栏卡（选中态填色）+ 折叠明细 + 截图叠层、带圆点的横滑卡片。
 * 内容全部换成本站真实口径：¥699 一次买断、单级推广、当日结算、免费申请通道。
 * 不出现任何收益承诺、用户数量或虚构评价。
 */

/* ── P11 · 工作台叙事 ─────────────────────────────────────────────
 * 版式参考 Accio Work 落地页；文案结构参考 typlingo 的 partner-recruit
 * （痛点三段 → 人群 → 洞察 → 三步 → 规则 → 问答），但每条事实都换成本站口径。
 * ⚠️ 合规红线：仅单级推广、佣金按实际成交计算、不承诺收益、不写收入示例；
 * 免费申请通道必须始终可见可点。金额与比例沿用 lib/partner-rules。
 */

const P11_TABS = [
  {
    label: "学习权益",
    lead: "合伙人版首先是一个「能一直用下去」的学习账号。",
    rows: [
      { title: "全站课程终身解锁", body: "包含畅学版全部学习权益：全部课程、跟读评分、AI 私教助手与句子讲解额度。" },
      { title: "一次买断，不再续费", body: `实收 ${PARTNER_PRICE}，展示价 ${PARTNER_LIST_PRICE}；支付后按年续费这件事与你无关。` },
      { title: "先自己练明白", body: "推荐的前提是「我自己在用」。账号先归你，判断值不值得推荐也归你。" },
    ],
  },
  {
    label: "推广能力",
    lead: "链接、二维码、素材都由后台生成，你不用自建任何系统。",
    rows: [
      { title: "专属邀请链接与二维码", body: "一键生成带结算标记的链接、二维码或分享海报，好友下单自动归因。" },
      { title: "现成素材，可自行改写", body: "产品介绍与分平台分享建议由官方提供，鼓励结合自己的真实体验表达。" },
      { title: "仅单级推广", body: "你推荐的人再推荐他人，你不从后者获得任何收益，也不存在团队计酬。" },
    ],
  },
  {
    label: "结算规则",
    lead: "佣金口径写在协议里，不是口头承诺。",
    rows: [
      { title: `会员卡首单 ${SUBSCRIPTION_FIRST_RATE} · 续费 ${SUBSCRIPTION_RENEWAL_RATE}`, body: "按被推荐人的实际成交金额计算；退款或撤单会同步冲正。" },
      { title: `合伙人版 ${PARTNER_RATE}`, body: "同样按实际成交金额计算，不按发展人数计算。" },
      { title: `当日结算，满 ${WITHDRAW_MIN} 可申请提现`, body: `${COMMISSION_SETTLEMENT_NOTE}；转账以微信确认到账为准。` },
    ],
  },
]

const P11_PAINS = [
  {
    n: "01",
    title: "英语一直在学，钱一直在付",
    body: "课买了一茬又一茬，资料囤到看不完，进步有一点，但心里始终没底 —— 缺的不是决心，是一个每天都能给出反馈的练习环境。",
  },
  {
    n: "02",
    title: "想分享，又不想变成销售",
    body: "硬广、群发、背话术，做两天就累。真正让人愿意点开的，从来不是活动文案，而是「我自己在用，而且用出了变化」。",
  },
  {
    n: "03",
    title: "分享了，也没有下文",
    body: "打卡发出去只有几个赞，没人知道下一步该点哪里。缺的不是流量，是一条「看完就能开始练」的路径。",
  },
]

const P11_INSIGHT = [
  {
    title: "需求是真的，不用制造",
    body: "「开不了口」是职场人与学生共有的困扰：职场人卡在会议和邮件，学生卡在升学和考级。他们缺的从来不是决心，而是一个随时能给反馈的环境 —— 你只需要把好用的工具带到他们面前。",
  },
  {
    title: "真实记录，就是最好的素材",
    body: "不需要出镜喊麦，也不用背话术。把每天的打卡、错词和正确率变化发出去；当有人主动问「你最近在用什么」，分享就自然变成了对话。",
  },
]

const P11_STEPS = [
  { n: "1", title: "加入并开通", body: `拿到合伙人版：全站终身学习权益 + 推广资格，一次买断 ${PARTNER_PRICE}，不再续费。` },
  { n: "2", title: "先练出真实内容", body: "打卡记录、错词本、正确率变化都是现成素材 —— 先自己用出体感，再开口推荐。" },
  {
    n: "3",
    title: "分享链接，按成交结算",
    body: `好友通过你的链接注册并付费后，会员卡首单 ${SUBSCRIPTION_FIRST_RATE}、续费 ${SUBSCRIPTION_RENEWAL_RATE}、合伙人版 ${PARTNER_RATE}，均按实际成交金额计算，${COMMISSION_SETTLEMENT_LABEL}。`,
  },
]

const P11_PEOPLE = [
  {
    key: "student",
    label: "学生 / 备考党",
    mono: "学",
    accent: "linear-gradient(150deg, #0f766e, #14b8a6)",
    tags: ["#打卡日常", "#自习室", "#同伴督促"],
    headline: "每天本来就要练词刷题，把打卡发出来就是内容",
    rows: [
      { title: "分享你今天练了什么", body: "一张正确率对比、一段连续打卡，进度本身就说明问题，不必出镜讲解。" },
      { title: "在备考群里同步进度", body: "把练习记录当成陪伴式内容，而不是广告；有人主动问起再给出链接。" },
      { title: "让工具先成为习惯", body: "自己每天练十分钟，比一次性发十条推广内容更能留住人。" },
    ],
    shots: ["/partner/study-laptop.jpg", "/partner/typing-hands.jpg"],
  },
  {
    key: "parent",
    label: "家长 / 知识分享者",
    mono: "家",
    accent: "linear-gradient(150deg, #b45309, #f59e0b)",
    tags: ["#亲子共学", "#碎片时间", "#真实使用"],
    headline: "碎片时间也能练，把真实节奏做成轻内容",
    rows: [
      { title: "用体验回答疑问", body: "家长最常问的是「光背单词不够吗」，用自己的使用感受回答，比参数更有说服力。" },
      { title: "孩子练完能自己看见", body: "逐词判分当场反馈，家长不必盯着，也知道卡在哪几个词上。" },
      { title: "不承诺效果", body: "只描述产品在做什么，不承诺提分或速成 —— 这也是协议里的硬要求。" },
    ],
    shots: ["/partner/tutor-boy.jpg", "/partner/girl-laptop.jpg"],
  },
  {
    key: "worker",
    label: "职场人",
    mono: "职",
    accent: "linear-gradient(150deg, #1d4ed8, #0ea5e9)",
    tags: ["#会议与邮件", "#出海业务", "#同事推荐"],
    headline: "保持语感本来就要练，顺手推荐给同事就像递张工具卡",
    rows: [
      { title: "最低成本的保持方式", body: "每天十分钟，看中文敲英文，练的是「要用的时候拿得出来」。" },
      { title: "职场场景课直接用", body: "邮件、会议、汇报等场景课程按难度递进，练完第二天就能用上。" },
      { title: "推荐给同组同事", body: "团队一起练、进度可对比，比自己一个人硬撑更容易坚持。" },
    ],
    shots: ["/partner/office-man.jpg", "/partner/typing-hands.jpg"],
  },
  {
    key: "teacher",
    label: "独立教师 / 教培",
    mono: "师",
    accent: "linear-gradient(150deg, #6d28d9, #a855f7)",
    tags: ["#课后布置", "#进度可追踪", "#省下纠错"],
    headline: "把产品布置成课后练习入口，省下反复纠错的精力",
    rows: [
      { title: "课后练习有据可查", body: "学员练了多少、错在哪些词，都能看到，省下大量重复纠错的时间。" },
      { title: "按学员水平指定起点", body: "课程按场景与难度分级，从入门到职场进阶，都能对得上进度。" },
      { title: "渠道回报按成交计算", body: "学员通过你的链接付费后按比例结算，不按人头、不按层级。" },
    ],
    shots: ["/partner/classroom-teacher.jpg", "/partner/tutor-boy.jpg"],
  },
]

const P11_FAQ = [
  {
    q: "没时间做直播，也能开始吗？",
    a: "能。合伙人不是主播岗。一条打卡、一张练习截图、一次私聊推荐，都算开始 —— 按自己的节奏来就好。",
  },
  {
    q: "几乎没有粉丝，怎么办？",
    a: "内容先说话。公开分享自己的练习过程就够起步，别人因为内容产生兴趣再来了解，比堆粉丝数字更靠谱。",
  },
  {
    q: "佣金怎么算，会不会有隐藏门槛？",
    a: `会员卡首单 ${SUBSCRIPTION_FIRST_RATE}、续费 ${SUBSCRIPTION_RENEWAL_RATE}、合伙人版 ${PARTNER_RATE}，全部按被推荐人的实际成交金额计算；退款或撤单会同步冲正。累计满 ${WITHDRAW_MIN} 可申请提现，${COMMISSION_SETTLEMENT_LABEL}。`,
  },
  {
    q: "客户以后续费，还算我的吗？",
    a: `算。${ATTRIBUTION_LABEL}，被推荐人后续续费仍按 ${SUBSCRIPTION_RENEWAL_RATE} 计算。`,
  },
  {
    q: "一定要先付费吗？",
    a: `开通合伙人版需要 ${PARTNER_PRICE}，一次买断、终身有效。暂时不想付费也可以走免费申请通道，人工审核，不影响任何学习权益。`,
  },
  {
    q: "会不会变成拉人头、多层级？",
    a: "不会。仅单级推广：你推荐的人再推荐他人，你不从后者获得任何收益，也不存在团队计酬。",
  },
  {
    q: "推广时有什么不能说的？",
    a: "不能承诺收益、不能夸大效果、不能把佣金描述成保底收入。佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务。",
  },
]

const P11_SLIDE_IMGS = [
  "/partner/study-laptop.jpg",
  "/partner/girl-laptop.jpg",
  "/partner/classroom-teacher.jpg",
]

export function P11() {
  const [tab, setTab] = useState(0)
  const [person, setPerson] = useState(0)
  const [row, setRow] = useState(0)
  const [slide, setSlide] = useState(0)
  const [faq, setFaq] = useState<number | null>(0)

  const active = P11_PEOPLE[person]
  const activeTab = P11_TABS[tab]
  const total = SCENES.length

  return (
    <div className="p11">
      {/* 首屏 */}
      <section className="p11-hero">
        <div className="p11-hero__glow" aria-hidden />
        <div className="p11-hero__inner">
          <div className="p11-hero__copy">
            <span className="p11-pill-tag">喵学未来 · 合伙人计划</span>
            <h1>
              把练出来的英语，
              <br />
              变成能分享的东西
            </h1>
            <p className="p11-hero__lead">
              合伙人版先是一个能一直用下去的账号，再是一份可以分享的合作资格。
              一次买断 {PARTNER_PRICE}，终身有效；不想付费，也可以走免费申请通道。
            </p>
            <div className="p11-cta">
              <a className="p11-btn p11-btn--dark">
                开通合伙人版
                <span>{PARTNER_PRICE}</span>
              </a>
              <a className="p11-btn p11-btn--ghost">申请免费推广权益 →</a>
            </div>
            <p className="p11-hero__note">
              单级推广 · 佣金按实际成交计算 · 退款同步冲正 · 累计满 {WITHDRAW_MIN} 可提现
            </p>
          </div>

          {/* 产品窗口示意图 */}
          <div className="p11-mock" aria-hidden>
            <div className="p11-mock__bar">
              <i /> <i /> <i />
              <span>喵学未来 · 推广中心（界面示意）</span>
            </div>
            <div className="p11-mock__body">
              <ul className="p11-mock__side">
                <li className="is-on">推广概览</li>
                <li>邀请链接</li>
                <li>分享素材</li>
                <li>结算记录</li>
                <li>提现申请</li>
              </ul>
              <div className="p11-mock__main">
                <div className="p11-mock__rates">
                  <div>
                    <b>{SUBSCRIPTION_FIRST_RATE}</b>
                    <span>会员卡首单</span>
                  </div>
                  <div>
                    <b>{SUBSCRIPTION_RENEWAL_RATE}</b>
                    <span>会员卡续费</span>
                  </div>
                  <div>
                    <b>{PARTNER_RATE}</b>
                    <span>合伙人版</span>
                  </div>
                </div>
                <div className="p11-mock__chart">
                  {[38, 62, 45, 78, 54, 88, 66].map((h, i) => (
                    <i key={i} style={{ height: `${h}%` }} />
                  ))}
                </div>
                <div className="p11-mock__rows">
                  <div>
                    <span>邀请关系</span>
                    <b>长期有效</b>
                  </div>
                  <div>
                    <span>结算</span>
                    <b>{COMMISSION_SETTLEMENT_LABEL}</b>
                  </div>
                  <div>
                    <span>提现门槛</span>
                    <b>{WITHDRAW_MIN}</b>
                  </div>
                </div>
                <div className="p11-mock__cta">生成我的邀请链接</div>
                <p className="p11-mock__foot">示意图，数据非真实收益</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 痛点 */}
      <section className="p11-sec">
        <header className="p11-sec__head">
          <h2>你是不是也卡在这里</h2>
          <p>三种最常见的处境，也是这份计划想解决的三件事。</p>
        </header>
        <div className="p11-pains">
          {P11_PAINS.map((p) => (
            <article key={p.n} className="p11-pain">
              <span className="p11-pain__n">{p.n}</span>
              <h3>{p.title}</h3>
              <p>{p.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* 权益切换 */}
      <section className="p11-sec p11-sec--tint">
        <header className="p11-sec__head">
          <h2>合伙人版里，到底有什么</h2>
          <p>三块内容分开看：学习权益、推广能力、结算口径。</p>
        </header>
        <div className="p11-tabs" role="tablist">
          {P11_TABS.map((t, i) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={i === tab}
              className={`p11-tab${i === tab ? " is-on" : ""}`}
              onClick={() => {
                setTab(i)
                setRow(0)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="p11-panel">
          <p className="p11-panel__lead">{activeTab.lead}</p>
          <div className="p11-acc">
            {activeTab.rows.map((r, i) => (
              <article key={r.title} className={`p11-acc__row${i === row ? " is-on" : ""}`}>
                <button type="button" onClick={() => setRow(i === row ? -1 : i)} aria-expanded={i === row}>
                  <b>{r.title}</b>
                  <i>{i === row ? "−" : "+"}</i>
                </button>
                {i === row ? <p>{r.body}</p> : null}
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* 洞察 */}
      <section className="p11-sec">
        <header className="p11-sec__head">
          <h2>为什么「学」与「分享」可以放在一起</h2>
          <p>不是让每个人都去做博主，而是让已经在这件事里的人，顺手多做一步。</p>
        </header>
        <div className="p11-insight">
          {P11_INSIGHT.map((it) => (
            <article key={it.title}>
              <h3>{it.title}</h3>
              <p>{it.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* 人物分栏 */}
      <section className="p11-sec p11-sec--tint">
        <header className="p11-sec__head p11-sec__head--row">
          <div>
            <h2>
              谁正在用这套方式
              <br />
              分享同一个工具
            </h2>
            <p>点一张卡片，看这类人具体怎么讲、发什么。</p>
          </div>
          <span className="p11-sticker">点击切换预览</span>
        </header>

        <div className="p11-people">
          {P11_PEOPLE.map((p, i) => (
            <button
              key={p.key}
              type="button"
              className={`p11-person${i === person ? " is-on" : ""}`}
              onClick={() => {
                setPerson(i)
                setRow(0)
              }}
              aria-pressed={i === person}
            >
              <span className="p11-person__mono" style={{ background: p.accent }}>
                {p.mono}
              </span>
              <b>{p.label}</b>
              {i === person ? (
                <span className="p11-person__tags">
                  {p.tags.map((t) => (
                    <em key={t}>{t}</em>
                  ))}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="p11-detail">
          <div className="p11-detail__left">
            <span className="p11-eyebrow">{active.label}</span>
            <h3>{active.headline}</h3>
            <div className="p11-acc p11-acc--flat">
              {active.rows.map((r, i) => (
                <article key={r.title} className={`p11-acc__row${i === row ? " is-on" : ""}`}>
                  <button type="button" onClick={() => setRow(i === row ? -1 : i)} aria-expanded={i === row}>
                    <b>{r.title}</b>
                    <i>{i === row ? "−" : "+"}</i>
                  </button>
                  {i === row ? <p>{r.body}</p> : null}
                </article>
              ))}
            </div>
          </div>
          <div className="p11-detail__right">
            {active.shots.map((src, i) => (
              <span key={src + i} className={`p11-shot p11-shot--${i}`}>
                <Image src={src} alt="" fill unoptimized sizes="(max-width: 900px) 60vw, 340px" />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* 三步 */}
      <section className="p11-sec">
        <header className="p11-sec__head">
          <h2>三步，从加入到第一笔结算</h2>
          <p>不是让你单干，工具和规则由平台备好。</p>
        </header>
        <ol className="p11-steps">
          {P11_STEPS.map((s) => (
            <li key={s.n}>
              <span className="p11-steps__n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 为什么选它 · 拼接网格 */}
      <section className="p11-sec p11-sec--tint">
        <header className="p11-sec__head">
          <h2>为什么值得由你来推荐</h2>
          <p>产品能自证，规则能核对，结算能查账 —— 三件事都摆在外面。</p>
        </header>
        <div className="p11-bento">
          <article className="p11-bento__card p11-bento__card--tall">
            <span className="p11-bento__img">
              <Image src="/partner/study-laptop.jpg" alt="" fill unoptimized sizes="(max-width: 900px) 90vw, 340px" />
            </span>
            <div>
              <h3>自己先用明白</h3>
              <p>合伙人版含畅学版全部学习权益，终身有效。推荐的前提，是你自己确实在练。</p>
            </div>
          </article>
          <article className="p11-bento__card p11-bento__card--wide">
            <h3>三档佣金，都按实际成交算</h3>
            <div className="p11-chips">
              <span>
                <b>{SUBSCRIPTION_FIRST_RATE}</b>会员卡首单
              </span>
              <span>
                <b>{SUBSCRIPTION_RENEWAL_RATE}</b>会员卡续费
              </span>
              <span>
                <b>{PARTNER_RATE}</b>合伙人版
              </span>
              <span>
                <b>长期</b>邀请关系
              </span>
            </div>
          </article>
          <article className="p11-bento__card p11-bento__card--num">
            <h3>单级推广</h3>
            <b className="p11-bento__big">1</b>
            <p>不设多层级，不存在团队计酬。</p>
          </article>
          <article className="p11-bento__card p11-bento__card--num p11-bento__card--mint">
            <h3>提现门槛</h3>
            <b className="p11-bento__big">{WITHDRAW_MIN}</b>
            <p>累计达到即可申请，当日结算入账。</p>
          </article>
        </div>
      </section>

      {/* 横滑场景 */}
      <section className="p11-sec">
        <header className="p11-sec__head">
          <h2>三种最自然的分享场景</h2>
          <p>都来自真实使用，不是话术。</p>
        </header>
        <div className="p11-carousel">
          <div className="p11-carousel__viewport">
            <div className="p11-carousel__track" style={{ transform: `translateX(-${slide * 100}%)` }}>
              {SCENES.map((s, i) => (
                <article key={s.name} className="p11-slide">
                  <div className="p11-slide__text">
                    <span className="p11-slide__n">0{i + 1}</span>
                    <h3>{s.name}</h3>
                    <span className="p11-slide__role">{s.role}</span>
                    <p>{s.body}</p>
                    <em>{s.scene}</em>
                  </div>
                  <span className="p11-slide__img">
                    <Image
                      src={P11_SLIDE_IMGS[i % P11_SLIDE_IMGS.length]}
                      alt=""
                      fill
                      unoptimized
                      sizes="(max-width: 720px) 70vw, 380px"
                    />
                  </span>
                </article>
              ))}
            </div>
          </div>
          <div className="p11-carousel__nav">
            <button type="button" onClick={() => setSlide((v) => (v - 1 + total) % total)} aria-label="上一张">
              ‹
            </button>
            <span className="p11-dots">
              {SCENES.map((s, i) => (
                <button
                  key={s.name}
                  type="button"
                  className={i === slide ? "is-on" : ""}
                  onClick={() => setSlide(i)}
                  aria-label={`第 ${i + 1} 张`}
                />
              ))}
            </span>
            <button type="button" onClick={() => setSlide((v) => (v + 1) % total)} aria-label="下一张">
              ›
            </button>
          </div>
        </div>
      </section>

      {/* 规则 */}
      <section className="p11-sec p11-sec--dark">
        <header className="p11-sec__head">
          <h2>先把规则说清楚</h2>
          <p>以下四条写进协议，不是口头承诺。</p>
        </header>
        <ol className="p11-rules">
          {RULES.map((r, i) => (
            <li key={r}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <p>{r}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section className="p11-sec">
        <header className="p11-sec__head">
          <h2>加入前你可能想知道</h2>
          <p>还在犹豫？先看这几件大多数人会问的事。</p>
        </header>
        <div className="p11-acc p11-acc--faq">
          {P11_FAQ.map((f, i) => (
            <article key={f.q} className={`p11-acc__row${i === faq ? " is-on" : ""}`}>
              <button type="button" onClick={() => setFaq(i === faq ? null : i)} aria-expanded={i === faq}>
                <b>{f.q}</b>
                <i>{i === faq ? "−" : "+"}</i>
              </button>
              {i === faq ? <p>{f.a}</p> : null}
            </article>
          ))}
        </div>
      </section>

      {/* 底部 */}
      <section className="p11-end">
        <h2>自己先用明白，再决定要不要分享</h2>
        <div className="p11-cta">
          <a className="p11-btn p11-btn--dark">
            {BOTTOM.cta}
            <span>{PARTNER_PRICE}</span>
          </a>
          <a className="p11-btn p11-btn--ghost">{BOTTOM.freeLink} →</a>
        </div>
        <p className="p11-end__note">{BOTTOM.note}</p>
        <p className="p11-end__free">{BOTTOM.freeNote}</p>
      </section>
    </div>
  )
}
