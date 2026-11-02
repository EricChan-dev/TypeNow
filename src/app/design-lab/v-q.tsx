"use client"

/**
 * Q · 课本阅读（PC 三栏阅读）
 *
 * 参考：微信读书 / 少年得到 Web 的阅读布局 —— 左目录、中正文、右笔记。
 * PC 端的独特价值：**一屏能同时看到"目录在哪、这一句长什么样、生词有什么"**，
 * 这是手机做不到的。对家长来说，这最接近"课本"的体验：翻开一页，读一句。
 *
 * 注意：这一套把"练"退到第二位，首屏是**读**（中文 + 英文 + 逐词音标），
 * 大按钮「读懂了，开始练这一句」在下面。适合"陪读"场景。
 */

import { BookOpen, ChevronLeft, ChevronRight, Headphones, Highlighter, NotebookPen } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-q.css"

const TOC = [
  { unit: "Unit 4 · We love animals", lessons: ["Part A · 认动物", "Part B · I like …", "Part C · 小故事"], open: true },
  { unit: "Unit 5 · Let's eat", lessons: ["Part A · 食物", "Part B · 我想要…"], open: false },
  { unit: "分级阅读 · 牛津树 3", lessons: ["起床与清晨", "海边的一天"], open: false },
]

const WORDS = [
  { w: "window", ipa: "/ˈwɪndəʊ/", pos: "n.", zh: "窗户" },
  { w: "open", ipa: "/ˈəʊpən/", pos: "v.", zh: "打开" },
  { w: "let's", ipa: "/lets/", pos: "缩写", zh: "让我们" },
]

export function ScreenQ() {
  return (
    <div className="q-shell">
      {/* 左：目录 */}
      <aside className="q-toc">
        <div className="q-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <p className="q-toc-k">课本目录</p>
        <nav className="q-toc-list">
          {TOC.map((u) => (
            <div key={u.unit} className={u.open ? "open" : ""}>
              <b>{u.unit}</b>
              {u.lessons.map((l, i) => (
                <a key={l} className={u.open && i === 2 ? "on" : ""}>
                  {l}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      {/* 中：这一句 */}
      <main className="q-main">
        <header className="q-head">
          <span className="q-crumb">
            Unit 4 · Part C · 小故事 <em>第 6 / 12 句</em>
          </span>
          <div className="q-head-act">
            <button className="q-icon-btn" aria-label="上一句">
              <ChevronLeft size={16} />
            </button>
            <button className="q-icon-btn" aria-label="下一句">
              <ChevronRight size={16} />
            </button>
          </div>
        </header>

        <article className="q-page">
          <div className="q-illus" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mimi/mimi-awake-static.png" alt="" />
          </div>

          <p className="q-zh">我们打开窗户吧。</p>

          <div className="q-en">
            <span className="q-en-word">Let&rsquo;s</span>
            <span className="q-en-word">open</span>
            <span className="q-en-word">the</span>
            <span className="q-en-word q-en-hl">window</span>
            <span className="q-en-dot">.</span>
          </div>

          {/* 逐词：音标 + 词性 + 释义，PC 上一行放得下，手机放不下 */}
          <div className="q-words">
            {WORDS.map((w) => (
              <div key={w.w} className="q-word">
                <b>{w.w}</b>
                <em>{w.ipa}</em>
                <span>
                  {w.pos} {w.zh}
                </span>
              </div>
            ))}
          </div>

          <div className="q-audio">
            <button className="q-play" aria-label="播放">
              <Headphones size={15} />
            </button>
            <span className="q-wave" aria-hidden>
              {Array.from({ length: 40 }).map((_, i) => (
                <i key={i} style={{ height: `${6 + ((i * 7) % 16)}px` }} />
              ))}
            </span>
            <span className="q-audio-time">0:03</span>
          </div>

          <div className="q-actions">
            <button className="q-btn">读懂了，开始练这一句 →</button>
            <button className="q-btn-ghost">
              <Highlighter size={14} /> 标记这句
            </button>
          </div>
        </article>

        <footer className="q-foot">
          <span>上一句</span>
          <div className="q-progress">
            <i style={{ width: `${(DATA.course.step / DATA.course.total) * 100}%` }} />
          </div>
          <span>下一句</span>
        </footer>
      </main>

      {/* 右：生词 / 笔记 */}
      <aside className="q-rail">
        <section className="q-rail-card">
          <h3>这句里的生词</h3>
          {WORDS.map((w) => (
            <div key={w.w} className="q-new">
              <div>
                <b>{w.w}</b>
                <em>{w.ipa}</em>
              </div>
              <span>{w.zh}</span>
              <button className="q-add">+</button>
            </div>
          ))}
          <p className="q-rail-note">点 + 收进单词本，睡前可以过一遍</p>
        </section>

        <section className="q-rail-card">
          <h3>
            <NotebookPen size={14} /> 我的笔记
          </h3>
          <div className="q-note">
            「let&rsquo;s = let us」记一下：这里是<b>建议</b>，不是命令。
          </div>
          <p className="q-rail-note">3 天前记的 · 共 7 条</p>
        </section>

        <section className="q-rail-card q-rail-tip">
          <BookOpen size={14} />
          <p>读不懂的时候先别查词，把整句读两遍 —— 语感比单词表更早起作用。</p>
        </section>
      </aside>
    </div>
  )
}
