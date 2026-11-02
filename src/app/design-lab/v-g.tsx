"use client"

/**
 * G · 深色专业（Dark Pro）
 *
 * 给谁：自己也在学英语、或者把孩子的学习当"项目管理"的家长（程序员、职场妈妈）。
 * 她们不排斥数据，排斥的是"哄小孩"的视觉噪声 —— 深色 + 高对比数字，一屏看完
 * 今天该干什么、这周走成什么样。
 *
 * 设计取向：
 *   · 侧边栏缩成 62px 图标导轨，深色，选中态用荧光绿，界面尽量让给数据；
 *   · 首屏四个 KPI 用等宽大数字 + 迷你折线（趋势比数值更重要）；
 *   · 主图是**面积图**（本周 vs 上周），配三个环形（复习/错题/词汇）；
 *   · 底部热力图 + 课程进度条 —— 这一套是唯一"能用来看长期"的方案。
 *
 * ⚠️ 深色只在这一套里成立：其它七套都是浅色。若最终选它，站内现有的
 * `site-theme-dark.css` 那套令牌需要重新对齐一遍（见 /home 的 layout 注释）。
 */

import { BarChart3, BookOpen, CalendarDays, Crown, Flame, Home, Library, Search, Settings } from "lucide-react"
import { Bar, D as DATA, Ring, WEEK } from "./primitives"
import "./v-g.css"

const RAIL = [
  { icon: Home, label: "首页", on: true },
  { icon: BookOpen, label: "我的课程" },
  { icon: BarChart3, label: "学习数据" },
  { icon: CalendarDays, label: "学习日历" },
  { icon: Search, label: "查单词" },
  { icon: Library, label: "知识库" },
  { icon: Crown, label: "会员中心" },
  { icon: Settings, label: "设置" },
]

const HEAT = [
  [1, 2, 1, 0, 2, 3, 1],
  [0, 1, 3, 2, 1, 2, 0],
  [2, 2, 1, 3, 3, 1, 1],
  [1, 3, 2, 1, 2, 3, 2],
  [2, 1, 2, 3, 1, 2, 1],
  [0, 1, 1, 2, 2, 1, 0],
  [1, 2, 3, 1, 0, 2, 1],
  [2, 1, 2, 2, 1, 3, 2],
]

/** 面积图：路径直接用 WEEK 画，渐变填充 */
function AreaChart() {
  const w = 720
  const h = 210
  const max = 40
  const pts = WEEK.map((v, i) => {
    const x = (i / (WEEK.length - 1)) * (w - 20) + 10
    const y = h - 26 - (v / max) * (h - 46)
    return [x, y] as const
  })
  const line = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")
  const area = `${line} L${pts[pts.length - 1][0]},${h - 10} L${pts[0][0]},${h - 10} Z`
  return (
    <svg className="g-area" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="g-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(182,243,74,0.34)" />
          <stop offset="100%" stopColor="rgba(182,243,74,0)" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((p) => (
        <line key={p} x1="0" x2={w} y1={h * p} y2={h * p} className="g-hline" />
      ))}
      <path d={area} fill="url(#g-fill)" />
      <path d={line} className="g-line" />
      {pts.map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i === pts.length - 1 ? 4.5 : 2.5} className="g-dot" />
      ))}
    </svg>
  )
}

export function ScreenG() {
  const kpis = [
    { label: "今日句数", value: `${DATA.todaySentences}`, unit: `/ ${DATA.goal}`, spark: [4, 7, 9, 12, 14, 16, 18] },
    { label: "今日时长", value: `${DATA.todayMinutes}`, unit: "分钟", spark: [6, 9, 8, 12, 11, 15, 26] },
    { label: "正确率", value: `${DATA.accuracy}`, unit: "%", spark: [78, 80, 79, 83, 82, 85, 86] },
    { label: "连续天数", value: `${DATA.streak}`, unit: "天", spark: [3, 5, 6, 8, 9, 11, 12] },
  ]

  return (
    <div className="g-shell">
      <aside className="g-rail">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="g-logo" src="/brand/icon.png" alt="" aria-hidden />
        <nav>
          {RAIL.map(({ icon: Icon, label, on }) => (
            <a key={label} title={label} className={on ? "on" : ""}>
              <Icon size={18} strokeWidth={1.7} />
            </a>
          ))}
        </nav>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="g-avatar" src="/avatars/cat-1.png" alt="" aria-hidden />
      </aside>

      <main className="g-main">
        <header className="g-head">
          <div>
            <h1>今日概览</h1>
            <p>11 月 14 日 · 周五 · 第 46 周</p>
          </div>
          <div className="g-actions">
            <span className="g-streak">
              <Flame size={13} /> {DATA.streak} 天
            </span>
            <button className="g-btn">继续练习</button>
          </div>
        </header>

        <section className="g-kpis">
          {kpis.map((k) => (
            <div key={k.label} className="g-kpi">
              <span className="g-kpi-label">{k.label}</span>
              <b>
                {k.value}
                <em>{k.unit}</em>
              </b>
              <div className="g-spark">
                {k.spark.map((v, i) => (
                  <i key={i} style={{ height: `${(v / Math.max(...k.spark)) * 100}%` }} />
                ))}
              </div>
            </div>
          ))}
        </section>

        <div className="g-grid">
          <section className="g-card g-chart">
            <div className="g-card-head">
              <h2>每日练习时长</h2>
              <span className="g-legend">
                <i className="on" /> 本周
                <i /> 上周
              </span>
            </div>
            <AreaChart />
            <div className="g-axis">
              {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
          </section>

          <section className="g-card g-rings">
            <div className="g-card-head">
              <h2>要补的部分</h2>
            </div>
            {[
              { pct: 72, v: DATA.mistakes, l: "错句", t: "错题本", s: `今天该复习 ${DATA.pendingReview} 句` },
              { pct: 35, v: DATA.words, l: "生词", t: "单词本", s: "26 个词没认第二遍" },
              { pct: 18, v: DATA.pendingReview, l: "待复习", t: "复习队列", s: "按遗忘曲线排队" },
            ].map((r) => (
              <div key={r.t} className="g-ring-row">
                <Ring pct={r.pct} size={62} tone="g">
                  <b>{r.v}</b>
                  <span>{r.l}</span>
                </Ring>
                <div>
                  <b>{r.t}</b>
                  <p>{r.s}</p>
                </div>
              </div>
            ))}
          </section>
        </div>

        <div className="g-bottom">
          <section className="g-card g-heat-card">
            <div className="g-card-head">
              <h2>近两个月</h2>
              <span className="g-muted">每天练的句数</span>
            </div>
            <div className="g-heat">
              {HEAT.map((row, ri) => (
                <div className="g-heat-row" key={ri}>
                  {row.map((v, ci) => (
                    <i key={ci} className={`lv${v}`} />
                  ))}
                </div>
              ))}
            </div>
          </section>

          <section className="g-card g-courses">
            <div className="g-card-head">
              <h2>课程进度</h2>
              <span className="g-muted">3 门在练</span>
            </div>
            {[
              ["牛津树 3 · 起床与清晨", 6, 12],
              ["人教版 三上 · Unit 4", 3, 12],
              ["趣学音标 · 元音", 9, 20],
            ].map(([n, s, t]) => (
              <div key={String(n)} className="g-crow">
                <span>{n}</span>
                <Bar pct={(Number(s) / Number(t)) * 100} />
                <em>
                  {s}/{t}
                </em>
              </div>
            ))}
          </section>
        </div>
      </main>
    </div>
  )
}
