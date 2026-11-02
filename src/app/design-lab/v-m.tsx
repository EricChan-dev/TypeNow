"use client"

/**
 * M · 家长台（首页先给家长看）
 *
 * 参考方向：作业帮家长版 / ClassDojo 家长端 的信息结构。核心判断是：
 * **这个网站是给家长买、给孩子用的**，所以第一屏应该先回答家长的三个问题：
 *   · 孩子今天练了没有？
 *   · 他学到哪了、学得怎么样？
 *   · 我需要做点什么？
 * 练习入口不放在首屏正中，而是"陪他练 10 分钟"一个按钮 —— 妈妈通常不会自己练，
 * 但会坐下来陪十分钟。
 *
 * 这一套没有星星、没有闯关：不是给孩子看的，所以刻意去掉了游戏化元素，
 * 但对家长必须**诚实**（练了什么、错在哪）。
 */

import { AlertCircle, BarChart3, CalendarCheck, Download, FolderHeart, Home, MessageCircle, Play, User } from "lucide-react"
import { Bar, D as DATA } from "./primitives"
import "./v-m.css"

const NAV = [
  { icon: Home, label: "孩子学习", on: true },
  { icon: BarChart3, label: "学习报告" },
  { icon: FolderHeart, label: "成长档案" },
  { icon: CalendarCheck, label: "本周计划" },
  { icon: MessageCircle, label: "找猫老师" },
  { icon: User, label: "我的" },
]

export function ScreenM() {
  return (
    <div className="m-shell">
      <aside className="m-side">
        <div className="m-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <p className="m-side-k">家长端</p>
        <nav className="m-nav">
          {NAV.map(({ icon: Icon, label, on }) => (
            <a key={label} className={on ? "on" : ""}>
              <Icon size={16} strokeWidth={1.9} />
              {label}
            </a>
          ))}
        </nav>
        <div className="m-side-tip">
          <b>账户</b>
          <span>{DATA.mom} · 畅学版</span>
          <span>剩余 128 天</span>
        </div>
      </aside>

      <main className="m-main">
        {/* 孩子卡：首屏第一块永远是"孩子现在什么状态" */}
        <section className="m-kid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/avatars/cat-3.png" alt="" aria-hidden />
          <div className="m-kid-info">
            <h1>{DATA.kid}</h1>
            <p>三年级 · 人教版 三上 · 连续 {DATA.streak} 天</p>
          </div>
          <div className="m-kid-state">
            <span className="m-dot" aria-hidden />
            今天还没开始练
          </div>
          <button className="m-btn">
            <Play size={15} fill="currentColor" />
            陪他练 10 分钟
          </button>
        </section>

        {/* 今日三块 */}
        <section className="m-cards">
          <div className="m-card m-c-time">
            <span>今天练了</span>
            <b>
              {DATA.todayMinutes}
              <em>分钟</em>
            </b>
            <p>比昨天少 4 分钟</p>
          </div>
          <div className="m-card m-c-learn">
            <span>今天学会了</span>
            <b>
              {DATA.todaySentences}
              <em>句</em>
            </b>
            <p>其中 3 句一次就写对</p>
          </div>
          <div className="m-card m-c-help">
            <span>需要你帮忙</span>
            <b>
              2
              <em>件</em>
            </b>
            <p>订正 7 句错题、听写打卡</p>
          </div>
        </section>

        <div className="m-row">
          {/* 本周表现 */}
          <section className="m-card m-week">
            <div className="m-card-head">
              <h2>这周的表现</h2>
              <button className="m-link">
                <Download size={13} /> 导出周报
              </button>
            </div>
            <div className="m-week-nums">
              <div>
                <b>{DATA.accuracy}%</b>
                <span>正确率</span>
                <em>较上周 +{DATA.accuracyDelta}</em>
              </div>
              <div>
                <b>{DATA.weekMinutes}</b>
                <span>练习分钟</span>
                <em>较上周 +{DATA.weekDelta}</em>
              </div>
              <div>
                <b>{DATA.totalSentences}</b>
                <span>累计句数</span>
                <em>平均每天 14 句</em>
              </div>
            </div>
            <div className="m-days">
              {["一", "二", "三", "四", "五", "六", "日"].map((d, i) => (
                <div key={d} className={`m-day ${i < 5 ? "on" : ""} ${i === 5 ? "today" : ""}`}>
                  <i aria-hidden>{i < 5 ? "✓" : ""}</i>
                  <span>{d}</span>
                </div>
              ))}
            </div>
            <p className="m-sum">这周练了 5 天，比上周多 42 分钟。时态题的错误从 5 句降到 1 句。</p>
          </section>

          {/* 待你处理 */}
          <section className="m-card m-todo">
            <div className="m-card-head">
              <h2>需要你做的</h2>
              <span className="m-count">2 件</span>
            </div>
            <div className="m-todo-row">
              <AlertCircle size={16} />
              <div>
                <b>盯一下这 7 句错题</b>
                <p>都是「过去时」，孩子自己订正过了 4 句</p>
              </div>
              <button className="m-todo-btn">去看</button>
            </div>
            <div className="m-todo-row">
              <CalendarCheck size={16} />
              <div>
                <b>今晚 8 点提醒他打卡</b>
                <p>连续 12 天，断了有点可惜</p>
              </div>
              <button className="m-todo-btn">设提醒</button>
            </div>
            <p className="m-tip">小提示：陪练时不用纠正发音，交给猫老师；你只需要在最后说一句「今天的句子读得比昨天顺」。</p>
          </section>
        </div>

        {/* 最近学的句子：家长真正想看到的"证据" */}
        <section className="m-card m-recent">
          <div className="m-card-head">
            <h2>最近学的句子</h2>
            <span className="m-count">本周 12 句</span>
          </div>
          {[
            ["我们打开窗户吧。", "Let's open the window.", "已掌握", true],
            ["现在是早上。", "It's morning.", "已掌握", true],
            ["我昨天把钥匙落在办公室了。", "I left my keys at the office.", "要再练", false],
          ].map(([zh, en, tag, ok]) => (
            <div key={String(zh)} className="m-srow">
              <div>
                <b>{zh}</b>
                <p>{en}</p>
              </div>
              <span className={ok ? "m-tag ok" : "m-tag warn"}>{tag}</span>
            </div>
          ))}
          <div className="m-progress">
            <span>本周目标：12 句里掌握 10 句</span>
            <Bar pct={83} />
          </div>
        </section>
      </main>
    </div>
  )
}
