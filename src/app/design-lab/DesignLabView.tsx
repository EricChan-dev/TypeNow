"use client"

/**
 * /home 改版「样式提案」预览页（2026-11）。
 *
 * ── 这是什么、不是什么 ────────────────────────────────────────────────────
 *
 * 设计稿，不是功能页：13 套首页方向（侧边栏 + 内容区）放在同一页，顶部一条
 * 切换栏现场换；数据全是写死的假数据（1284 句 / 12 天 / 86% 这类量级），
 * 没有任何接口调用、不读不写数据库。
 *
 * 为什么不直接改 /home：/home 是登录后主路径，带真实数据、真实导航、14 个
 * 弹窗；在它上面做多套视觉，要么靠 query 参数把真页面拆成十几份（维护成本
 * 极高），要么反复改-回滚。单独做自包含的预览页，选定之后再搬进 /home，
 * 改动边界最清楚。
 *
 * ── 两批方案（重点：I–M 才是对准 K12 的）────────────────────────────────
 *
 * 用户是**中小学生 + 他们的家长**（尤其宝妈）。第一版 A–H 里有几套跑偏了：
 *   · D 杂志式 —— 排版语言属于「生活方式杂志」，孩子看不懂也不需要；
 *   · E 清单式 —— 像成人待办 App（滴答清单那种），学习产品不该长这样；
 *   · G 深色专业 —— 是研发/数据后台的审美，跟 K12 完全不搭。
 * 这三套 + B 报告式偏成人，保留只为对照，**不建议上线**。
 *
 * 第二批 I–M 按 K12 教育的通用语言重做（参考：斑马 / 洪恩 / 小猴启蒙 /
 * 学而思 / 作业帮 / ClassDojo 家长端）：
 *
 *   I 糖果课堂 —— 大圆角、糖果色、吉祥物、星星金币，孩子自己会点；
 *   J 成长树  —— 养成叙事：练完长一颗果实，把"练习"变成"养树"；
 *   K 学习中心 —— 课程 banner + 今日任务 + 学情，家长最认这套结构；
 *   L 贴纸手账 —— 纸感、便签、红笔批改、印章，1–3 年级；
 *   M 家长台  —— 首页先给家长看：孩子状态 → 今天 → 本周 → 证据。
 *
 * ── 预览地址 ──────────────────────────────────────────────────────────────
 *
 *   /design-lab        默认 I
 *   /design-lab?v=j    成长树
 *   /design-lab?v=m    家长台
 *   /design-lab?v=g    早期方案（深色仪表盘），仅对照
 *
 * 各套的结构分别在 v-a…v-m、样式各自一个 css；只有本页会加载它们，
 * /home 的样式与组件一行都没动。
 */

import { useState } from "react"
import { DEFAULT_VARIANT, VARIANTS, VARIANTS_PC, VARIANTS_EARLY, VARIANTS_K12, type Variant } from "./variants"
import { D, NAV, WEEK, LAST_WEEK, Ring, Bar, Spark, Check } from "./primitives"
import { ScreenD } from "./v-d"
import { ScreenE } from "./v-e"
import { ScreenF } from "./v-f"
import { ScreenG } from "./v-g"
import { ScreenH } from "./v-h"
import { ScreenI } from "./v-i"
import { ScreenJ } from "./v-j"
import { ScreenK } from "./v-k"
import { ScreenL } from "./v-l"
import { ScreenM } from "./v-m"
import { ScreenN } from "./v-n"
import { ScreenO } from "./v-o"
import { ScreenP } from "./v-p"
import { ScreenQ } from "./v-q"
import { ScreenR } from "./v-r"
import { ScreenS } from "./v-s"


/* ── 侧边栏（三套各一份：密度与配色本身就是风格）─────────────────────────── */

