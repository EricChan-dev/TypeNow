"use client"

/**
 * I · 糖果课堂（低龄 + 家长都能一眼看懂）
 *
 * 参考方向：斑马 / 洪恩识字 / 叽里呱啦 这一类的 K12 启蒙产品 —— 大字、大圆角、
 * 糖果色、吉祥物在首屏跟你打招呼、奖励（星星/金币）常驻。
 *
 * 面向中小学生 & 家长的三条硬要求（后面几套都遵守）：
 *   1. **一眼知道今天学什么**：首屏是"3 小课"，不是一个抽象进度环；
 *   2. **每个任务都能点**：任务卡本身就是按钮，孩子自己会点；
 *   3. **奖励可见**：星星/金币永远在右上角，练完立刻会变 —— 这是激励的闭环。
 *
 * 配色：奶油底 (#fff7f2) + 白卡 + 四色任务卡（天蓝/薄荷/鹅黄/樱粉）+ 橙色主按钮。
 */

import { BookOpen, Check, Flame, Mic, Puzzle, Star, Trophy } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-i.css"

const TASKS = [
  { icon: Puzzle, title: "拼图 · 起床与清晨", sub: "把句子拼回来", min: 4, stars: 2, tone: "sky", state: "now" },
  { icon: Mic, title: "跟读 · 台词语调", sub: "说出来才算会", min: 3, stars: 2, tone: "mint", state: "next" },
  { icon: BookOpen, title: "听写 · 今天的一句", sub: "听声音写英文", min: 5, stars: 3, tone: "butter", state: "next" },
] as const

export function ScreenI() {
  return (
    <div className="i-shell">
      <aside className="i-side">
        <div className="i-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>

        <nav className="i-nav">
          {[
            ["首页", "🏠"],
            ["我的课程", "📚"],
            ["课程广场", "🎒"],
            ["错题本", "✏️"],
            ["单词本", "🔤"],
            ["趣学音标", "🎵"],
            ["成长记录", "🌱"],
          ].map(([label, emoji], idx) => (
            <a key={label} className={idx === 0 ? "on" : ""}>
              <span className="i-nav-ico" aria-hidden>
                {emoji}
              </span>
              {label}
            </a>
          ))}
        </nav>

        <div className="i-kid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/avatars/cat-3.png" alt="" aria-hidden />
          <div>
            <b>{DATA.kid}</b>
            <span>三年级</span>
          </div>
        </div>
      </aside>

      <main className="i-main">
        <header className="i-top">
          <div className="i-hello">
            <h1>早上好呀，{DATA.kid}！</h1>
            <p>今天有 3 小课，全部做完只要 12 分钟</p>
          </div>
          <div className="i-rewards">
            <span className="i-pill i-pill-star">
              <Star size={14} fill="currentColor" /> 128
            </span>
            <span className="i-pill i-pill-coin">
              <Flame size={14} /> {DATA.coins}
            </span>
          </div>
        </header>

        {/* 首屏：吉祥物 + 今天的三小课 */}
        <section className="i-hero">
          <div className="i-hero-cat">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
            <p>今天也一起加油呀！</p>
          </div>
          <div className="i-hero-main">
            <span className="i-hero-k">今日目标</span>
            <h2>
              {DATA.todaySentences}
              <em>/{DATA.goal} 句</em>
            </h2>
            <div className="i-dots" aria-hidden>
              {Array.from({ length: 10 }).map((_, i) => (
                <i key={i} className={i < 9 ? "on" : ""} />
              ))}
            </div>
            <p className="i-hero-sub">还差 {DATA.goal - DATA.todaySentences} 句就完成啦，加油！</p>
            <button className="i-btn">继续学习 →</button>
          </div>
        </section>

        <h3 className="i-sec">
          今天的小课 <span>3 节 · 12 分钟</span>
        </h3>
        <section className="i-tasks">
          {TASKS.map(({ icon: Icon, title, sub, min, stars, tone, state }) => (
            <button key={title} className={`i-task i-tone-${tone} ${state === "now" ? "now" : ""}`}>
              <span className="i-task-ico">
                <Icon size={20} strokeWidth={2.2} />
              </span>
              <b>{title}</b>
              <em>{sub}</em>
              <span className="i-task-foot">
                <span className="i-min">{min} 分钟</span>
                <span className="i-stars">
                  {Array.from({ length: stars }).map((_, i) => (
                    <Star key={i} size={12} fill="currentColor" />
                  ))}
                </span>
              </span>
              {state === "now" && <span className="i-now-tag">现在学这节</span>}
            </button>
          ))}
        </section>

        <div className="i-row">
          <section className="i-card i-course">
            <span className="i-tag">继续上次</span>
            <h4>{DATA.course.title}</h4>
            <p>学到第 {DATA.course.step} 句 / 共 {DATA.course.total} 句</p>
            <div className="i-track">
              <i style={{ width: `${(DATA.course.step / DATA.course.total) * 100}%` }} />
            </div>
            <button className="i-btn i-btn-sm">接着学</button>
          </section>

          <section className="i-card i-badges">
            <h4>我的奖励</h4>
            <div className="i-badge-row">
              {["🥇", "🎯", "📖", "🏆"].map((b, i) => (
                <span key={b} className={i < 3 ? "i-bd on" : "i-bd"} aria-hidden>
                  {b}
                </span>
              ))}
            </div>
            <p>再得 2 颗星星就能换「小破书」贴纸</p>
          </section>
        </div>

        <section className="i-card i-week">
          <div className="i-week-head">
            <h4>这周的打卡</h4>
            <span>
              <Trophy size={13} /> 连续 {DATA.streak} 天
            </span>
          </div>
          <div className="i-week-row">
            {["一", "二", "三", "四", "五", "六", "日"].map((d, i) => (
              <div key={d} className={`i-day ${i < 5 ? "on" : ""} ${i === 5 ? "today" : ""}`}>
                <i>{i < 5 ? <Check size={14} strokeWidth={3} /> : null}</i>
                <span>{d}</span>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  )
}
