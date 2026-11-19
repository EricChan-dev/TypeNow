"use client"

import Image from "next/image"
import Link from "next/link"
import { useState } from "react"
import { findPlan, formatYuan } from "@/lib/pricing"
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
import "./partner-recruit-v2.css"

/**
 * 合伙人招募（新页，2026-11）。
 *
 * 版式来自设计实验室 P11（参考 Accio Work 落地页），文案结构参考同类招募页：
 * 痛点 → 权益 → 洞察 → 人群 → 三步 → 规则 → 问答。
 *
 * 事实口径与旧页 /home/partner-recruit 完全一致：价格、佣金比例、结算与提现
 * 门槛全部取自 lib/pricing 与 lib/partner-rules，不在文案里写死数字。
 * 合规红线：仅单级推广、按实际成交结算、不承诺收益；免费申请通道始终可见。
 */

const PARTNER_PLAN = findPlan("partner")
const PARTNER_PRICE = PARTNER_PLAN ? formatYuan(PARTNER_PLAN.firstAmount) : "¥699"
const PARTNER_LIST_PRICE = PARTNER_PLAN?.listAmount ? formatYuan(PARTNER_PLAN.listAmount) : "¥1999"
const PARTNER_RATE = `${Math.round(COMMISSION_RATE.partner.first * 100)}%`
const SUBSCRIPTION_FIRST_RATE = `${Math.round(COMMISSION_RATE.subscription.first * 100)}%`
const SUBSCRIPTION_RENEWAL_RATE = `${Math.round(COMMISSION_RATE.subscription.renewal * 100)}%`
const WITHDRAW_MIN = formatYuan(WITHDRAW_MIN_FEN)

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

const RULES = [
  "仅单级推广，不存在多层级分销或团队计酬",
  "佣金按被推荐人的实际成交金额计算，退款或撤单会同步冲正",
  "佣金收入需依法申报纳税，平台按规定履行扣缴与报送义务",
  "推广时须遵守各平台规则，不得使用夸大或承诺收益的表述",
]

const BOTTOM = {
  cta: "前往获取我的合伙人资格",
  note: "¥699 开通合伙人版，在分享真实学习体验的同时获得相应权益与合作支持。开通即视为已阅读并同意《合伙人推广合作协议》。",
  freeTitle: "暂不方便付费？",
  freeLink: "申请免费推广权益",
  freeNote: "（需提交材料人工审核，约 1–3 个工作日；付费开通则立即生效）",
}

/* ── 合伙人招募（新）· 工作台叙事 ─────────────────────────────────────────────
 * 版式参考 Accio Work 落地页，配色换回站内品牌色（globals.css 的
 * --brand #2563eb / --brand-strong #1d4ed8 / --brand-soft #eff5ff）：
 * 淡蓝渐变首屏 + 右侧产品窗口示意、胶囊按钮、人物分栏卡（选中态填色）
 * + 折叠明细 + 截图叠层、带圆点的横滑卡片。
 *
 * 文案结构参考 typlingo 的 partner-recruit（痛点三段 → 人群 → 洞察 → 三步
 * → 规则 → 问答）与哇学社的合伙人页，但每条事实都换成本站口径。
 * ⚠️ 合规红线：仅单级推广、佣金按实际成交计算、不承诺收益、不写收入示例；
 * 免费申请通道在 DOM 里必须始终存在且可点，但视觉上退为小字链接。
 * 金额与比例沿用 lib/pricing 与 lib/partner-rules，不在文案里写死。
 */

const PRV2_TABS = [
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
      { title: `当日结算，满 ${WITHDRAW_MIN} 可申请提现`, body: `${COMMISSION_SETTLEMENT_NOTE}；${PAYOUT_ARRIVAL_NOTE}。` },
    ],
  },
]

