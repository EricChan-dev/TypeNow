"use client"

/**
 * H · 便当盒（Bento）
 *
 * 给谁：用惯了手机系统小组件、小红书 App 的年轻妈妈。她们的直觉是
 * 「信息就该是几块大小不一的卡片」，扫描成本比一条条读低。
 *
 * 设计取向：
 *   · 侧边栏 200px 常规列表（方便找课），真正的主角是内容区的**便当网格**：
 *     大卡（今天）+ 三块彩色小卡（连续 / 金币 / 待复习）+ 两块宽卡（趋势 / 课程）；
 *   · 每块小卡只有**一个数字 + 一个词**，颜色本身就是分类，扫一眼就记住；
 *   · 马卡龙色只出现在小卡上，主色仍是白底 + 一个紫色强调；
 *   · 所有卡片圆角 20px —— 这是八套里"最像 App、最年轻"的一套。
 */

import { BookOpen, BookMarked, Crown, GraduationCap, Home, Library, Search, ShoppingBag, Sparkles } from "lucide-react"
import { Bar, D as DATA, Spark } from "./primitives"
import "./v-h.css"

const NAV = [
  { icon: Home, label: "首页", on: true },
  { icon: BookOpen, label: "我的课程" },
  { icon: ShoppingBag, label: "课程广场" },
  { icon: GraduationCap, label: "教材同步" },
  { icon: BookMarked, label: "错题本" },
  { icon: Search, label: "查单词" },
  { icon: Library, label: "知识库" },
  { icon: Crown, label: "会员中心" },
]

export function ScreenH() {
  const deck = [
    ["一", "二", "三", "四", "五", "六", "日"].map((d) => ({ d }))
  ]

  return (
    <div className="h-shell">
      <aside className="h-side">
        <div className="h-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="h-nav">
          {NAV.map(({ icon: Icon, label, on }) => (
            <a key={label} className={on ? "on" : ""}>
              <Icon size={16} strokeWidth={1.8} />
              {label}
            </a>
          ))}
        </nav>
        <div className="h-promo">
          <Sparkles size={16} strokeWidth={1.8} />
          <p>
            <b>课程孵化间</b>
            把孩子的课文变成课
          </p>
        </div>
        <div className="h-user">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/avatars/cat-1.png" alt="" aria-hidden />
          <div>
            <b>{DATA.mom}</b>
            <span>畅学版 · 剩余 128 天</span>
          </div>
        </div>
      </aside>

      <main className="h-main">
        <header className="h-head">
          <div>
            <h1>今天练得怎么样</h1>
            <p>11 月 14 日 周五 · {DATA.kid} 的第 {DATA.streak} 天</p>
          </div>
          <button className="h-go">继续练习</button>
        </header>

        {/* 便当网格：大卡 2×2，彩色小卡各 1 格 */}
        <section className="h-bento">
          <div className="h-tile h-today">
            <span className="h-tile-k">今天</span>
            <p className="h-today-n">
              {DATA.todaySentences}
              <em>/{DATA.goal} 句</em>
            </p>
            <Bar pct={(DATA.todaySentences / DATA.goal) * 100} />
            <p className="h-today-sub">还差 {DATA.goal - DATA.todaySentences} 句，约 3 分钟</p>
            <button className="h-today-btn">接着上次的课练 →</button>
          </div>

          <div className="h-tile h-mint">
            <span className="h-tile-k">连续</span>
            <b>{DATA.streak}</b>
            <span className="h-tile-u">天没断过</span>
          </div>

          <div className="h-tile h-butter">
            <span className="h-tile-k">金币</span>
            <b>{DATA.coins}</b>
            <span className="h-tile-u">今天 +30</span>
          </div>

          <div className="h-tile h-pink">
            <span className="h-tile-k">待复习</span>
            <b>{DATA.pendingReview}</b>
            <span className="h-tile-u">句错题在等</span>
          </div>

          <div className="h-tile h-sky">
            <span className="h-tile-k">正确率</span>
            <b>{DATA.accuracy}<em>%</em></b>
            <span className="h-tile-u">比上周 +{DATA.accuracyDelta}</span>
          </div>

          <div className="h-tile h-wide h-trend">
            <div className="h-tile-head">
              <span className="h-tile-k">本周练习</span>
              <span className="h-tile-note">
                {DATA.weekMinutes} 分钟 · 比上周多 {DATA.weekDelta}
              </span>
            </div>
            <Spark data={[22, 30, 26, 34, 28, 38, 26]} width={560} height={120} />
          </div>

          <div className="h-tile h-course">
            <span className="h-tile-k">继续上次</span>
            <b className="h-course-name">{DATA.course.title}</b>
            <p className="h-course-sub">
              第 {DATA.course.step} 句 / 共 {DATA.course.total} 句
            </p>
            <Bar pct={(DATA.course.step / DATA.course.total) * 100} />
          </div>

          <div className="h-tile h-words">
            <span className="h-tile-k">单词本</span>
            <b>{DATA.words}</b>
            <span className="h-tile-u">个生词</span>
          </div>

          <div className="h-tile h-wide h-week">
            <div className="h-tile-head">
              <span className="h-tile-k">这周打卡</span>
              <span className="h-tile-note">已打 5 天</span>
            </div>
            <div className="h-week-row">
              {deck[0].map(({ d }, i) => (
                <div key={d} className={`h-day ${i < 5 ? "on" : ""} ${i === 5 ? "today" : ""}`}>
                  <i>{i < 5 ? "✓" : ""}</i>
                  <span>{d}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