function SidebarA() {
  return (
    <aside className="sl sl-a">
      <div className="sl-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/icon.png" alt="" aria-hidden />
        <span className="sl-name">喵学社</span>
      </div>

      <div className="kid-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
        <div>
          <b>{D.kid}</b>
          <span>连续第 {D.streak} 天</span>
        </div>
      </div>

      <nav className="sl-nav">
        <p className="sl-grp">每天</p>
        {NAV.main.map((t, i) => (
          <a key={t} className={i === 0 ? "on" : ""}>
            <i className="dot" aria-hidden />
            {t}
          </a>
        ))}
        <p className="sl-grp">补一补</p>
        {NAV.fix.map((t) => (
          <a key={t}>
            <i className="dot" aria-hidden />
            {t}
          </a>
        ))}
        <p className="sl-grp">更多</p>
        {NAV.tool.map((t) => (
          <a key={t}>
            <i className="dot" aria-hidden />
            {t}
          </a>
        ))}
      </nav>

      <div className="goal-card">
        <div className="goal-top">
          <span>今日目标</span>
          <b>
            {D.todaySentences}
            <em>/{D.goal} 句</em>
          </b>
        </div>
        <Bar pct={(D.todaySentences / D.goal) * 100} />
        <div className="goal-foot">
          <span>金币 {D.coins}</span>
          <span>还差 {D.goal - D.todaySentences} 句</span>
        </div>
      </div>
    </aside>
  )
}

function SidebarB() {
  return (
    <aside className="sl sl-b">
      <div className="sl-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/icon.png" alt="" aria-hidden />
        <span className="sl-name">喵学社</span>
      </div>

      <nav className="sl-nav">
        {/* 分隔线当普通列表项渲染（key 用下标，不用随机数 —— 随机 key 会让
            React 每次重渲染都重建节点，服务端/客户端还会对不上） */}
        {[...NAV.main, "|", ...NAV.fix, "|", ...NAV.tool].map((t, i) =>
          t === "|" ? (
            <hr key={`sep-${i}`} />
          ) : (
            <a key={t} className={t === "首页" ? "on" : ""}>
              {t}
            </a>
          ),
        )}
      </nav>

      <div className="member-strip">
        <span className="ms-tag">畅学版</span>
        <b>剩余 128 天</b>
        <a>查看权益</a>
      </div>
    </aside>
  )
}

function SidebarC() {
  return (
    <aside className="sl sl-c">
      <div className="sl-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/icon.png" alt="" aria-hidden />
        <span className="sl-name">喵学社</span>
      </div>

      <nav className="sl-nav">
        {[...NAV.main, ...NAV.fix, ...NAV.tool].map((t) => (
          <a key={t} className={t === "首页" ? "on" : ""}>
            {t}
          </a>
        ))}
      </nav>

      <div className="lv-tiles">
        <div>
          <b>Lv.{D.level}</b>
          <span>等级</span>
        </div>
        <div>
          <b>{D.coins}</b>
          <span>金币</span>
        </div>
        <div>
          <b>{D.stars}</b>
          <span>星星</span>
        </div>
      </div>
    </aside>
  )
}

/* ── A：陪伴式 ───────────────────────────────────────────────────────────── */

