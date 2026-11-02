"use client"

/**
 * L · 贴纸手账（1–3 年级）
 *
 * 参考方向：低龄启蒙 / 绘本类 App 的"手账"语言 —— 纸的质感、贴纸、便签、
 * 红笔批改和印章。目标用户是**刚学英语、还不太会打字的孩子 + 陪读的妈妈**，
 * 所以这一套刻意做得"不像软件"：像一本摊在桌上的本子。
 *
 * 注意：手写体只用于标题和批注（楷体），正文仍是黑体 —— 全篇手写会难读。
 */

import { Bar, D as DATA } from "./primitives"
import "./v-l.css"

const STICKERS = [
  { e: "🐱", on: true },
  { e: "🐟", on: true },
  { e: "🌈", on: true },
  { e: "🍎", on: true },
  { e: "⭐", on: true },
  { e: "🎈", on: false },
  { e: "🐣", on: false },
  { e: "🍀", on: false },
]

const SENTENCES = [
  { zh: "我们打开窗户吧。", en: "Let's open the window.", mark: "✓", ok: true },
  { zh: "现在是早上。", en: "It's morning.", mark: "✓", ok: true },
  { zh: "我昨天把钥匙落在办公室了。", en: "I leaved my keys…", mark: "△", ok: false },
]

export function ScreenL() {
  return (
    <div className="l-shell">
      <aside className="l-side">
        <div className="l-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="l-nav">
          {["我的本子", "今天练什么", "贴纸墙", "我的句子", "课程", "家长帮忙"].map((t, i) => (
            <a key={t} className={i === 0 ? "on" : ""}>
              {t}
            </a>
          ))}
        </nav>
        <div className="l-today">
          <span>今天</span>
          <b>{DATA.todaySentences} 句</b>
          <Bar pct={(DATA.todaySentences / DATA.goal) * 100} />
        </div>
      </aside>

      <main className="l-main">
        <header className="l-head">
          <div>
            <h1>今天的英语手账</h1>
            <p>11 月 14 日 · 星期五 · 天气晴</p>
          </div>
          {/* 红章：低龄产品里"印章"比"连续 12 天"更有仪式感 */}
          <span className="l-stamp">
            连续
            <b>{DATA.streak}</b>
            天
          </span>
        </header>

        {/* 贴纸墙 */}
        <section className="l-paper l-stickers">
          <h2>我的贴纸墙</h2>
          <div className="l-sticker-grid">
            {STICKERS.map((s, i) => (
              <span key={i} className={s.on ? "l-stk on" : "l-stk"} aria-hidden>
                {s.e}
              </span>
            ))}
          </div>
          <p className="l-note">再攒 3 颗就能换 🎈 气球贴纸啦</p>
        </section>

        {/* 今日任务：三张便签 */}
        <section className="l-tasks">
          {[
            { t: "拼一拼句子", s: "4 分钟", tape: "l-tape-a", done: true },
            { t: "听写一句话", s: "5 分钟", tape: "l-tape-b", done: false },
            { t: "跟读三遍", s: "3 分钟", tape: "l-tape-c", done: false },
          ].map((x) => (
            <div key={x.t} className={`l-note-card ${x.done ? "done" : ""}`}>
              <span className={`l-tape ${x.tape}`} aria-hidden />
              <b>{x.t}</b>
              <em>{x.s}</em>
              <i aria-hidden>{x.done ? "✓" : "开始"}</i>
            </div>
          ))}
        </section>

        {/* 句子本：红笔批改 */}
        <section className="l-paper l-book">
          <h2>我的句子本</h2>
          {SENTENCES.map((s) => (
            <div key={s.zh} className="l-line">
              <div>
                <p className="l-zh">{s.zh}</p>
                <p className="l-en">{s.en}</p>
              </div>
              <span className={s.ok ? "l-mark ok" : "l-mark no"} aria-hidden>
                {s.mark}
              </span>
            </div>
          ))}
          <p className="l-teacher">猫老师：第三句「leave」的过去式是 left 哦，明天再写一遍就好～</p>
        </section>

        <section className="l-tip">
          <span aria-hidden>📌</span>
          <p>今天只要 3 句就完成啦。做完可以和妈妈一起盖个章。</p>
        </section>
      </main>
    </div>
  )
}
