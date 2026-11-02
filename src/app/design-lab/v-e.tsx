"use client"

/**
 * E · 清单式（Checklist / 手机优先）
 *
 * 给谁：通勤路上、哄睡之后掏出手机看一眼的妈妈。她们不需要"报告"，需要一个
 * **明确的下一步**：今天还剩几件事、每件多久、做完就收工。
 *
 * 设计取向：
 *   · **没有侧边栏** —— 顶部一排胶囊导航。理由：宝妈 80% 的打开发生在手机上，
 *     手机上侧边栏本来就要收成底部 tab，不如从一开始就按单栏设计，桌面端
 *     只是把它居中放到 720px；
 *   · 首屏就是一张清单，三项任务、每项标注预估时长，勾掉就是勾掉；
 *   · 情绪落点是"做得完"：右下角常驻"做不完也没关系"，不制造欠债感。
 */

import { useState } from "react"
import { Bar, D as DATA } from "./primitives"
import "./v-e.css"

type Task = { id: string; title: string; meta: string; done: boolean; now?: boolean }

export function ScreenE() {
  const [tasks, setTasks] = useState<Task[]>([
    { id: "one", title: `练满 ${DATA.goal} 句`, meta: `已完成 ${DATA.todaySentences} 句 · 约 5 分钟`, done: false, now: true },
    { id: "two", title: `复习 ${DATA.pendingReview} 句错题`, meta: "按遗忘曲线排的 · 约 4 分钟", done: false },
    { id: "three", title: "打卡签到", meta: "解锁今天的小鱼干 +5 金币", done: false },
  ])

  const doneCount = tasks.filter((t) => t.done).length
  const toggle = (id: string) =>
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t)))

  return (
    <div className="e-shell">
      <nav className="e-nav">
        {["今天", "课程", "错题本", "单词本", "我的"].map((t, i) => (
          <a key={t} className={i === 0 ? "on" : ""}>
            {t}
          </a>
        ))}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/avatars/cat-1.png" alt="" aria-hidden />
      </nav>

      <main className="e-main">
        <p className="e-kicker">今天 · 11 月 14 日 周五</p>
        <h1 className="e-title">
          三件事，
          <br />
          做完就收工。
        </h1>
        <p className="e-sub">
          {DATA.kid} 今天已经练了 {DATA.todayMinutes} 分钟，还差{" "}
          {DATA.goal - DATA.todaySentences} 句。剩下的两件加起来不到十分钟。
        </p>

        <section className="e-list" aria-label="今天要做的事">
          {tasks.map((t, i) => (
            <button
              key={t.id}
              className={`e-item ${t.done ? "done" : ""} ${t.now ? "now" : ""}`}
              onClick={() => toggle(t.id)}
              aria-pressed={t.done}
            >
              <span className="e-box" aria-hidden>
                {t.done ? "✓" : i + 1}
              </span>
              <span className="e-item-txt">
                <b>{t.title}</b>
                <em>{t.meta}</em>
              </span>
              {t.now && !t.done && <span className="e-tag">现在做这件</span>}
            </button>
          ))}
        </section>

        <section className="e-progress">
          <div className="e-progress-top">
            <span>今天完成度</span>
            <b>
              {doneCount}/{tasks.length}
            </b>
          </div>
          <Bar pct={(doneCount / tasks.length) * 100} />
          <p className="e-hint">
            {doneCount === tasks.length
              ? "全部做完了，今天就到这 —— 让眼睛休息一下。"
              : "做不完也没关系，明天会接着排，不会攒成一座山。"}
          </p>
        </section>

        {/* 时间线：只往回看三天，证明"这件事真的坚持下来了" */}
        <section className="e-timeline">
          <h2>这周你都做到了</h2>
          <ul>
            {[
              ["昨天", "21 句", "20 分钟"],
              ["周三", "18 句", "18 分钟"],
              ["周二", "23 句", "24 分钟"],
            ].map(([day, n, m]) => (
              <li key={day}>
                <i aria-hidden>✓</i>
                <b>{day}</b>
                <span>{n}</span>
                <em>{m}</em>
              </li>
            ))}
          </ul>
          <p className="e-streak">连续 {DATA.streak} 天 · 再坚持 3 天就是两周了</p>
        </section>

        <p className="e-foot">
          每天免费练 30 分钟 · 会员不限时长
        </p>
      </main>
    </div>
  )
}