function HomeA() {
  return (
    <main className="mn mn-a">
      <header className="greet">
        <div>
          <h1>
            早上好，{D.mom}
            <span className="wave" aria-hidden>
              👋
            </span>
          </h1>
          <p>今天陪 {D.kid} 练 15 分钟就够 —— 比昨天少的，明天补回来就行。</p>
        </div>
        <span className="date-chip">11 月 14 日 · 周五</span>
      </header>

      <section className="hero-a card">
        <div className="hero-ring">
          <Ring pct={(D.todaySentences / D.goal) * 100} size={148} tone="a">
            <b>{D.todaySentences}</b>
            <span>/{D.goal} 句</span>
          </Ring>
          <p className="ring-cap">今天已经练的句子</p>
        </div>

        <div className="hero-main">
          <h2>
            还差 <em>{D.goal - D.todaySentences} 句</em> 就打卡啦
          </h2>
          <p className="hero-sub">
            {D.kid} 今天练了 {D.todayMinutes} 分钟，正确率 {D.accuracy}%。接着上次的
            「{D.course.title}」往下走就行。
          </p>
          <div className="hero-act">
            <button className="btn-a">继续今天的练习</button>
            <button className="btn-ghost">换个课练</button>
          </div>
          <div className="chips">
            <span className="chip">🔥 连续 {D.streak} 天</span>
            <span className="chip">✓ 正确率 {D.accuracy}%</span>
            <span className="chip">↺ 待复习 {D.pendingReview} 句</span>
          </div>
        </div>

        <div className="cat-bubble">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
          <p>差 2 句就打卡啦，我在旁边等你们～</p>
        </div>
      </section>

      <section className="week-a">
        <h3 className="sec-title">
          本周陪练 <span>不算不知道，一周已经陪了 2 小时 22 分</span>
        </h3>
        <div className="week-cards">
          <div className="card stat-a">
            <span className="lbl">本周练习时长</span>
            <b>
              {D.weekMinutes}
              <em>分钟</em>
            </b>
            <span className="delta up">比上周多 {D.weekDelta} 分钟</span>
          </div>
          <div className="card stat-a">
            <span className="lbl">累计练过</span>
            <b>
              {D.totalSentences}
              <em>句</em>
            </b>
            <span className="delta">平均每天 {Math.round(D.totalSentences / 90)} 句</span>
          </div>
          <div className="card stat-a">
            <span className="lbl">正确率</span>
            <b>
              {D.accuracy}
              <em>%</em>
            </b>
            <span className="delta up">比上周高 {D.accuracyDelta} 个点</span>
          </div>
        </div>
      </section>

      <section className="bottom-a">
        <div className="card course-a">
          <span className="tag">{D.course.cat}</span>
          <h4>{D.course.title}</h4>
          <p className="muted">上次练到第 {D.course.step} 句，一共 {D.course.total} 句</p>
          <Bar pct={(D.course.step / D.course.total) * 100} />
          <button className="btn-line">接着上次练</button>
        </div>

        <div className="card fix-a">
          <h4>该补的</h4>
          <a className="fix-row">
            <b>{D.mistakes}</b>
            <span>句错题待回炉</span>
            <i>去复习 →</i>
          </a>
          <a className="fix-row">
            <b>{D.words}</b>
            <span>个生词在单词本</span>
            <i>去认词 →</i>
          </a>
        </div>
      </section>

      {/* 打卡条放最后：宝妈最在意的"连续性"，但不需要占首屏 —— 首屏已经用
          "还差 2 句"把今天的动作说清楚了，这里只做安抚式的回顾。 */}
      <section className="card cal-a">
        <div className="cal-head">
          <h4>这周的打卡</h4>
          <span>本月已打卡 9 天</span>
        </div>
        <div className="cal-days">
          {["一", "二", "三", "四", "五", "六", "日"].map((d, i) => (
            <div key={d} className={`cal-day ${i < 5 ? "on" : ""} ${i === 5 ? "today" : ""}`}>
              <i>{i < 5 ? "✓" : ""}</i>
              <span>{d}</span>
            </div>
          ))}
        </div>
        <p className="cal-note">连续 {D.streak} 天 · 再 3 天解锁「一周不断」</p>
      </section>
    </main>
  )
}

/* ── B：报告式 ───────────────────────────────────────────────────────────── */

