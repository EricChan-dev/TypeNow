"use client"

/**
 * 首页改版提案 · 五个版式
 *
 * 五版共用 `kit.tsx` 里同一批零件与同一份样例数据，差别只在**排列方式、卡片语言
 * 与交互**。共同遵守本次改版的两条硬约束：
 *   1. 邀请码不再是首页上的常驻模块 —— 五版都收成顶部一个「邀请码」入口，
 *      点开才是弹窗（`LabModal`）。
 *   2. 功能一个不能少：继续练习、今日打卡/签到、签到规则、分享、学习数据、
 *      千小时进度、练习趋势、错题、词汇、最近课程、学习日历、客服/设置。
 */

import { useState } from "react"
import {
  BookOpen, CalendarDays, Check, ChevronRight, Flame, HelpCircle,
  LayoutGrid, List, Sparkles, TrendingUp, Users,
} from "lucide-react"
import {
  Card, CalendarCard, CheckInCard, ContinueCard, CoursesCard, HoursBar,
  LabModal, MOCK, MistakeCard, StatsGrid, TopBar, TrendCard, VocabCard,
  type ModalKind,
} from "./kit"

/** 五版共用的弹窗状态 */
function useLabModal() {
  const [modal, setModal] = useState<ModalKind>(null)
  return { modal, setModal, close: () => setModal(null) }
}

// ─── V1 · 焦点版 ──────────────────────────────────────────────────────────────
// 一张渐变主卡抓住视线，其余信息退到右侧 320px 边栏。信息层级最清楚的一版，
// 适合「打开首页只想点一下就开始练」的主要用户。

export function V1() {
  const { modal, setModal, close } = useLabModal()
  return (
    <div className="dlv dlv1">
      <TopBar onOpen={setModal} />
      <div className="dlv1-grid">
        <div className="dlv1-main">
          <ContinueCard hero />
          {/* 桌面两张卡；手机上并成一张「学习数据 + 千小时」 */}
          <div className="dl-join">
            <StatsGrid />
            <HoursBar />
          </div>
          <div className="dlv1-split">
            <TrendCard />
            <MistakeCard />
          </div>
          <CoursesCard rows={3} />
        </div>
        <aside className="dlv1-side">
          {/* 桌面两张卡；手机上并成一张「今日签到 + 学习日历」 */}
          <div className="dl-join">
            <CheckInCard onOpenRules={() => setModal("rules")} />
            <CalendarCard />
          </div>
          <VocabCard />
        </aside>
      </div>
      <LabModal kind={modal} onClose={close} />
    </div>
  )
}

// ─── V2 · 时间轴版 ────────────────────────────────────────────────────────────
// 单列 720px，用序号和竖线把「今天该做什么」串成一条流程。窄屏体验最好的一版，
// 手机上就是一条从上到下的清单。

function Step({
  n,
  title,
  hint,
  children,
}: {
  n: string
  title: string
  hint?: string
  children: React.ReactNode
}) {
  return (
    <section className="dlv2-step">
      <span className="dlv2-step-n">{n}</span>
      <h3 className="dlv2-step-h">
        {title}
        {hint ? <em>{hint}</em> : null}
      </h3>
      {children}
    </section>
  )
}

export function V2() {
  const { modal, setModal, close } = useLabModal()
  return (
    <div className="dlv dlv2">
      <TopBar onOpen={setModal} />
      <div className="dlv2-grid">
        <div className="dlv2-flow">
          <Step n="01" title="今天先练这个" hint="还差 11 句">
            <ContinueCard />
          </Step>
          <Step n="02" title="打卡" hint={`连续 ${MOCK.streak} 天`}>
            <CheckInCard onOpenRules={() => setModal("rules")} />
          </Step>
          <Step n="03" title="数据" hint="本周 108 句">
            <StatsGrid />
            <div className="dlv2-gap" />
            <HoursBar />
          </Step>
          <Step n="04" title="趋势" hint="近 7 天">
            <TrendCard />
          </Step>
          <Step n="05" title="日历" hint="本月打卡 12 天">
            <CalendarCard />
          </Step>
          <Step n="06" title="课程与词汇" hint="3 门在学">
            <CoursesCard rows={3} />
            <div className="dlv2-gap" />
            <VocabCard />
          </Step>
        </div>
        <aside className="dlv2-side">
          <MistakeCard />
          <Card title="邀请好友" icon={<Users />}>
            <p className="dlv2-invite-p">
              把邀请码发给同学，双方各得 7 天会员。
            </p>
            <button type="button" className="dlv2-invite-btn" onClick={() => setModal("invite")}>
              <Sparkles />
              打开邀请码
              <ChevronRight />
            </button>
          </Card>
        </aside>
      </div>
      <LabModal kind={modal} onClose={close} />
    </div>
  )
}