const PRV2_PAINS = [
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

const PRV2_INSIGHT = [
  {
    title: "需求是真的，不用制造",
    body: "「开不了口」是职场人与学生共有的困扰：职场人卡在会议和邮件，学生卡在升学和考级。他们缺的从来不是决心，而是一个随时能给反馈的环境 —— 你只需要把好用的工具带到他们面前。",
  },
  {
    title: "真实记录，就是最好的素材",
    body: "不需要出镜喊麦，也不用背话术。把每天的打卡、错词和正确率变化发出去；当有人主动问「你最近在用什么」，分享就自然变成了对话。",
  },
]

const PRV2_STEPS = [
  { n: "1", title: "加入并开通", body: `拿到合伙人版：全站终身学习权益 + 推广资格，一次买断 ${PARTNER_PRICE}，不再续费。` },
  { n: "2", title: "先练出真实内容", body: "打卡记录、错词本、正确率变化都是现成素材 —— 先自己用出体感，再开口推荐。" },
  {
    n: "3",
    title: "分享链接，按成交结算",
    body: `好友通过你的链接注册并付费后，会员卡首单 ${SUBSCRIPTION_FIRST_RATE}、续费 ${SUBSCRIPTION_RENEWAL_RATE}、合伙人版 ${PARTNER_RATE}，均按实际成交金额计算，${COMMISSION_SETTLEMENT_LABEL}。`,
  },
]

const PRV2_PEOPLE = [
  {
    key: "student",
    label: "学生 / 备考党",
    mono: "学",
    accent: "linear-gradient(150deg, #2563eb, #60a5fa)",
    tags: ["#打卡日常", "#自习室", "#同伴督促"],
    headline: "每天本来就要练词刷题，把打卡发出来就是内容",
    rows: [
      { title: "分享你今天练了什么", body: "一张正确率对比、一段连续打卡，进度本身就说明问题，不必出镜讲解。" },
      { title: "在备考群里同步进度", body: "把练习记录当成陪伴式内容，而不是广告；有人主动问起再给出链接。" },
      { title: "让工具先成为习惯", body: "自己每天练十分钟，比一次性发十条推广内容更能留住人。" },
    ],
    shots: ["/partner/study-laptop.jpg"],
  },
  {
    key: "parent",
    label: "家长 / 知识分享者",
    mono: "家",
    accent: "linear-gradient(150deg, #0ea5e9, #7dd3fc)",
    tags: ["#亲子共学", "#碎片时间", "#真实使用"],
    headline: "碎片时间也能练，把真实节奏做成轻内容",
    rows: [
      { title: "用体验回答疑问", body: "家长最常问的是「光背单词不够吗」，用自己的使用感受回答，比参数更有说服力。" },
      { title: "孩子练完能自己看见", body: "逐词判分当场反馈，家长不必盯着，也知道卡在哪几个词上。" },
      { title: "不承诺效果", body: "只描述产品在做什么，不承诺提分或速成 —— 这也是协议里的硬要求。" },
    ],
    shots: ["/partner/tutor-boy.jpg"],
  },
  {
    key: "worker",
    label: "职场人",
    mono: "职",
    accent: "linear-gradient(150deg, #1d4ed8, #6366f1)",
    tags: ["#会议与邮件", "#出海业务", "#同事推荐"],
    headline: "保持语感本来就要练，顺手推荐给同事就像递张工具卡",
    rows: [
      { title: "最低成本的保持方式", body: "每天十分钟，看中文敲英文，练的是「要用的时候拿得出来」。" },
      { title: "职场场景课直接用", body: "邮件、会议、汇报等场景课程按难度递进，练完第二天就能用上。" },
      { title: "推荐给同组同事", body: "团队一起练、进度可对比，比自己一个人硬撑更容易坚持。" },
    ],
    shots: ["/partner/office-man.jpg"],
  },
  {
    key: "teacher",
    label: "独立教师 / 教培",
    mono: "师",
    accent: "linear-gradient(150deg, #4f46e5, #a78bfa)",
    tags: ["#课后布置", "#进度可追踪", "#省下纠错"],
    headline: "把产品布置成课后练习入口，省下反复纠错的精力",
    rows: [
      { title: "课后练习有据可查", body: "学员练了多少、错在哪些词，都能看到，省下大量重复纠错的时间。" },
      { title: "按学员水平指定起点", body: "课程按场景与难度分级，从入门到职场进阶，都能对得上进度。" },
      { title: "渠道回报按成交计算", body: "学员通过你的链接付费后按比例结算，不按人头、不按层级。" },
    ],
    shots: ["/partner/classroom-teacher.jpg"],
  },
]

const PRV2_FAQ = [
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

/* 横滑三张用产品真实界面截图（`public/landing/shots` 里是从实际界面截的，
 * 不是画的），避免与上方人物卡、拼接网格的实拍照片重复。 */
const PRV2_SLIDE_IMGS = [
  { src: "/landing/shots/learning.webp", alt: "课程列表与学习进度界面" },
  { src: "/landing/shots/fingering.webp", alt: "逐词判分的指法练习界面" },
  { src: "/landing/shots/video.webp", alt: "视频跟练界面" },
]

export function PartnerRecruitV2({ alreadyPartner = false, seatsSold = 0 }: { alreadyPartner?: boolean; seatsSold?: number }) {
  const [tab, setTab] = useState(0)
  const [person, setPerson] = useState(0)
  const [row, setRow] = useState(0)
  const [slide, setSlide] = useState(0)
  const [faq, setFaq] = useState<number | null>(0)

  const active = PRV2_PEOPLE[person]
  const activeTab = PRV2_TABS[tab]
  const total = SCENES.length

  return (
    <div className="prv2">
      {/* 首屏 */}
      <section className="prv2-hero">
        <div className="prv2-hero__glow" aria-hidden />
        <div className="prv2-hero__inner">
          <div className="prv2-hero__copy">
            <span className="prv2-pill-tag">喵学社 · 合伙人计划</span>
            <h1>
              把练出来的英语，
              <br />
              变成能分享的东西
            </h1>
            <p className="prv2-hero__lead">
              合伙人版先是一个能一直用下去的账号，再是一份可以分享的合作资格。
              一次买断 {PARTNER_PRICE}，终身有效，开通后立刻可以用全部学习内容
              和推广后台。
            </p>
            <div className="prv2-cta">
              {alreadyPartner ? (
                <Link className="prv2-btn prv2-btn--dark" href="/home/partner">
                  进入推广中心
                  <span>已开通</span>
                </Link>
              ) : (
                <>
                  <PartnerCheckoutButton className="prv2-btn prv2-btn--dark">
                    开通合伙人版
                    <span>{PARTNER_PRICE}</span>
                  </PartnerCheckoutButton>
                </>
              )}
            </div>
            <p className="prv2-hero__note">
              单级推广 · 佣金按实际成交计算 · 退款同步冲正 · 累计满 {WITHDRAW_MIN} 可提现
            </p>
            {alreadyPartner ? null : (
              /* 必须是 <div>：FreePartnerApply 渲染 <div>/<dialog>，塞进 <p> 是非法嵌套，
                 浏览器会就地把 <p> 闭合，SSR 与客户端树不一致 → React #418 */
              <div className="prv2-hero__quiet">
                暂不方便付费？
                <FreePartnerApply triggerClassName="prv2-quiet-link" triggerLabel="申请免费推广权益" />
                <span className="prv2-hero__quiet-note">（需提交材料人工审核，约 1–3 个工作日）</span>
              </div>
            )}
          </div>

          {/* 产品窗口示意图 */}
          <div className="prv2-mock" aria-hidden>
            <div className="prv2-mock__bar">
              <i /> <i /> <i />
              <span>喵学社 · 推广中心（界面示意）</span>
            </div>
            <div className="prv2-mock__body">
              <ul className="prv2-mock__side">
                <li className="is-on">推广概览</li>
                <li>邀请链接</li>
                <li>分享素材</li>
                <li>结算记录</li>
                <li>提现申请</li>
              </ul>
              <div className="prv2-mock__main">
                <div className="prv2-mock__rates">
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
                <div className="prv2-mock__chart">
                  {[38, 62, 45, 78, 54, 88, 66].map((h, i) => (
                    <i key={i} style={{ height: `${h}%` }} />
                  ))}
                </div>
                <div className="prv2-mock__rows">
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
                <div className="prv2-mock__cta">生成我的邀请链接</div>
                <p className="prv2-mock__foot">示意图，数据非真实收益</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 痛点 */}
      <section className="prv2-sec">
        <header className="prv2-sec__head">
          <h2>你是不是也卡在这里</h2>
          <p>三种最常见的处境，也是这份计划想解决的三件事。</p>
        </header>
        <div className="prv2-pains">
          {PRV2_PAINS.map((p) => (
            <article key={p.n} className="prv2-pain">
              <span className="prv2-pain__n">{p.n}</span>
              <h3>{p.title}</h3>
              <p>{p.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* 权益切换 */}
      <section className="prv2-sec prv2-sec--tint">
        <header className="prv2-sec__head">
          <h2>合伙人版里，到底有什么</h2>
          <p>三块内容分开看：学习权益、推广能力、结算口径。</p>
        </header>
        <div className="prv2-tabs" role="tablist">
          {PRV2_TABS.map((t, i) => (
            <button
              key={t.label}
              type="button"
              role="tab"
              aria-selected={i === tab}
              className={`prv2-tab${i === tab ? " is-on" : ""}`}
              onClick={() => {
                setTab(i)
                setRow(0)
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="prv2-panel">
          <p className="prv2-panel__lead">{activeTab.lead}</p>
          <div className="prv2-acc">
            {activeTab.rows.map((r, i) => (
              <article key={r.title} className={`prv2-acc__row${i === row ? " is-on" : ""}`}>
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
      <section className="prv2-sec">
        <header className="prv2-sec__head">
          <h2>为什么「学」与「分享」可以放在一起</h2>
          <p>不是让每个人都去做博主，而是让已经在这件事里的人，顺手多做一步。</p>
        </header>
        <div className="prv2-insight">
          {PRV2_INSIGHT.map((it) => (
            <article key={it.title}>
              <h3>{it.title}</h3>
              <p>{it.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* 人物分栏 */}
      <section className="prv2-sec prv2-sec--tint">
        <header className="prv2-sec__head prv2-sec__head--row">
          <div>
            <h2>
              谁正在用这套方式
              <br />
              分享同一个工具
            </h2>
            <p>点一张卡片，看这类人具体怎么讲、发什么。</p>
          </div>
          <span className="prv2-sticker">点击切换预览</span>
        </header>

        <div className="prv2-people">
          {PRV2_PEOPLE.map((p, i) => (
            <button
              key={p.key}
              type="button"
              className={`prv2-person${i === person ? " is-on" : ""}`}
              onClick={() => {
                setPerson(i)
                setRow(0)
              }}
              aria-pressed={i === person}
            >
              <span className="prv2-person__mono" style={{ background: p.accent }}>
                {p.mono}
              </span>
              <b>{p.label}</b>
              {i === person ? (
                <span className="prv2-person__tags">
                  {p.tags.map((t) => (
                    <em key={t}>{t}</em>
                  ))}
                </span>
              ) : null}
            </button>
          ))}
        </div>

        <div className="prv2-detail">
          <div className="prv2-detail__left">
            <span className="prv2-eyebrow">{active.label}</span>
            <h3>{active.headline}</h3>
            <div className="prv2-acc prv2-acc--flat">
              {active.rows.map((r, i) => (
                <article key={r.title} className={`prv2-acc__row${i === row ? " is-on" : ""}`}>
                  <button type="button" onClick={() => setRow(i === row ? -1 : i)} aria-expanded={i === row}>
                    <b>{r.title}</b>
                    <i>{i === row ? "−" : "+"}</i>
                  </button>
                  {i === row ? <p>{r.body}</p> : null}
                </article>
              ))}
            </div>
          </div>
          <div className="prv2-detail__right">
            {active.shots.map((src, i) => (
              <span key={src + i} className={`prv2-shot prv2-shot--${i}`}>
                <Image src={src} alt="" fill unoptimized sizes="(max-width: 900px) 60vw, 340px" />
              </span>
            ))}
          </div>
        </div>
      </section>

      {/* 三步 */}
      <section className="prv2-sec">
        <header className="prv2-sec__head">
          <h2>三步，从加入到第一笔结算</h2>
          <p>不是让你单干，工具和规则由平台备好。</p>
        </header>
        <ol className="prv2-steps">
          {PRV2_STEPS.map((s) => (
            <li key={s.n}>
              <span className="prv2-steps__n">{s.n}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* 为什么选它 · 拼接网格 */}
      <section className="prv2-sec prv2-sec--tint">
        <header className="prv2-sec__head">
          <h2>为什么值得由你来推荐</h2>
          <p>产品能自证，规则能核对，结算能查账 —— 三件事都摆在外面。</p>
        </header>
        <div className="prv2-bento">
          <article className="prv2-bento__card prv2-bento__card--tall">
            <span className="prv2-bento__img">
              <Image src="/partner/typing-hands.jpg" alt="" fill unoptimized sizes="(max-width: 900px) 90vw, 340px" />
            </span>
            <div>
              <h3>自己先用明白</h3>
              <p>合伙人版含畅学版全部学习权益，终身有效。推荐的前提，是你自己确实在练。</p>
            </div>
          </article>
          <article className="prv2-bento__card prv2-bento__card--wide">
            <h3>三档佣金，都按实际成交算</h3>
            <div className="prv2-chips">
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
          <article className="prv2-bento__card prv2-bento__card--num">
            <h3>单级推广</h3>
            <b className="prv2-bento__big">1</b>
            <p>不设多层级，不存在团队计酬。</p>
          </article>
          <article className="prv2-bento__card prv2-bento__card--num prv2-bento__card--mint">
            <h3>提现门槛</h3>
            <b className="prv2-bento__big">{WITHDRAW_MIN}</b>
            <p>累计达到即可申请，当日结算入账。</p>
          </article>
        </div>
      </section>

      {/* 横滑场景 */}
      <section className="prv2-sec">
        <header className="prv2-sec__head">
          <h2>三种最自然的分享场景</h2>
          <p>都来自真实使用，不是话术。</p>
        </header>
        <div className="prv2-carousel">
          <div className="prv2-carousel__viewport">
            <div className="prv2-carousel__track" style={{ transform: `translateX(-${slide * 100}%)` }}>
              {SCENES.map((s, i) => (
                <article key={s.name} className="prv2-slide">
                  <div className="prv2-slide__text">
                    <span className="prv2-slide__n">0{i + 1}</span>
                    <h3>{s.name}</h3>
                    <span className="prv2-slide__role">{s.role}</span>
                    <p>{s.body}</p>
                    <em>{s.scene}</em>
                  </div>
                  <span className="prv2-slide__img">
                    <Image
                      src={PRV2_SLIDE_IMGS[i % PRV2_SLIDE_IMGS.length].src}
                      alt={PRV2_SLIDE_IMGS[i % PRV2_SLIDE_IMGS.length].alt}
                      fill
                      unoptimized
                      sizes="(max-width: 720px) 70vw, 380px"
                    />
                  </span>
                </article>
              ))}
            </div>
          </div>
          <div className="prv2-carousel__nav">
            <button type="button" onClick={() => setSlide((v) => (v - 1 + total) % total)} aria-label="上一张">
              ‹
            </button>
            <span className="prv2-dots">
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
      <section className="prv2-sec prv2-sec--dark">
        <header className="prv2-sec__head">
          <h2>先把规则说清楚</h2>
          <p>以下四条写进协议，不是口头承诺。</p>
        </header>
        <ol className="prv2-rules">
          {RULES.map((r, i) => (
            <li key={r}>
              <span>{String(i + 1).padStart(2, "0")}</span>
              <p>{r}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section className="prv2-sec">
        <header className="prv2-sec__head">
          <h2>加入前你可能想知道</h2>
          <p>还在犹豫？先看这几件大多数人会问的事。</p>
        </header>
        <div className="prv2-acc prv2-acc--faq">
          {PRV2_FAQ.map((f, i) => (
            <article key={f.q} className={`prv2-acc__row${i === faq ? " is-on" : ""}`}>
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
      <section className="prv2-end">
        <h2>自己先用明白，再决定要不要分享</h2>
        <div className="prv2-cta">
          {alreadyPartner ? (
            <Link className="prv2-btn prv2-btn--dark" href="/home/partner">
              进入推广中心
              <span>已开通</span>
            </Link>
          ) : (
            <>
              <PartnerCheckoutButton className="prv2-btn prv2-btn--dark">
                {BOTTOM.cta}
                <span>{PARTNER_PRICE}</span>
              </PartnerCheckoutButton>
            </>
          )}
        </div>
        <p className="prv2-end__note">{BOTTOM.note}</p>
        {alreadyPartner ? null : (
          <div className="prv2-end__free">
            {BOTTOM.freeTitle}
            <FreePartnerApply triggerClassName="prv2-quiet-link" triggerLabel={BOTTOM.freeLink} />
            {BOTTOM.freeNote}
          </div>
        )}
      </section>
    </div>
  )
}
