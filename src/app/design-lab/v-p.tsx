"use client"

/**
 * P · 周课表（PC 表格）
 *
 * 参考：学而思/猿辅导 PC 的"课程表"、以及家长最熟悉的**课外表**形态。
 * 这是手机做不了（做不好）的一种形态：一张 7 列 × 4 时段的大表，今天那一列
 * 高亮，每格是一节 5–10 分钟的小课。家长一眼就知道"这周什么时候练、还差哪几天"。
 *
 * 取舍：表格会显得"管理感"重，所以配色上尽量用彩色小圆点 + 浅底，不用线框表格；
 * 右侧保留一块"猫老师本周点评"，把冷冰冰的表格拉回产品语气。
 */

import { CalendarDays, Play, Star, TrendingUp } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-p.css"

const DAYS = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
const SLOTS = ["16:30", "17:30", "19:00", "20:00"]

/** 课表格子：col=星期（0–6），row=时段（0–3） */
const CELLS: Record<string, { name: string; tone: string; done?: boolean }> = {
  "0-1": { name: "拼读 · /æ/", tone: "sky", done: true },
  "1-1": { name: "听写 · 起床", tone: "mint", done: true },
  "2-2": { name: "跟读 · 台词", tone: "butter", done: true },
  "3-1": { name: "拼图 · 语序", tone: "sky", done: true },
  "4-1": { name: "听写 · 今天", tone: "mint", done: false },
  "4-2": { name: "复习 · 错题", tone: "pink", done: false },
  "5-0": { name: "分级阅读", tone: "butter", done: false },
  "6-1": { name: "口语 · 跟读", tone: "sky", done: false },
}

export function ScreenP() {
  return (
    <div className="p-shell">
      <aside className="p-side">
        <div className="p-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="p-nav">
          {[
            ["本周课表", "calendar", true],
            ["我的课程", "book", false],
            ["教材同步", "cap", false],
            ["错题本", "pen", false],
            ["学情报告", "chart", false],
          ].map(([label, , on]) => (
            <a key={String(label)} className={on ? "on" : ""}>
              {label}
            </a>
          ))}
        </nav>
        <div className="p-side-card">
          <span>本周已完成</span>
          <b>5 / 8 节</b>
          <p>比上周多 2 节</p>
        </div>
      </aside>

      <main className="p-main">
        <header className="p-head">
          <div>
            <h1>朵朵这周的课表</h1>
            <p>11 月 11 日 – 11 月 17 日 · 一周 8 节，每节 5–10 分钟</p>
          </div>
          <div className="p-head-act">
            <button className="p-btn-ghost">
              <CalendarDays size={14} /> 换一周
            </button>
            <button className="p-btn">
              <Play size={14} fill="currentColor" /> 接着上
            </button>
          </div>
        </header>

        {/* 课表：7 列 × 4 时段 */}
        <section className="p-table-card">
          <div className="p-table">
            <div className="p-tr p-tr-head">
              <span className="p-th-time" />
              {DAYS.map((d, i) => (
                <span key={d} className={`p-th ${i === 4 ? "today" : ""}`}>
                  {d}
                  {i === 4 && <em>今天</em>}
                </span>
              ))}
            </div>
            {SLOTS.map((slot, row) => (
              <div key={slot} className="p-tr">
                <span className="p-th-time">{slot}</span>
                {DAYS.map((d, col) => {
                  const cell = CELLS[`${col}-${row}`]
                  return (
                    <span key={d} className={`p-td ${col === 4 ? "today" : ""}`}>
                      {cell ? (
                        <button className={`p-cell p-cell-${cell.tone} ${cell.done ? "done" : ""}`}>
                          {cell.done ? "✓ " : ""}
                          {cell.name}
                        </button>
                      ) : (
                        <span className="p-cell-empty" aria-hidden>
                          ·
                        </span>
                      )}
                    </span>
                  )
                })}
              </div>
            ))}
          </div>
        </section>

        {/* 统计条 */}
        <section className="p-stats">
          {[
            ["本周练习", `${DATA.weekMinutes} 分钟`, "比上周多 42"],
            ["完成课节", "5 / 8 节", "还差 3 节"],
            ["正确率", `${DATA.accuracy}%`, "比上周 +4"],
            ["连续天数", `${DATA.streak} 天`, "再 3 天有徽章"],
          ].map(([k, v, s]) => (
            <div key={String(k)} className="p-stat">
              <span>{k}</span>
              <b>{v}</b>
              <em>{s}</em>
            </div>
          ))}
        </section>

        <section className="p-note">
          <Star size={15} />
          <p>
            小提示：课表不是硬性安排。哪天没空，第二天补上也完全算数 —— 重要的是「别断三天」。
          </p>
        </section>
      </main>

      <aside className="p-rail">
        <section className="p-rail-card">
          <h3>今天的课</h3>
          <div className="p-today-lesson now">
            <span className="p-dot p-dot-mint" aria-hidden />
            <div>
              <b>听写 · 今天的一句</b>
              <em>17:30 · 5 分钟</em>
            </div>
            <button className="p-mini-btn">开始</button>
          </div>
          <div className="p-today-lesson">
            <span className="p-dot p-dot-pink" aria-hidden />
            <div>
              <b>复习 · 7 句错题</b>
              <em>19:00 · 4 分钟</em>
            </div>
            <button className="p-mini-btn p-mini-btn-ghost">稍后</button>
          </div>
        </section>

        <section className="p-rail-card p-teacher">
          <h3>猫老师本周点评</h3>
          <p>
            时态稳了。周四那句 “I left my keys at the office” 一次写对，说明她开始自己留意过去了。
            下周可以把跟读加进来，开口比写字更容易建立语感。
          </p>
          <span className="p-teacher-sign">—— 猫老师 · 今天 08:20</span>
        </section>

        <section className="p-rail-card">
          <h3>
            <TrendingUp size={14} /> 下周计划
          </h3>
          <p className="p-rail-text">
            按现在的节奏，下周能完成 Unit 4，并开始 Unit 5 的动物主题。
          </p>
        </section>
      </aside>
    </div>
  )
}
