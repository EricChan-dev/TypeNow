"use client"

import Image from "next/image"
import Link from "next/link"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { ArrowLeft, Building2, Landmark, ShieldCheck } from "lucide-react"
import { COMPANY } from "@/lib/company"
import { findPlan, formatYuan, PARTNER_SEATS, partnerSeatsRemaining } from "@/lib/pricing"
import {
  PAYOUT_ARRIVAL_NOTE,
  ATTRIBUTION_LABEL,
  COMMISSION_RATE,
  COMMISSION_SETTLEMENT_LABEL,
  COMMISSION_SETTLEMENT_NOTE,
  WITHDRAW_MIN_FEN,
} from "@/lib/partner-rules"
import { PartnerCheckoutButton } from "../membership/PartnerCheckoutButton"
import { FreePartnerApply } from "../partner/FreePartnerApply"
import "./partner-recruit-v3.css"

/**
 * 合伙人招募 v3（2026-11）。
 *
 * ── 为什么有 v3 ─────────────────────────────────────────────────────────────
 * v1（旧页）是纯信息罗列，v2 借了 Accio 的杂志式版式。v3 换的是**文案骨架**：
 * 用了哇学社 `/partnerPlan/v2` 的叙事结构（分析见
 * `docs/waxueshe-partner-copy-analysis.md`），但把它的措辞逐条拆过合规：
 *
 *   学它的：身份命名 → 五词卖点并列 → 门槛自检 → 规则表兜底
 *   弃它的：`持续收益`（收益承诺）、`终身免费`（自相矛盾）、`首发限 N 名`
 *           （虚假稀缺）、拼团拉人（与单级推广冲突）、`补差价升级`
 *           （我们的抵扣已关闭）、8 道意愿题（过度收集个人信息）
 *
 * 版式仍是我们自己的：品牌蓝、白圆角卡片、柔和阴影，不学它的暗金营销风。
 *
 * ── 事实口径 ───────────────────────────────────────────────────────────────
 * 价格、比例、结算与提现门槛全部取自 lib/pricing 与 lib/partner-rules，
 * 文案里不写死任何一个数字；席位来自服务端查询，售罄后不再显示「还剩 N 席」。
 *
 * ⚠️ 合规红线：仅单级推广、按实际成交结算、不承诺收益、不写收入示例。
 * 免费申请通道在 DOM 里必须始终存在且可点，视觉上退为小字链接。
 */

const PARTNER_PLAN = findPlan("partner")
const PARTNER_PRICE = PARTNER_PLAN ? formatYuan(PARTNER_PLAN.firstAmount) : "¥699"
const PARTNER_LIST_PRICE = PARTNER_PLAN?.listAmount ? formatYuan(PARTNER_PLAN.listAmount) : "¥1999"
const PARTNER_RATE = `${Math.round(COMMISSION_RATE.partner.first * 100)}%`
const SUBSCRIPTION_FIRST_RATE = `${Math.round(COMMISSION_RATE.subscription.first * 100)}%`
const SUBSCRIPTION_RENEWAL_RATE = `${Math.round(COMMISSION_RATE.subscription.renewal * 100)}%`
const WITHDRAW_MIN = formatYuan(WITHDRAW_MIN_FEN)

/**
 * 回本算术：全部从 lib/pricing 与 lib/partner-rules 推出来，一个数都不手写。
 *
 * 合伙人版实收 ¥699，每卖出一单合伙人版按 60% 计佣 = ¥419.40，
 * 两单合计 ¥838.80 —— 即可覆盖开通成本。这里只做除法，不做任何收益承诺：
 * 页面上的措辞是「两单即回本」，指的是抵消开通成本，不是赚多少。
 */
const PARTNER_COMMISSION_EACH_FEN = Math.round(
  (PARTNER_PLAN?.firstAmount ?? 69900) * COMMISSION_RATE.partner.first,
)
const PARTNER_COMMISSION_EACH = formatYuan(PARTNER_COMMISSION_EACH_FEN)
const PAYBACK_ORDERS = Math.max(
  1,
  Math.ceil((PARTNER_PLAN?.firstAmount ?? 69900) / PARTNER_COMMISSION_EACH_FEN),
)
const PAYBACK_TOTAL = formatYuan(PARTNER_COMMISSION_EACH_FEN * PAYBACK_ORDERS)

