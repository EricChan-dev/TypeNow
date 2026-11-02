"use client"

/**
 * R · 练习台（首页即练 · PC）
 *
 * 参考：PC 上的打字/刷题类产品（TypingClub、可汗练习、猿辅导的答题页）——
 * **首页直接就是练习位**：中间一道题，右边讲解，左边导航。对 PC 用户来说，
 * 打开网站的目的就是"练"，中间隔着一层菜单反而是损失。
 *
 * 为什么这是 PC 方案：一屏内同时摆下「题面 + 输入区 + 键盘指法提示 + 本句讲解」，
 * 只有 ≥1100px 的宽度成立；手机上必须分屏。
 *
 * 这一套也回答了"孩子坐不住"的问题：题面大、进度看得见、每句都有即时讲解，
 * 不需要在页面之间跳。
 */

import { BookMarked, Check, Flame, Headphones, Lightbulb, Star } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-r.css"

const KEYS = [
  ["L", false], ["e", false], ["t", false], ["'", false], ["s", false],
  ["o", false], ["p", false], ["e", false], ["n", false],
]

const WORDS = [
  { w: "open", ipa: "/ˈəʊpən/", zh: "打开（动词）" },
  { w: "window", ipa: "/ˈwɪndəʊ/", zh: "窗户（名词）" },
]

export function ScreenR() {
  return (
    <div className="r-shell">
      <aside className="r-rail-left">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="r-logo" src="/brand/icon.png" alt="" aria-hidden />
        <nav>
          {["🏠", "📚", "✏️", "🔤", "🎵", "🌱"].map((e, i) => (
            <a key={e} className={i === 0 ? "on" : ""} aria-label="导航">
              <span aria-hidden>{e}</span>
            </a>
          ))}
        </nav>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="r-avatar" src="/avatars/cat-3.png" alt="" aria-hidden />
      </aside>

      <main className="r-main">
        <header className="r-head">
          <div className="r-crumb">
            牛津树 3 · 起床与清晨 <em>第 {DATA.course.step} / {DATA.course.total} 句</em>
          </div>
          <div className="r-head-right">
            <span className="r-chip">
              <Star size={13} fill="currentColor" /> 128
            </span>
            <span className="r-chip r-chip-flame">
              <Flame size={13} /> {DATA.streak}
            </span>
          </div>
        </header>

        {/* 题面 */}
        <section className="r-stage">
          <span className="r-stage-k">把这句话写成英文</span>
          <p className="r-zh">我们打开窗户吧。</p>

          {/* 输入区：已输入 + 光标 + 剩余占位 */}
          <div className="r-input">
            <span className="r-typed">
              Let&rsquo;s open
              <i className="r-caret" aria-hidden />
            </span>
            <span className="r-rest">the window.</span>
          </div>

          {/* 逐键指法提示：PC 独有，孩子刚开始学打字时最需要 */}
          <div className="r-keys" aria-hidden>
            {KEYS.map(([k], i) => (
              <span key={i} className={i < 10 ? "done" : "now"}>
                {k}
              </span>
            ))}
            <span className="r-keys-hint">左手小指 · 食指在 F / J 上</span>
          </div>

          <div className="r-act">
            <button className="r-btn">提交（Enter）</button>
            <button className="r-btn-ghost">
              <Lightbulb size={14} /> 提示一个词
            </button>
            <button className="r-btn-ghost">
              <Headphones size={14} /> 再听一遍
            </button>
          </div>
        </section>

        {/* 进度 */}
        <footer className="r-progress">
          <div className="r-progress-top">
            <span>
              今天已练 {DATA.todaySentences} / {DATA.goal} 句
            </span>
            <b>{Math.round((DATA.todaySentences / DATA.goal) * 100)}%</b>
          </div>
          <div className="r-progress-bar">
            <i style={{ width: `${(DATA.todaySentences / DATA.goal) * 100}%` }} />
          </div>
          {/* 二十个小格和上面的进度条说的是同一件事，去掉免得打架 */}
          <div className="r-done-list">
            <span>今天练过的</span>
            {["现在是早上。", "我渴了。", "我们打开窗户吧。"].map((t, i) => (
              <em key={t} className={i === 2 ? "now" : ""}>
                {t}
              </em>
            ))}
          </div>
        </footer>
      </main>

      {/* 右：本句讲解 */}
      <aside className="r-rail">
        <section className="r-card r-expl">
          <h3>这一句的词</h3>
          {WORDS.map((w) => (
            <div key={w.w} className="r-word">
              <b>{w.w}</b>
              <em>{w.ipa}</em>
              <span>{w.zh}</span>
            </div>
          ))}
          <p className="r-expl-note">
            <b>let&rsquo;s = let us</b>：这里是「建议」，不是命令。语气比 “You open the window” 软很多。
          </p>
        </section>

        <section className="r-card">
          <h3>这一课的重点</h3>
          <div className="r-focus">
            <Check size={14} />
            <span>祈使句的建议说法（let&rsquo;s + 动词原形）</span>
          </div>
          <div className="r-focus">
            <BookMarked size={14} />
            <span>复习：open 的两种用法（动词 / 形容词）</span>
          </div>
        </section>

        <section className="r-card r-today">
          <h3>今天还差</h3>
          <b>
            {DATA.goal - DATA.todaySentences}
            <em>句</em>
          </b>
          <p>约 3 分钟，练完就能打卡</p>
        </section>
      </aside>
    </div>
  )
}