// ─── V3 · 工作台版 ────────────────────────────────────────────────────────────
// 四个大数字置顶，下面用分段控件把内容切成「今日 / 数据 / 课程」三屏。
// 信息最多的版本，适合每天要看数据的人；不切换时也只看得到今天要做的。

const V3_TABS = [
  { id: "today", label: "今日", icon: <Flame /> },
  { id: "data", label: "数据", icon: <TrendingUp /> },
  { id: "course", label: "课程", icon: <BookOpen /> },
] as const

type V3Tab = (typeof V3_TABS)[number]["id"]

export function V3() {
  const { modal, setModal, close } = useLabModal()
  const [tab, setTab] = useState<V3Tab>("today")
  const kpis = [
    { label: "今日完成", value: `${MOCK.todaySentences}/${MOCK.goal}`, unit: "句" },
    { label: "连续打卡", value: MOCK.streak, unit: "天" },
    { label: "累计练习", value: MOCK.totalSentences, unit: "句" },
    { label: "今日正确率", value: MOCK.accuracy, unit: "%" },
  ]
  return (
    <div className="dlv dlv3">
      <TopBar onOpen={setModal} />

      <div className="dlv3-kpis">
        {kpis.map((k) => (
          <div className="dlv3-kpi" key={k.label}>
            <span>{k.label}</span>
            <p>
              <b>{k.value}</b>
              <em>{k.unit}</em>
            </p>
          </div>
        ))}
      </div>

      <div className="dlv3-tabs" role="tablist">
        {V3_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`dlv3-tab${tab === t.id ? " is-on" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === "today" ? (
        <div className="dlv3-body">
          <ContinueCard hero />
          <div className="dlv3-two">
            <CheckInCard onOpenRules={() => setModal("rules")} />
            <MistakeCard />
          </div>
          <StatsGrid />
        </div>
      ) : null}

      {tab === "data" ? (
        <div className="dlv3-body">
          <StatsGrid />
          <TrendCard />
          <HoursBar />
        </div>
      ) : null}

      {tab === "course" ? (
        <div className="dlv3-body">
          <CoursesCard rows={3} />
          <div className="dlv3-two">
            <VocabCard />
            <CalendarCard />
          </div>
        </div>
      ) : null}

      <LabModal kind={modal} onClose={close} />
    </div>
  )
}

// ─── V4 · 拼贴版 ──────────────────────────────────────────────────────────────
// 12 列栅格里大小卡混排，一屏能看到最多信息。视觉最活泼的一版，适合桌面端；
// 手机上退化成两列。

export function V4() {
  const { modal, setModal, close } = useLabModal()
  return (
    <div className="dlv dlv4">
      <TopBar onOpen={setModal} />
      <div className="dlv4-bento">
        <div className="dlv4-cell c-continue">
          <ContinueCard hero />
        </div>
        <div className="dlv4-cell c-checkin">
          <CheckInCard onOpenRules={() => setModal("rules")} />
        </div>
        <div className="dlv4-cell c-stats">
          <Card title="学习数据" icon={<LayoutGrid />}>
            <StatsGrid compact />
          </Card>
        </div>
        <div className="dlv4-cell c-cal">
          <CalendarCard />
        </div>
        <div className="dlv4-cell c-trend">
          <TrendCard />
        </div>
        <div className="dlv4-cell c-mistake">
          <MistakeCard />
        </div>
        <div className="dlv4-cell c-courses">
          <CoursesCard rows={2} />
        </div>
        <div className="dlv4-cell c-vocab">
          <VocabCard />
        </div>
        <div className="dlv4-cell c-hours">
          <HoursBar />
        </div>
      </div>
      <LabModal kind={modal} onClose={close} />
    </div>
  )
}

// ─── V5 · 极简版 ──────────────────────────────────────────────────────────────
// 去掉卡片的边框与阴影，只留分隔线和更大的字。信息密度最高、噪音最低，
// 长期用户（每天都来、已经不需要被引导）最舒服的一版。

export function V5() {
  const { modal, setModal, close } = useLabModal()
  return (
    <div className="dlv dlv5">
      <TopBar onOpen={setModal} />
      <div className="dlv5-grid">
        <div className="dlv5-main">
          <ContinueCard />
          <StatsGrid />
          <TrendCard />
          <CoursesCard rows={3} />
        </div>
        <aside className="dlv5-side">
          <CheckInCard onOpenRules={() => setModal("rules")} />
          <CalendarCard />
          <VocabCard />
          <MistakeCard />
        </aside>
      </div>
      <div className="dlv5-foot">
        <span>
          <Check /> 已同步 · 数据每 30 秒刷新
        </span>
        <span className="dlv5-foot-links">
          <em>
            <HelpCircle /> 签到规则
          </em>
          <em>
            <CalendarDays /> 打卡记录
          </em>
          <em>
            <List /> 全部课程
          </em>
        </span>
      </div>
      <LabModal kind={modal} onClose={close} />
    </div>
  )
}