/**
 * 价格一律「现价 + 划线价」并列。
 *
 * 用户要求：¥699 出现的每个地方都要带上划线价 ¥1999，别让人自己去别处找
 * 锚点。划线价取自 `PARTNER_PLAN.listAmount`，页面里不写死数字 —— 以后调价
 * 只改 lib/pricing 一处。
 *
 * 只用 `<del>` 表达划线，**不写「仅作价格参考」「不参与收费」这类免责句**：
 * 那句话等于当场告诉用户划线价是假的，比不划线更伤可信度。（合规风险本身
 * 不在文案层解决，在 lib/pricing.ts 的已在案风险评估里。）
 *
 * 2026-11 用户复看：「划线原价 ¥1999」这种写法也不许出现 —— 把「原价」两个字
 * 摆在数字旁边，等于替用户念了一遍「这是原价」，反而像在自我解释。
 * 现在划线价只作为一个被划掉的数字紧挨着现价，页面上没有任何「原价」字样。
 */
function Price() {
  return (
    <span className="prv3-price">
      <b>{PARTNER_PRICE}</b>
      <del>{PARTNER_LIST_PRICE}</del>
    </span>
  )
}

/**
 * 五词卖点：借哇学社「一句话扫完」的排版效率。
 *
 * 它原文是 `终身免费 持续收益 内容定制 专享社群 限量尊享` —— 五个词里
 * 有三个不能抄（收益承诺 / 自相矛盾 / 虚假稀缺）。这里每个词都必须能
 * 对上协议的一条具体条款，否则不许出现在这一行。
 */
const SELLING_POINTS: { k: string; v: ReactNode }[] = [
  { k: "一次买断", v: <>{PARTNER_PRICE} <del>{PARTNER_LIST_PRICE}</del></> },
  { k: "终身有效", v: "不再续费" },
  { k: "单级推广", v: "不发展下级" },
  { k: COMMISSION_SETTLEMENT_LABEL, v: "入账即可提现" },
  { k: "提现门槛", v: `满 ${WITHDRAW_MIN}` },
]

const PAINS = [
  {
    n: "01",
    title: "课买了不少，能坚持下来的没几个",
    body: "问题通常不出在决心上。缺的是一个每天都愿意打开、打开就有反馈的练习入口 —— 而这个入口，恰好也是你最有资格推荐的东西。",
  },
  {
    n: "02",
    title: "想分享，又不想变成天天发广告的人",
    body: "群发、刷屏、背话术，做三天就想放弃。真正让人愿意点开的是「我自己在用，而且用出了变化」，不是又一张活动海报。",
  },
  {
    n: "03",
    title: "推了，也不知道到底算不算数",
    body: "好友点了链接、付了钱，钱什么时候到、算多少、找谁问 —— 说不清楚的关系，最后都会变成不敢推。",
  },
]

const BENEFITS = [
  {
    icon: "学",
    title: "先是个能一直用的账号",
    body: "含会员卡全部学习权益：全站课程、跟读评分、AI 私教助手与句子讲解额度，一次买断后长期有效。",
  },
  {
    icon: "推",
    title: "再是一份能落地的推广资格",
    body: "专属邀请链接、二维码与分享海报由后台生成，归因自动完成；分享时请结合自己的真实使用体验。",
  },
  {
    icon: "账",
    title: "最后是一本能查的账",
    body: "每笔佣金的来源订单、比例与状态都可在推广中心核对；退款或撤单同步冲正，不出现「说不清」的差额。",
  },
]

/**
 * 权益区下方的真人图带。
 *
 * 上面三张卡片讲的全是抽象名词（账号 / 资格 / 账）。这里补三个具体场景，
 * 让人一眼看见「这件事发生在什么样的桌面上」。图注只描述画面里真实存在
 * 的动作，不写收益、不写「轻松月入」那类承诺 —— 图注归图注，规则归规则。
 *
 * 前两张是 v3 此前没出现过的实拍：typing-hands（键盘特写）与
 * girl-laptop（孩子在家用电脑）；第三张 classroom-teacher 与「独立教师」
 * 页签同图，但那里是单张 4:3 大图、这里是三格窄条，构图裁切完全不同，
 * 不会看出是同一张。
 */
const SHOTS = [
  {
    src: "/partner/typing-hands.jpg",
    alt: "双手在笔记本电脑键盘上打字练习",
    cap: "每天十几分钟，进度条自己会说话",
  },
  {
    src: "/partner/girl-laptop.jpg",
    alt: "孩子在家里的地板上用笔记本电脑学习",
    cap: "课程按难度递进，从第一课就能开始",
  },
  {
    src: "/partner/classroom-teacher.jpg",
    alt: "老师在黑板前讲解，学员在下面记录",
    cap: "练习留痕，分享时不用另编一套说法",
  },
] as const

