"use client"

/**
 * D · 杂志式（Editorial）
 *
 * 给谁：在小红书/公众号刷育儿内容的妈妈。她们的审美已经被"杂志排版"训练过，
 * 对满屏卡片和徽章会有免疫力，但对**大字号衬线标题 + 大量留白 + 引语**会有反应。
 *
 * 设计取向：
 *   · 侧边栏缩到 60px 的一条图标导轨 —— 杂志不给你一排菜单，它只留一个书签栏；
 *   · 首屏只有一个主角：**今天要练的那一句话**（中文大字 + 英文小字），
 *     而不是进度环。这是这一套和其它七套最大的差别；
 *   · 数据不进卡片，而是写成"栏目"（01 本周一句 / 02 孩子的进步 / 03 猫的话），
 *     用序号 + 细分隔线组织，读起来像翻页；
 *   · 唯一的强调色是砖红，且只出现在引号和按钮上。
 */

import { useState } from "react"
import { BookOpen, BookMarked, Crown, GraduationCap, Home, Library, Search, ShoppingBag } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-d.css"

const RAIL = [
  { icon: Home, label: "首页", on: true },
  { icon: BookOpen, label: "我的课程" },
  { icon: ShoppingBag, label: "课程广场" },
  { icon: GraduationCap, label: "教材同步" },
  { icon: BookMarked, label: "错题本" },
  { icon: Search, label: "查单词" },
  { icon: Library, label: "知识库" },
  { icon: Crown, label: "会员中心" },
]

export function ScreenD() {
  // 引语轮播只是让这一页"活"一点，不接任何数据
  const [quote, setQuote] = useState(0)
  const QUOTES = [
    ["我昨天把钥匙落在办公室了。", "I left my keys at the office.", "朵朵 · 周三第二次就写对了"],
    ["现在是早上。", "It's morning.", "朵朵 · 周四"],
    ["我们打开窗户吧。", "Let's open the window.", "朵朵 · 昨天，一遍过"],
  ]

  return (
    <div className="d-shell">
      {/* 书签栏：只有图标，靠 title 提示，选中态用一条左侧竖线 */}
      <aside className="d-rail">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="d-logo" src="/brand/icon.png" alt="" aria-hidden />
        <nav>
          {RAIL.map(({ icon: Icon, label, on }) => (
            <a key={label} title={label} className={on ? "on" : ""}>
              <Icon size={18} strokeWidth={1.7} />
            </a>
          ))}
        </nav>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="d-avatar" src="/avatars/cat-1.png" alt="" aria-hidden />
      </aside>

      <main className="d-main">
        <p className="d-kicker">11 月 14 日 · 第 46 周 · 连续第 {DATA.streak} 天</p>

        <h1 className="d-title">
          今天，用一句英文
          <br />
          说完一件事。
        </h1>

        <p className="d-lede">
          不背单词，不刷题。每天一句话，从看懂到写对，{DATA.kid} 已经这样练了{" "}
          {DATA.totalSentences} 句。
        </p>

        {/* 首屏唯一的主角：今天这一句 */}
        <section className="d-sentence">
          <p className="d-zh">我们打开窗户吧。</p>
          <p className="d-en">Let&rsquo;s open the window.</p>
          <div className="d-sentence-foot">
            <button className="d-start">
              从这一句开始
              <span aria-hidden>→</span>
            </button>
            <span className="d-min">约 3 分钟 · 听写 / 拼图 / 精讲 / 跟读</span>
          </div>
        </section>

        {/* 三个栏目：序号 + 细分隔线，替代卡片网格 */}
        <section className="d-col">
          <header>
            <span className="d-no">01</span>
            <h2>本周一句</h2>
            <button className="d-next" onClick={() => setQuote((q) => (q + 1) % QUOTES.length)}>
              换一句
            </button>
          </header>
          <blockquote>
            <p className="d-quote-en">&ldquo;{QUOTES[quote][1]}&rdquo;</p>
            <p className="d-quote-zh">{QUOTES[quote][0]}</p>
            <cite>{QUOTES[quote][2]}</cite>
          </blockquote>
        </section>

        <section className="d-col">
          <header>
            <span className="d-no">02</span>
            <h2>孩子的进步</h2>
          </header>
          <p className="d-prose">
            这周比上周多练了 <b>{DATA.weekDelta} 分钟</b>，正确率从 82% 升到{" "}
            <b>{DATA.accuracy}%</b>。最明显的变化是时态：上周错的 5 句里有 4 句是它，
            这周只错了 1 句。
          </p>
          <ul className="d-figs">
            <li>
              <b>{DATA.weekMinutes}</b>
              <span>分钟 / 本周</span>
            </li>
            <li>
              <b>{DATA.totalSentences}</b>
              <span>句 / 累计</span>
            </li>
            <li>
              <b>{DATA.pendingReview}</b>
              <span>句待复习</span>
            </li>
          </ul>
        </section>

        <section className="d-col">
          <header>
            <span className="d-no">03</span>
            <h2>猫的话</h2>
          </header>
          <p className="d-cat">
            今天只差 {DATA.goal - DATA.todaySentences} 句就打卡了。要不先做最短的那一个？
            <span className="d-sign">—— 小咪</span>
          </p>
        </section>

        <footer className="d-foot">
          <span>往期</span>
          <a>第 45 周 · 我把水杯忘在学校了</a>
          <a>第 44 周 · 今天天气怎么样</a>
        </footer>
      </main>
    </div>
  )
}