function HomeB() {
  const metrics = [
    { lbl: "本周时长", val: D.weekMinutes, unit: "分钟", delta: `+${D.weekDelta}`, up: true },
    { lbl: "练习句数", val: 386, unit: "句", delta: "+18%", up: true },
    { lbl: "正确率", val: D.accuracy, unit: "%", delta: `+${D.accuracyDelta}pt`, up: true },
    { lbl: "连续天数", val: D.streak, unit: "天", delta: "持平", up: false },
  ]
  return (
    <main className="mn mn-b">
      <header className="rep-head">
        <div>
          <h1>本周学习报告</h1>
          <p>11 月 8 日 – 11 月 14 日 · 第 46 周</p>
        </div>
        <div className="rep-act">
          <button className="btn-ghost-b">切换周期</button>
          <button className="btn-solid-b">导出周报</button>
        </div>
      </header>

      <div className="conclusion">
        <b>本周共练 {D.weekMinutes} 分钟</b>
        ，比上周多 {D.weekDelta} 分钟；正确率 {D.accuracy}%，较上周提升 {D.accuracyDelta} 个点。
        <span className="concl-note">结论：进度稳定，平均每天 20 分钟。</span>
      </div>

      <section className="metrics">
        {metrics.map((m) => (
          <div key={m.lbl} className="metric">
            <span className="m-lbl">{m.lbl}</span>
            <b className="m-val">
              {m.val}
              <em>{m.unit}</em>
            </b>
            <span className={m.up ? "m-delta up" : "m-delta"}>{m.delta}</span>
          </div>
        ))}
      </section>

      <div className="rep-grid">
        <section className="card chart-b">
          <div className="card-head">
            <h4>每日练习时长</h4>
            <div className="legend">
              <span className="lg-on">本周</span>
              <span className="lg-off">上周</span>
            </div>
          </div>
          <Spark data={WEEK} prev={LAST_WEEK} />
          <div className="axis">
            {["一", "二", "三", "四", "五", "六", "日"].map((d) => (
              <span key={d}>{d}</span>
            ))}
          </div>
        </section>

        <section className="card rings-b">
          <div className="card-head">
            <h4>要补的部分</h4>
          </div>
          <div className="ring-row">
            <Ring pct={72} size={96} tone="b">
              <b>{D.mistakes}</b>
              <span>错句</span>
            </Ring>
            <div className="ring-txt">
              <b>错题本</b>
              <p>按遗忘曲线排队，今天该复习 7 句</p>
              <a>开始复习 →</a>
            </div>
          </div>
          <div className="ring-row">
            <Ring pct={(D.words / 120) * 100} size={96} tone="b">
              <b>{D.words}</b>
              <span>生词</span>
            </Ring>
            <div className="ring-txt">
              <b>单词本</b>
              <p>还有 26 个词没认过第二遍</p>
              <a>去认词 →</a>
            </div>
          </div>
        </section>
      </div>

      <section className="card table-b">
        <div className="card-head">
          <h4>课程进度</h4>
          <span className="head-note">教材同步 · 人教版 三年级上册</span>
        </div>
        {[
          { n: "Unit 3 · Look at me", s: 8, t: 10 },
          { n: "Unit 4 · We love animals", s: 3, t: 12 },
          { n: "Unit 5 · Let's eat", s: 0, t: 12 },
          { n: "分级阅读 · 牛津树 3", s: 6, t: 12 },
        ].map((r) => (
          <div className="trow" key={r.n}>
            <span className="tn">{r.n}</span>
            <Bar pct={(r.s / r.t) * 100} tone="b" />
            <span className="tv">
              {r.s}/{r.t}
            </span>
          </div>
        ))}
      </section>

      <p className="advice">
        <b>下一步建议：</b>Unit 4 只练了 3 句，建议今天先补 10 分钟；错题本里 7 句都是「时态」类，可以顺手翻一下知识库的 16 时态。
      </p>

      {/* 报告的"证据"层：打卡格子 + 最近练过的原句。家长看报表最怕的是
          "数字漂亮但不知道练了什么"，把原句摆出来就是最直接的证据。 */}
      <div className="rep-bottom">
        <section className="card cal-b">
          <div className="card-head">
            <h4>本周打卡</h4>
            <span className="head-note">5 / 7 天</span>
          </div>
          <div className="heat">
            {["一", "二", "三", "四", "五", "六", "日"].map((d, i) => (
              <div key={d} className="heat-cell">
                <i className={i < 5 ? "on" : ""} />
                <span>{d}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="card recent-b">
          <div className="card-head">
            <h4>最近练过的句子</h4>
            <span className="head-note">点句子可看讲解</span>
          </div>
          {[
            ["我们打开窗户吧。", "Let's open the window.", "对", true],
            ["现在是早上。", "It's morning.", "对", true],
            ["我昨天把钥匙落在办公室了。", "I left my keys at the office.", "时态", false],
          ].map(([zh, en, tag, ok]) => (
            <div className="srow" key={String(zh)}>
              <div>
                <b>{zh}</b>
                <p>{en}</p>
              </div>
              <span className={ok ? "stag ok" : "stag no"}>{tag}</span>
            </div>
          ))}
        </section>
      </div>
    </main>
  )
}

/* ── C：闯关式 ───────────────────────────────────────────────────────────── */

function HomeC() {
  const nodes = [
    { n: "10", state: "done" },
    { n: "11", state: "done" },
    { n: "12", state: "now" },
    { n: "13", state: "lock" },
    { n: "14", state: "lock" },
  ]
  return (
    <main className="mn mn-c">
      <header className="top-c">
        <div className="tc-left">
          <h1>今天也要闯关</h1>
          <span className="tc-sub">第 12 关 · {D.course.title}</span>
        </div>
        <div className="tc-right">
          <span className="pill-fire">🔥 {D.streak} 天</span>
          <span className="pill-coin">◉ {D.coins}</span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="tc-avatar" src="/avatars/cat-1.png" alt="" aria-hidden />
        </div>
      </header>

      <section className="map-c">
        <div className="map-line" aria-hidden />
        <div className="map-nodes">
          {nodes.map((nd) => (
            <div key={nd.n} className={`node ${nd.state}`}>
              <div className="node-ball">
                {nd.state === "done" ? "✓" : nd.state === "lock" ? "🔒" : nd.n}
              </div>
              <span>{nd.state === "now" ? "现在这一关" : `第 ${nd.n} 关`}</span>
            </div>
          ))}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="map-cat" src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
        </div>

        <div className="map-cta">
          <div>
            <b>{D.course.title}</b>
            <p>
              还剩 {D.goal - D.todaySentences} 句通关 · 通关得 30 金币
            </p>
          </div>
          <button className="btn-c">开始这一关 →</button>
        </div>
      </section>

      <div className="grid-c">
        <section className="card task-c">
          <h4>
            今日任务 <span>2/3</span>
          </h4>
          <label className="task-row">
            <Check on />
            练满 20 句
            <em>+20 金币</em>
          </label>
          <label className="task-row">
            <Check on />
            复习 5 句错题
            <em>+10 金币</em>
          </label>
          <label className="task-row">
            <Check on={false} />
            打卡签到
            <em>+5 金币</em>
          </label>
        </section>

        <section className="card streak-c">
          <div className="flame">
            <b>{D.streak}</b>
            <span>天连击</span>
          </div>
          <p>再坚持 3 天，解锁「一周不断」徽章</p>
          <div className="week-dots">
            {[1, 1, 1, 1, 1, 0, 0].map((on, i) => (
              <i key={i} className={on ? "on" : ""} />
            ))}
          </div>
        </section>

        <section className="card badge-c">
          <h4>徽章墙</h4>
          <div className="badges">
            <span className="bd on">🔥</span>
            <span className="bd on">📚</span>
            <span className="bd on">🎯</span>
            <span className="bd">🏆</span>
          </div>
        </section>

        <section className="card revive-c">
          <div>
            <h4>错题复活赛</h4>
            <p>{D.pendingReview} 句等你复活，全对拿 15 金币</p>
          </div>
          <button className="btn-line-c">去打一局</button>
        </section>

        <section className="card chest-c">
          <h4>每日宝箱</h4>
          <p>连打满 7 天可开，还差 2 天</p>
          <Bar pct={(5 / 7) * 100} />
          <span className="chest-note">5 / 7 天</span>
        </section>

        <section className="card recent-c">
          <h4>最近通关</h4>
          {[
            ["第 11 关", "昨晚 21:40", "+25"],
            ["第 10 关", "11 月 12 日", "+25"],
            ["第 9 关", "11 月 11 日", "+20"],
          ].map(([n, t, c]) => (
            <div className="rrow" key={n}>
              <b>{n}</b>
              <span>{t}</span>
              <em>{c}</em>
            </div>
          ))}
        </section>
      </div>
    </main>
  )
}

/* ── 预览外壳：切换器 + 三个方案 ──────────────────────────────────────────── */

/**
 * 方案的切换视图（客户端）—— 目前 13 套，分两批（见 variants.ts）：
 *   I–M 对准 K12（中小学生 + 家长），默认展示这一批；
 *   A–H 是早期探索，偏成人工具/营销页语言，保留作对照。
 *
 * 本文件只负责"按 key 渲染哪一套 + 顶部切换条"，各套方案的结构分别在
 * v-a…v-r 里，样式各自一个 css 文件。
 *
 * `initialVariant` 由服务端页面从 `?v=` 读出来传进来 —— 而不是在 effect 里
 * `setV(location.search)`：那样既会触发一次多余渲染，也过不了
 * react-hooks/set-state-in-effect（项目 lint 里是 error）。
 * 现在 URL 决定初值、按钮决定当前值，两边职责清楚。
 */
export function DesignLabView({ initialVariant = DEFAULT_VARIANT }: { initialVariant?: Variant }) {
  const [v, setV] = useState<Variant>(initialVariant)

  const meta = VARIANTS.find((x) => x.key === v)!

  return (
    <div className="dlab" data-v={v}>
      {/* 顶部说明条：**不浮动**，而是占位在页面最上方 —— 浮动切换器会压住右侧
          最后一张卡（第一版就这样盖住了 C 的连击卡）。放成一条顶栏之后，
          截图里也能一眼看出这张图是哪个方案。 */}
      <div className="dlab-top">
        <div className="sw-info">
          <b>{meta.name}</b>
          <span>{meta.tagline}</span>
        </div>
        {/* 两批分开展示：I–M 是对准 K12 的（默认这组），A–H 是早期对照 */}
        <div className="sw-btns" role="tablist" aria-label="切换设计方案">
          {VARIANTS_PC.map((x) => (
            <button
              key={x.key}
              role="tab"
              aria-selected={v === x.key}
              className={v === x.key ? "on" : ""}
              onClick={() => setV(x.key)}
            >
              {x.name}
            </button>
          ))}
          <span className="sw-split" aria-hidden>
            K12
          </span>
          {VARIANTS_K12.map((x) => (
            <button
              key={x.key}
              role="tab"
              aria-selected={v === x.key}
              className={v === x.key ? "on" : ""}
              onClick={() => setV(x.key)}
            >
              {x.name}
            </button>
          ))}
          <span className="sw-split" aria-hidden>
            早期
          </span>
          {VARIANTS_EARLY.map((x) => (
            <button
              key={x.key}
              role="tab"
              aria-selected={v === x.key}
              className={`${v === x.key ? "on" : ""} sw-early`}
              onClick={() => setV(x.key)}
            >
              {x.name}
            </button>
          ))}
        </div>
      </div>

      {v === "a" && (
        <div className="shell-a">
          <SidebarA />
          <HomeA />
        </div>
      )}
      {v === "b" && (
        <div className="shell-b">
          <SidebarB />
          <HomeB />
        </div>
      )}
      {v === "c" && (
        <div className="shell-c">
          <SidebarC />
          <HomeC />
        </div>
      )}

      {/* D~H 五套各自一个文件（见 v-d.tsx … v-h.tsx），每套自带侧栏/导航与样式，
          不再共用 shell-a/b/c 这层壳 */}
      {v === "d" && <ScreenD />}
      {v === "e" && <ScreenE />}
      {v === "f" && <ScreenF />}
      {v === "g" && <ScreenG />}
      {v === "h" && <ScreenH />}

      {/* 第二批：对准 K12（中小学生 + 家长）的五套 */}
      {v === "i" && <ScreenI />}
      {v === "j" && <ScreenJ />}
      {v === "k" && <ScreenK />}
      {v === "l" && <ScreenL />}
      {v === "m" && <ScreenM />}

      {/* 第三批：PC 宽屏向 */}
      {v === "n" && <ScreenN />}
      {v === "o" && <ScreenO />}
      {v === "p" && <ScreenP />}
      {v === "q" && <ScreenQ />}
      {v === "r" && <ScreenR />}
      {v === "s" && <ScreenS />}

      {/* 移动端底部条：三个方案共用一套壳，只换配色 */}
      <nav className="mbar">
        {["首页", "课程", "错题本", "我的"].map((t, i) => (
          <a key={t} className={i === 0 ? "on" : ""}>
            <i aria-hidden />
            {t}
          </a>
        ))}
      </nav>
    </div>
  )
}