const PEOPLE = [
  {
    key: "student",
    label: "学生 / 备考党",
    mono: "学",
    accent: "linear-gradient(150deg, var(--brand-strong), var(--brand))",
    line: "每天本来就要练，把打卡发出去就是内容",
    body: "备考群里最不缺的就是进度条。把正确率的变化发出来，比任何广告语都有说服力；有人问起再给链接。",
    shot: "/partner/study-laptop.jpg",
  },
  {
    key: "parent",
    label: "家长 / 知识分享者",
    mono: "家",
    accent: "linear-gradient(150deg, var(--brand-strong), var(--brand))",
    line: "碎片时间也能练，用真实体验回答疑问",
    body: "家长最常问的是「光背单词够不够」。用自己的使用感受回答这个问题，比参数表更有用。",
    shot: "/partner/tutor-boy.jpg",
  },
  {
    key: "worker",
    label: "职场人",
    mono: "职",
    accent: "linear-gradient(150deg, var(--brand-strong), var(--brand))",
    line: "保持语感顺手推荐，像递一张工具卡",
    body: "邮件、会议、汇报这些场景课按难度递进，练完第二天就能用上，推荐给同组同事几乎没有解释成本。",
    shot: "/partner/office-man.jpg",
  },
  {
    key: "teacher",
    label: "独立教师 / 教培",
    mono: "师",
    accent: "linear-gradient(150deg, var(--brand-strong), var(--brand))",
    line: "布置成课后练习入口，省下反复纠错",
    body: "学员练了多少、错在哪些词都能看到，省下大量重复纠错的时间；渠道回报只按成交计算，不按人头。",
    shot: "/partner/classroom-teacher.jpg",
  },
]

const STEPS: { n: string; title: string; body: ReactNode }[] = [
  {
    n: "1",
    title: "开通，拿到资格",
    body: (
      <>
        一次买断 <Price />，开通后立刻可用全部学习内容与推广后台。
      </>
    ),
  },
  {
    n: "2",
    title: "先自己练几天",
    body: "打卡记录、错词本、正确率变化都是现成素材。自己没用出体感之前，不急着推荐 —— 这是协议要求，也是对朋友负责。",
  },
  {
    n: "3",
    title: "分享，按成交结算",
    body: `好友通过你的链接注册并付费后，会员卡首单 ${SUBSCRIPTION_FIRST_RATE}、续费 ${SUBSCRIPTION_RENEWAL_RATE}、合伙人版 ${PARTNER_RATE}，均按实际成交金额计算，${COMMISSION_SETTLEMENT_LABEL}。`,
  },
]

/** 规则表：哇学社把规则藏在条款里，我们反过来 —— 一屏之内全部列出。 */
const RULE_ROWS: { k: string; v: ReactNode }[] = [
  {
    k: "价格",
    // 现价与被划掉的数字并排，不写「原价」「划线价」这类前缀 —— 见文件头 2026-11 那段。
    v: (
      <>
        <Price /> 一次买断；终身有效，不按年续费
      </>
    ),
  },
  { k: "有效期", v: "终身，无需按年续费" },
  { k: "会员卡首单", v: SUBSCRIPTION_FIRST_RATE },
  { k: "会员卡续费", v: SUBSCRIPTION_RENEWAL_RATE },
  { k: "合伙人版", v: PARTNER_RATE },
  { k: "归因", v: ATTRIBUTION_LABEL },
  { k: "结算", v: `${COMMISSION_SETTLEMENT_LABEL}；${COMMISSION_SETTLEMENT_NOTE}` },
  { k: "提现", v: `累计满 ${WITHDRAW_MIN} 可申请，${PAYOUT_ARRIVAL_NOTE}` },
  { k: "层级", v: "仅单级推广，无多层级、无团队计酬" },
  { k: "退款", v: "退款或撤单会同步冲正对应佣金" },
]

/**
 * 门槛自检：哇学社用 8 道审核题筛人（并收集个人信息），我们改成**自问**。
 *
 * 只做自我确认、不提交、不存储、不影响任何资格 —— 承诺一致性靠的是
 * 「自己读一遍并点头」，不需要把人拦在门外。
 */
const SELF_CHECK = [
  "我愿意先自己练上一段时间，再决定要不要推荐给别人。",
  "我打算用真实的使用记录分享，而不是复制粘贴群发话术。",
  "我理解佣金只按实际成交金额计算，不按人头、不按层级。",
  "我知道并接受：不做收益承诺，是这份合作的前置条件。",
]

const FAQ = [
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
    a: (
      <>
        开通合伙人版需要 <Price />，一次买断、终身有效。暂时不想付费，也可以走免费申请通道：
        提交材料、人工审核，不影响任何学习权益。
      </>
    ),
  },
  {
    q: "会不会变成拉人头、多层级？",
    a: "不会。仅单级推广：你推荐的人再推荐他人，你不从后者获得任何收益，也不存在团队计酬。",
  },
  {
    q: "推广时有什么不能说的？",
    a: "不能承诺收益、不能夸大效果、不能把佣金描述成保底收入。佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务。",
  },
  {
    q: "价格以后会变吗？",
    a: "当前价格与规则以本页展示为准。若后续调整，已开通的合伙人不受影响，其权益与结算比例按开通时确认的协议执行。",
  },
]

/**
 * 公司资质：末屏之上给主体一个落款。
 *
 * 三项都是可在「国家企业信用信息公示系统」按名称/代码查到的公开工商信息，
 * 不涉及银行账户（见 lib/company.ts 顶部）。数字只有一个来源 —— COMPANY ——
 * 不允许在这里写字面量：协议页、页脚、本页曾经各自写死过一次，改主体时漏了。
 */
const COMPANY_FACTS = [
  { label: "公司名称", value: COMPANY.name, icon: <Building2 /> },
  { label: "统一社会信用代码", value: COMPANY.creditCode, icon: <ShieldCheck /> },
  { label: "注册资本", value: COMPANY.registeredCapital, icon: <Landmark /> },
] as const

export function PartnerRecruitV3({
  alreadyPartner = false,
  seatsSold = 0,
  backHref,
}: {
  alreadyPartner?: boolean
  seatsSold?: number
  backHref?: string
}) {
  const [faq, setFaq] = useState<number | null>(0)
  const [person, setPerson] = useState(0)
  const heroCtaRef = useRef<HTMLDivElement>(null)
  const endCtaRef = useRef<HTMLDivElement>(null)
  const [stickyVisible, setStickyVisible] = useState(false)

  useEffect(() => {
    if (alreadyPartner || typeof IntersectionObserver === "undefined") return
    let heroVisible = true
    let endVisible = false
    const sync = () => setStickyVisible(!heroVisible && !endVisible)

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === heroCtaRef.current) heroVisible = entry.isIntersecting
          if (entry.target === endCtaRef.current) endVisible = entry.isIntersecting
        }
        sync()
      },
      { threshold: 0.1 }
    )
    if (heroCtaRef.current) observer.observe(heroCtaRef.current)
    if (endCtaRef.current) observer.observe(endCtaRef.current)
    return () => observer.disconnect()
  }, [alreadyPartner])

  /** 售罄后不再显示「还剩 N 席」——宁可少一个卖点，也不做假稀缺。 */
  const remaining = partnerSeatsRemaining(seatsSold - PARTNER_SEATS.base)
  const showSeats = remaining > 0 && seatsSold > 0
  const active = PEOPLE[person]

  return (
    <div className="prv3">
      {/* ── 首屏 ─────────────────────────────────────────────────────────── */}
      <section className="prv3-hero">
        {/* 毛玻璃背景图：一层真实照片，重度模糊后再压白色纱罩。
            照片不承担信息，只让首屏从「纯色渐变」变成「有画面的浅底」；
            所以它 aria-hidden、alt 为空、pointer-events 全关。 */}
        <div className="prv3-hero__media" aria-hidden>
          <Image src="/partner/study-laptop.jpg" alt="" fill priority unoptimized sizes="100vw" />
        </div>
        <div className="prv3-hero__glow" aria-hidden />
        {backHref ? (
          <div className="prv3-back">
            <Link href={backHref} className="prv3-back__link">
              <ArrowLeft aria-hidden="true" />
              返回首页
            </Link>
          </div>
        ) : null}
        <div className="prv3-hero__inner">
          <span className="prv3-tag">喵学未来 · 合伙人版</span>
          <h1>
            最好的投资，
            <br />
            <em>是投资自己。</em>
          </h1>
          {/* 英文行是巴菲特 2019 年 Andy Serwer 专访那句的原话（中文不再另译，
              中英必须是同一句才敢并排放首屏）。lang="en" 让屏幕阅读器用英文音念。 */}
          <p className="prv3-hero__en" lang="en">
            The best investment you can make is in yourself.
          </p>
          <p className="prv3-hero__lead">
            合伙人版先是一个能长期用下去的英语练习账号，再是一份可以分享出去的合作资格。
            一次买断 <Price />，终身有效；开通后学习权益与推广后台同时生效。
          </p>

          {/*
            首屏数字条：三个大字 + 三个标签，各说一件事（还有多少席 / 多少钱 /
            多少比例）。席位是真实配置（lib/pricing 的 PARTNER_SEATS），
            不是营销文案里的「限量」。

            席位一格说完整：总数、已开通、剩余全放在同一个格子里。
            之前「500 推广期席位」在数字条、「已开通 388 · 剩余 112」另起一行
            在下面，读的人得自己把两处拼起来 —— 本来就是同一件事。
          */}
          {/* 移动端收束为一张高质感核心权益主卡，桌面端 display:contents 保持原有铺陈 */}
          <div className="prv3-offer">
            <ul className="prv3-stats">
              <li className="prv3-stats__seats">
                <b>{PARTNER_SEATS.total}</b>
                <span>推广期席位</span>
                {/* 售罄后整行消失，不写「剩余 0 席」——宁可少一个卖点，也不做假稀缺。 */}
                {showSeats ? (
                  <em>
                    已开通 {seatsSold} · 剩余 <strong>{remaining}</strong>
                  </em>
                ) : null}
              </li>
              <li className="prv3-stats__price">
                <b>{PARTNER_PRICE}</b>
                <span>一次买断 · 终身有效</span>
                {/* 划线价和现价同格：用户在哪儿看到 ¥699，就在哪儿看到 ¥1999。
                    只放被划掉的数字，不写「原价」两个字。 */}
                <em>
                  <del>{PARTNER_LIST_PRICE}</del>
                </em>
              </li>
              <li className="prv3-stats__rate">
                <b>{PARTNER_RATE}</b>
                <span>首单 / 合伙人版佣金</span>
              </li>
            </ul>

            <p className="prv3-payback">
              <b>{PAYBACK_ORDERS} 单即回本</b>
              <span>
                合伙人版每单佣金 {PARTNER_COMMISSION_EACH}，
                {PAYBACK_ORDERS} 单合计 {PAYBACK_TOTAL}，即可覆盖开通成本
              </span>
            </p>

            <ul className="prv3-fees" aria-label="费用与到账">
              <li>
                <b>0</b> 手续费
              </li>
              <li>
                <b>0</b> 服务费
              </li>
              <li>
                <b>全额</b> 到账
              </li>
            </ul>

            <div className="prv3-cta" ref={heroCtaRef}>
              {alreadyPartner ? (
                <Link className="prv3-btn prv3-btn--primary" href="/home/partner">
                  进入推广中心
                  <span>已开通</span>
                </Link>
              ) : (
                <PartnerCheckoutButton className="prv3-btn prv3-btn--primary">
                  开通合伙人版
                  <span>{PARTNER_PRICE} <s>{PARTNER_LIST_PRICE}</s></span>
                </PartnerCheckoutButton>
              )}
            </div>
          </div>

          {/* 免费申请通道只放页尾（见末屏 .prv3-end__free）。
              合规要求它始终在 DOM 里、可点、不被埋 —— 但首屏是「付费开通」的
              决策场景，把免费通道摆在按钮下面会稀释主按钮。 */}
        </div>

        {/* 五词卖点条：把「扫一眼就懂」这件事做到极致 */}
        <ul className="prv3-points">
          {SELLING_POINTS.map((p) => (
            <li key={p.k}>
              <b>{p.k}</b>
              <span>{p.v}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── 痛点 ─────────────────────────────────────────────────────────── */}
      <section className="prv3-sec">
        <header className="prv3-sec__head">
          <h2>先说你可能正在经历的三件事</h2>
          <p>如果这三条里有两条对得上，下面的内容大概值得看完。</p>
        </header>
        <div className="prv3-pains">
          {PAINS.map((p) => (
            <article key={p.n}>
              <span className="prv3-pains__n">{p.n}</span>
              <div className="prv3-pains__body">
                <h3>{p.title}</h3>
                <p>{p.body}</p>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ── 利益共同体 ────────────────────────────────────────────────────
          位置在「痛点」之后、「权益」之前：先承认推广者最怕的
          「推了不算数」，再说明平台和他是同一边的，然后才谈钱。
          三条限定（不承诺收益 / 不按层级 / 只按实际成交）必须跟正文同时出现 ——
          单独一句「利益共同体」很容易被读成「一起分钱」，那就踩到合规线了。 */}
      <section className="prv3-sec">
        <header className="prv3-sec__head">
          <h2>我们是利益共同体，不是上下级</h2>
          <p>你推的人用得越久，这件事对你我越划算 —— 前提是他真的用起来了。</p>
        </header>
        <div className="prv3-common">
          <p>
            平台不靠加盟费、不靠人头费，收入只来自用户真实付费的订单；你的佣金也来自同一笔订单。
            所以我们没有动机让你去刷屏、去堆人，只会希望你推出去的每一个人都能留下来练习。
          </p>
          <ul>
            <li>不承诺收益：佣金金额取决于实际成交，无法预先保证。</li>
            <li>不按层级：只有一级归因，没有上下线，也没有团队计酬。</li>
            <li>只按实际成交：退款或撤单会同步冲正，不算你的业绩。</li>
          </ul>
        </div>
      </section>

      {/* ── 权益 ─────────────────────────────────────────────────────────── */}
      <section className="prv3-sec prv3-sec--tint">
        <header className="prv3-sec__head">
          <h2>这一份钱，买到的到底是什么</h2>
          <p>三句话讲完：一个账号、一份资格、一本能查的账。</p>
        </header>
        <div className="prv3-benefits">
          {BENEFITS.map((b) => (
            <article key={b.title}>
              <span className="prv3-benefits__icon" aria-hidden>
                {b.icon}
              </span>
              <div>
                <h3>{b.title}</h3>
                <p>{b.body}</p>
              </div>
            </article>
          ))}
        </div>

        {/* 真人图带：三张实拍照片，压在毛玻璃条上。
            作用不是装饰 —— 上面三张卡片讲的是「账号 / 资格 / 账」，
            全是抽象名词；这里用三个真实场景把它们落到具体的人和具体的桌面上。
            图注用 backdrop-filter 做磨砂，图本身的明暗就不会影响文字可读性。 */}
        <ul className="prv3-shots">
          {SHOTS.map((s) => (
            <li key={s.src}>
              <Image src={s.src} alt={s.alt} fill unoptimized sizes="(max-width: 900px) 90vw, 340px" />
              <span className="prv3-shots__glass">{s.cap}</span>
            </li>
          ))}
        </ul>
      </section>

      {/* ── 人群 ─────────────────────────────────────────────────────────── */}
      <section className="prv3-sec">
        <header className="prv3-sec__head">
          <h2>四种人最常把这件事做成</h2>
          <p>不是按身份挑人，而是看「你本来就在练，也本来就在分享」。</p>
        </header>
        <div className="prv3-people">
          <div className="prv3-people__tabs" role="tablist" aria-label="适合人群">
            {PEOPLE.map((p, i) => (
              <button
                key={p.key}
                role="tab"
                aria-selected={i === person}
                className={i === person ? "is-on" : undefined}
                onClick={() => setPerson(i)}
                style={{ ["--accent" as string]: p.accent }}
              >
                <span className="prv3-people__mono">{p.mono}</span>
                <b>{p.label}</b>
              </button>
            ))}
          </div>
          <div className="prv3-people__panel">
            <div className="prv3-people__copy">
              <h3>{active.line}</h3>
              <p>{active.body}</p>
              <span className="prv3-people__pill">{active.label}</span>
            </div>
            <div className="prv3-people__img">
              <Image src={active.shot} alt="" fill unoptimized sizes="(max-width: 900px) 90vw, 360px" />
            </div>
          </div>
        </div>
      </section>

      {/* ── 三步 ─────────────────────────────────────────────────────────── */}
      <section className="prv3-sec prv3-sec--tint">
        <header className="prv3-sec__head">
          <h2>三步，从开通到第一笔结算</h2>
          <p>没有培训、没有考核、没有拉群打卡，全部在后台自己完成。</p>
        </header>
        <ol className="prv3-steps">
          {STEPS.map((s) => (
            <li key={s.n}>
              <span className="prv3-steps__n">{s.n}</span>
              <div className="prv3-steps__body">
                <h3>{s.title}</h3>
                <p>{s.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ── 专属客服 ──────────────────────────────────────────────────────
          紧跟在「三步」之后：那一段写着「没有培训、没有考核」，容易被读成
          「交完钱就没人管」。这里补上真实存在的支持 —— 但只承诺真做得到的：
          加微信、有人回、按值班时段响应；不写「全程陪跑」「保证成交」。 */}
      <section className="prv3-sec">
        <header className="prv3-sec__head">
          <h2>专属客服，一对一帮扶</h2>
          <p>没有培训课要上，但也不是把你一个人丢在后台。</p>
        </header>
        <div className="prv3-support">
          <article>
            <span className="prv3-support__icon" aria-hidden>
              客
            </span>
            <div>
              <h3>开通后加专属客服微信</h3>
              <p>邀请链接、二维码、海报怎么发，佣金为什么是这个数，提现卡在哪一步 —— 直接问人，不用在帮助中心里自己翻。</p>
            </div>
          </article>
          <article>
            <span className="prv3-support__icon" aria-hidden>
              陪
            </span>
            <div>
              <h3>第一笔结算一起对一遍</h3>
              <p>首单佣金到账后，客服会陪你把这笔账从头到尾核一次：订单、比例、扣减、提现，看清楚之后再推第二单。</p>
            </div>
          </article>
        </div>
        <p className="prv3-support__note">
          客服按工作日实际值班时段响应，不承诺 7×24 秒回；遇到结算争议以后台流水与协议为准。
        </p>
      </section>

      {/* ── 门槛自检 ─────────────────────────────────────────────────────── */}
      <section className="prv3-sec">
        <header className="prv3-sec__head">
          <h2>开通之前，先自己回答四个问题</h2>
          <p>不提交、不审核、不收集任何信息 —— 只是让你自己确认一遍。</p>
        </header>
        <ul className="prv3-check">
          {SELF_CHECK.map((c, i) => (
            <li key={c}>
              <span aria-hidden>{String(i + 1).padStart(2, "0")}</span>
              <p>{c}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* ── 规则表 ───────────────────────────────────────────────────────── */}
      <section className="prv3-sec prv3-sec--rules">
        <header className="prv3-sec__head">
          <h2>规则一次说清楚，不留解释空间</h2>
          <p>下面每一条都能在《合伙人推广合作协议》里找到对应条款。</p>
        </header>
        <dl className="prv3-rules">
          {RULE_ROWS.map((r) => (
            <div key={r.k}>
              <dt>{r.k}</dt>
              <dd>{r.v}</dd>
            </div>
          ))}
        </dl>
        <p className="prv3-rules__foot">
          本页展示的价格、比例与席位以当前真实配置为准；如与协议条款冲突，以协议为准。
        </p>
        {!alreadyPartner ? (
          <div className="prv3-rules__cta">
            <PartnerCheckoutButton className="prv3-btn prv3-btn--inverse">
              看清规则，立即开通
              <span>{PARTNER_PRICE} <s>{PARTNER_LIST_PRICE}</s></span>
            </PartnerCheckoutButton>
          </div>
        ) : null}
      </section>

      {/* ── FAQ ──────────────────────────────────────────────────────────── */}
      <section className="prv3-sec">
        <header className="prv3-sec__head">
          <h2>加入前你可能还想问</h2>
        </header>
        <div className="prv3-faq">
          {FAQ.map((f, i) => (
            <article key={f.q} className={faq === i ? "is-open" : undefined}>
              <button aria-expanded={faq === i} onClick={() => setFaq(faq === i ? null : i)}>
                <span>{f.q}</span>
                <i aria-hidden>{faq === i ? "−" : "+"}</i>
              </button>
              {faq === i ? <p>{f.a}</p> : null}
            </article>
          ))}
        </div>
      </section>

      {/* ── 公司资质（2026-11，版式对齐用户给的参考图）──────────────────────── */}
      {/*
        放在末屏之上：读到「规则/FAQ」之后，用户心里剩下的是「这家是谁、跑了我找谁」，
        正好用三张工商信息卡承接，再进深蓝末屏的「开通」动作。
        不加「限时/认证标识」之类的装饰 —— 这栏的作用是让主体可核验，不是增信文案。
      */}
      <section className="prv3-sec prv3-sec--company" aria-labelledby="prv3-company-title">
        <header className="prv3-sec__head prv3-sec__head--center">
          <h2 id="prv3-company-title">公司资质</h2>
          <p>正规公司，依法经营 · 工商信息可在国家企业信用信息公示系统查询</p>
        </header>
        <div className="prv3-company">
          {COMPANY_FACTS.map((fact) => (
            <article key={fact.label}>
              <span className="prv3-company__icon" aria-hidden>
                {fact.icon}
              </span>
              <div className="prv3-company__meta">
                <span className="prv3-company__label">{fact.label}</span>
                <strong className="prv3-company__value">{fact.value}</strong>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* ── 底部 ─────────────────────────────────────────────────────────── */}
      {/*
        末屏版式（2026-11 重做）：深蓝收束屏。
        原来是白底左文右板的双栏卡片 —— 和上面几屏的浅色卡片长得太像，
        页面读到最后没有「到此为止」的信号；六行事实还被挤进右栏，
        每行 88px 标签配小字，读起来像附录。
        现在改成整屏深蓝收口（与「规则表」那一屏前后呼应），
        中间一条竖轴：标签 → 标题 → 价格 → 回本 → 按钮 → 协议 → 免费通道，
        最后把六条事实摊成 3×2 的贴片网格，逐条可核对，不再当附录。
      */}
      <section className="prv3-end">
        <div className="prv3-end__inner">
          <span className="prv3-end__tag">最后一步</span>
          <h2>先自己用明白，再决定要不要分享</h2>
          <p className="prv3-end__lead">
            合伙人版的价值首先在你自己的练习里。如果你只是想找人一起练，这里没有门槛；
            如果你打算把它推荐给别人，规则已经全部写在上面。
          </p>

          {/* 价格：现价大，被划掉的数字跟着，不写「原价」两个字。 */}
          <p className="prv3-end__price">
            <b>{PARTNER_PRICE}</b>
            <del>{PARTNER_LIST_PRICE}</del>
            <span>一次买断 · 终身有效 · 不按年续费</span>
          </p>

          <p className="prv3-end__payback">
            <b>{PAYBACK_ORDERS} 单即回本</b>
            <span>
              每单佣金 {PARTNER_COMMISSION_EACH}，{PAYBACK_ORDERS} 单即可覆盖 {PARTNER_PRICE} 的开通成本
            </span>
          </p>

          <div className="prv3-cta" ref={endCtaRef}>
            {alreadyPartner ? (
              <Link className="prv3-btn prv3-btn--primary" href="/home/partner">
                进入推广中心
                <span>已开通</span>
              </Link>
            ) : (
              <PartnerCheckoutButton className="prv3-btn prv3-btn--primary">
                开通合伙人版
                <span>{PARTNER_PRICE} <s>{PARTNER_LIST_PRICE}</s></span>
              </PartnerCheckoutButton>
            )}
          </div>

          <p className="prv3-end__note">
            <Price /> 一次买断、终身有效。开通即视为已阅读并同意《合伙人推广合作协议》。
          </p>
          {/* 临门一句兜底：把「有人带」放在按钮正下方 —— 读到最后仍在犹豫的人，
              担心的往往不是钱，而是「交完没人管」。 */}
          <p className="prv3-end__support">
            开通后会有专属客服加你微信，一对一帮扶第一条链接、第一笔结算；工作日值班时段响应。
          </p>
          {alreadyPartner ? null : (
            /* 必须是 <div> 不能是 <p>：FreePartnerApply 渲染出 <div> 与 <dialog>，
               <p> 里放块级元素是非法嵌套，浏览器会把 <p> 就地闭合，
               导致 SSR 与客户端树不一致（线上 client_error_reports 记到的
               React #418 就是这个）。 */
            <div className="prv3-end__free">
              <FreePartnerApply triggerClassName="prv3-quiet-link" triggerLabel="申请免费推广权益" wrapClassName="prv3-free-inline" />
              <span>（需提交材料人工审核，约 1–3 个工作日；付费开通立即生效）</span>
            </div>
          )}

          {/*
            事实贴片：六条能核对的数字。全部来自 lib/pricing 与
            lib/partner-rules，不在这里手写第二份，避免过期。
          */}
          <dl className="prv3-end__facts">
            <div>
              <dt>价格</dt>
              <dd>
                <b>{PARTNER_PRICE}</b> 一次买断 <del>{PARTNER_LIST_PRICE}</del>
                <br />
                不按年续费
              </dd>
            </div>
            <div>
              <dt>有效期</dt>
              <dd>
                终身有效
                <br />
                学习权益与推广后台同时生效
              </dd>
            </div>
            <div>
              <dt>佣金</dt>
              <dd>
                会员卡首单 <b>{SUBSCRIPTION_FIRST_RATE}</b> · 续费 {SUBSCRIPTION_RENEWAL_RATE}
                <br />
                合伙人版 {PARTNER_RATE}
              </dd>
            </div>
            <div>
              <dt>结算</dt>
              <dd>
                {COMMISSION_SETTLEMENT_LABEL}
                <br />
                累计满 {WITHDRAW_MIN} 可提现
              </dd>
            </div>
            <div>
              <dt>层级</dt>
              <dd>
                仅单级推广，不发展下级
                <br />
                {ATTRIBUTION_LABEL}
              </dd>
            </div>
            <div>
              <dt>席位</dt>
              <dd>
                推广期共 <b>{PARTNER_SEATS.total}</b> 席
                {showSeats ? (
                  <>
                    <br />
                    已开通 {seatsSold} 席 · 剩余 {remaining} 席
                  </>
                ) : null}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* 移动端吸底转化条：仅在首屏主按钮与末屏主按钮均离开视口时浮现，首尾屏自动避让 */}
      {!alreadyPartner ? (
        <div
          className={`prv3-sticky-bar${stickyVisible ? " is-visible" : ""}`}
          aria-label="快捷开通"
          aria-hidden={!stickyVisible}
        >
          <div className="prv3-sticky-bar__meta">
            <div className="prv3-sticky-bar__price">
              <strong>{PARTNER_PRICE}</strong>
              <del>{PARTNER_LIST_PRICE}</del>
            </div>
            <span>终身买断 · {PAYBACK_ORDERS}单回本</span>
          </div>
          <PartnerCheckoutButton className="prv3-sticky-bar__btn">
            立即开通
          </PartnerCheckoutButton>
        </div>
      ) : null}
    </div>
  )
}
