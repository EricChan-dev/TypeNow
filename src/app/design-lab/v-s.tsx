"use client"

/**
 * S · 喵窝（猫咪主题 · PC 三栏）
 *
 * 用户方向：以猫为主题做一套，且主要在电脑上用。这一套把「猫」做成**系统**，
 * 而不是只放一张猫的图：
 *
 *   · 页面 = 猫窝（场景画布），练习 = 喂猫/陪猫玩，进度 = 一路猫爪印；
 *   · 奖励不叫金币叫**小鱼干**，商城叫**罐头铺**；
 *   · 等级不是数字堆，而是**猫的成长阶段**（奶猫 → 小猫 → 大猫 → 猫老大）；
 *   · 右侧栏常驻**猫图鉴**（收集不同花色的猫），给长期动力；
 *   · 连击用 7 个爪印表示，和左侧的爪印路径同一套符号。
 *
 * PC 三栏理由同 N：左导航 / 中间场景 / 右栏状态，只有 ≥1200px 才摆得下。
 *
 * 注意：猫的图片用的是站内现成的 /mimi（橘猫实拍感），和场景插画会有材质差，
 * 真做的时候建议统一成同一套插画（或把 mimi 做成扁平化版本）。
 */

import { BookOpen, BookMarked, Cat, Crown, Fish, PawPrint, Sparkles, Store } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-s.css"

/** 一枚猫爪印：4 个脚趾 + 一个大脚垫。整页的进度符号都是它 */
function Paw({ size = 18, filled = true }: { size?: number; filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={filled ? "s-paw on" : "s-paw"}
      aria-hidden
    >
      <ellipse cx="12" cy="15.6" rx="6.1" ry="5.1" fill="currentColor" />
      <circle cx="5.6" cy="8.6" r="2.5" fill="currentColor" />
      <circle cx="9.6" cy="5.6" r="2.5" fill="currentColor" />
      <circle cx="14.4" cy="5.6" r="2.5" fill="currentColor" />
      <circle cx="18.4" cy="8.6" r="2.5" fill="currentColor" />
    </svg>
  )
}

/** 猫窝场景：墙、窗、猫爬架、窝、猫碗，地上是一串爪印 */
function CatRoom() {
  const paws = [
    { x: 150, y: 268, state: "done" },
    { x: 252, y: 292, state: "done" },
    { x: 356, y: 272, state: "done" },
    { x: 460, y: 296, state: "now" },
    { x: 566, y: 274, state: "next" },
    { x: 672, y: 296, state: "next" },
  ]
  return (
    <svg className="s-room" viewBox="0 0 860 330" aria-hidden>
      <defs>
        <linearGradient id="s-wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff6ea" />
          <stop offset="100%" stopColor="#fdecd9" />
        </linearGradient>
        <linearGradient id="s-floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f3dfc6" />
          <stop offset="100%" stopColor="#e9cfae" />
        </linearGradient>
        <linearGradient id="s-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#cfeaff" />
          <stop offset="100%" stopColor="#eaf7ff" />
        </linearGradient>
      </defs>

      {/* 墙与地板 */}
      <rect width="860" height="330" fill="url(#s-wall)" />
      <rect y="252" width="860" height="78" fill="url(#s-floor)" />
      <path d="M0 252 H860" stroke="#e2c8a6" strokeWidth="2" />
      {[286, 316].map((y) => (
        <path key={y} d={`M0 ${y} H860`} stroke="#e6cfb0" strokeWidth="1" opacity="0.7" />
      ))}

      {/* 墙上的隔板：一本绘本、一盆小植物 —— 空墙会让场景显得没住人 */}
      <g>
        <rect x="424" y="104" width="128" height="7" rx="3" fill="#d9b48c" />
        <rect x="436" y="76" width="13" height="28" rx="3" fill="#f0a4a4" />
        <rect x="452" y="80" width="11" height="24" rx="3" fill="#a9d6c8" />
        <rect x="466" y="84" width="9" height="20" rx="2" fill="#f6d39a" />
        <g transform="translate(508 58)">
          <path d="M6 46 h18 l-3 -18 h-12 Z" fill="#e8b98d" />
          <path d="M15 28 q-10 -12 -1 -22 q10 8 1 22" fill="#7ed0b0" />
          <path d="M15 28 q12 -10 16 -22 q-14 2 -16 22" fill="#8fdcc0" />
        </g>
      </g>

      {/* 相框：里面是一只猫 */ }
      <g>
        <rect x="206" y="66" width="66" height="78" rx="8" fill="#fffdf8" stroke="#e7cfb0" strokeWidth="4" />
        <circle cx="239" cy="98" r="15" fill="#f6cfa6" />
        <path d="M228 90 l4 -8 l5 6 Z" fill="#f6cfa6" />
        <path d="M250 90 l-4 -8 l-5 6 Z" fill="#f6cfa6" />
        <circle cx="234" cy="97" r="1.8" fill="#5b3f2a" />
        <circle cx="245" cy="97" r="1.8" fill="#5b3f2a" />
        <path d="M236 105 q3 3 6 0" stroke="#5b3f2a" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      </g>

      {/* 窗 */}
      <g>
        <rect x="640" y="42" width="176" height="132" rx="12" fill="#fffdf8" stroke="#e7cfb0" strokeWidth="4" />
        <rect x="652" y="54" width="152" height="108" rx="7" fill="url(#s-sky)" />
        <circle cx="700" cy="82" r="14" fill="#ffe08a" />
        <ellipse cx="748" cy="96" rx="26" ry="10" fill="#fff" opacity="0.95" />
        <ellipse cx="764" cy="90" rx="16" ry="8" fill="#fff" opacity="0.95" />
        <path d="M728 54 V162" stroke="#e7cfb0" strokeWidth="3" />
        <path d="M652 108 H804" stroke="#e7cfb0" strokeWidth="3" />
      </g>

      {/* 猫爬架 */}
      <g>
        <rect x="70" y="120" width="16" height="132" rx="6" fill="#d9b48c" />
        <rect x="34" y="112" width="88" height="16" rx="7" fill="#c79a6d" />
        <rect x="24" y="182" width="110" height="14" rx="7" fill="#c79a6d" />
        <ellipse cx="78" cy="252" rx="46" ry="10" fill="#e3c9a8" />
        {/* 挂着的小玩具 */}
        <path d="M118 128 q20 14 4 30" stroke="#e6b7a1" strokeWidth="3" fill="none" />
        <circle cx="123" cy="160" r="7" fill="#f2913f" />
      </g>

      {/* 猫窝 */}
      <g>
        <ellipse cx="392" cy="258" rx="104" ry="26" fill="#f7d9c0" />
        <ellipse cx="392" cy="250" rx="96" ry="22" fill="#fde6d3" />
        <path d="M296 250 q96 -46 192 0" stroke="#f0c4a5" strokeWidth="3" fill="none" />
      </g>

      {/* 猫碗 + 小鱼干 */}
      <g>
        <ellipse cx="742" cy="284" rx="46" ry="14" fill="#ffd9b0" />
        <ellipse cx="742" cy="278" rx="42" ry="11" fill="#ffe9cf" />
        <g transform="translate(722 272)">
          <path d="M0 8 q10 -12 22 -2 q-4 10 -22 2 Z" fill="#8fc7d9" />
          <path d="M22 6 l7 -5 v12 l-7 -5 Z" fill="#6fb2c7" />
        </g>
        <g transform="translate(752 273)">
          <path d="M0 7 q9 -10 19 -2 q-3 9 -19 2 Z" fill="#8fc7d9" />
          <path d="M19 5 l6 -4 v10 l-6 -4 Z" fill="#6fb2c7" />
        </g>
      </g>

      {/* 地上的爪印路径 */}
      {paws.map((p, i) => (
        <g
          key={i}
          transform={`translate(${p.x} ${p.y}) rotate(${i % 2 ? 12 : -12}) scale(0.9)`}
          className={`s-room-paw ${p.state}`}
        >
          <ellipse cx="0" cy="4" rx="7" ry="6" fill="currentColor" />
          <circle cx="-8" cy="-3" r="3" fill="currentColor" />
          <circle cx="-3" cy="-6.5" r="3" fill="currentColor" />
          <circle cx="3" cy="-6.5" r="3" fill="currentColor" />
          <circle cx="8" cy="-3" r="3" fill="currentColor" />
        </g>
      ))}
    </svg>
  )
}

export function ScreenS() {
  return (
    <div className="s-shell">
      {/* 左：喵窝导航 */}
      <aside className="s-side">
        <div className="s-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>

        <nav className="s-nav">
          {[
            { icon: PawPrint, label: "我的喵窝", on: true },
            { icon: BookOpen, label: "我的课" },
            { icon: BookMarked, label: "错题本" },
            { icon: Cat, label: "猫图鉴" },
            { icon: Store, label: "罐头铺" },
            { icon: Crown, label: "会员" },
          ].map(({ icon: Icon, label, on }) => (
            <a key={label} className={on ? "on" : ""}>
              <Icon size={16} strokeWidth={1.9} />
              {label}
            </a>
          ))}
        </nav>

        {/* 猫的成长阶段：比 Lv.7 更像"养猫" */}
        <div className="s-cat">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
          <div>
            <b>橘子</b>
            <span>Lv.7 · 会听短句的猫</span>
          </div>
          <div className="s-cat-bar">
            <i style={{ width: "62%" }} />
          </div>
          <em>再喂 3 句，升到 Lv.8「能听懂故事」</em>
        </div>
      </aside>

      {/* 中：喵窝 */}
      <main className="s-main">
        <header className="s-head">
          <div>
            <h1>欢迎回喵窝</h1>
            <p>今天第 {DATA.streak} 天。喂饱橘子只要 3 句 —— 练完它就会更黏你。</p>
          </div>
          <div className="s-chips">
            <span className="s-chip s-chip-fish">
              <Fish size={13} /> {DATA.coins}
            </span>
            <span className="s-chip s-chip-star">
              <Sparkles size={13} /> {DATA.streak}
            </span>
          </div>
        </header>

        {/* 场景画布：整页的主角 */}
        <section className="s-room-card">
          <CatRoom />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="s-room-cat" src="/mimi/mimi-awake.webp" alt="" aria-hidden />
          <div className="s-bubble">
            {/* 手机上场景被压扁，猫放在气泡里才看得清（桌面端隐藏这一只） */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="s-bubble-cat" src="/mimi/mimi-awake.webp" alt="" aria-hidden />
            <b>再喂我 3 句吧！</b>
            <span>今天已经吃下 {DATA.todaySentences} 句啦</span>
            <button className="s-btn">去喂橘子 →</button>
          </div>
          <span className="s-room-tag">橘子的小窝 · 第 3 天</span>
        </section>

        {/* 今日 + 课程 */}
        <div className="s-cols">
          <section className="s-card">
            <div className="s-card-head">
              <h2>今天喂橘子</h2>
              <span>3 件 · 12 分钟</span>
            </div>
            {[
              ["拼一句 · 起床与清晨", "4 分钟", "🐟 2", true],
              ["跟读 · 台词语调", "3 分钟", "🐟 2", false],
              ["听写 · 今天的一句", "5 分钟", "🐟 3", false],
            ].map(([t, m, f, done]) => (
              <button key={String(t)} className={`s-task ${done ? "done" : ""}`}>
                <i aria-hidden>{done ? "✓" : ""}</i>
                <b>{t}</b>
                <span className="s-task-m">{m}</span>
                <span className="s-task-f">{f}</span>
              </button>
            ))}
          </section>

          <section className="s-card">
            <div className="s-card-head">
              <h2>橘子的课</h2>
              <span>3 门</span>
            </div>
            {[
              ["牛津树 3 · 起床与清晨", 6, 12, "分级阅读"],
              ["人教版三上 · Unit 4", 3, 12, "教材同步"],
              ["趣学音标 · 元音", 9, 20, "专项"],
            ].map(([name, s, t, tag]) => (
              <div key={String(name)} className="s-course">
                <div className="s-course-txt">
                  <b>{name}</b>
                  <em>{tag}</em>
                </div>
                <div className="s-course-track">
                  <i style={{ width: `${(Number(s) / Number(t)) * 100}%` }} />
                </div>
                <span className="s-course-num">
                  {s}/{t}
                </span>
              </div>
            ))}
          </section>
        </div>
      </main>

      {/* 右：状态 / 图鉴 */}
      <aside className="s-rail">
        <section className="s-rail-card">
          <h3>
            <PawPrint size={14} /> 今天的爪印
          </h3>
          <div className="s-paws">
            {Array.from({ length: 5 }).map((_, i) => (
              <Paw key={i} size={26} filled={i < 4} />
            ))}
          </div>
          <p className="s-rail-note">
            还差 {DATA.goal - DATA.todaySentences} 句，凑满第 5 个爪印
          </p>
        </section>

        <section className="s-rail-card">
          <h3>这周的爪印</h3>
          <div className="s-week">
            {["一", "二", "三", "四", "五", "六", "日"].map((d, i) => (
              <div key={d} className={`s-day ${i < 5 ? "on" : ""} ${i === 5 ? "today" : ""}`}>
                <Paw size={20} filled={i < 5} />
                <span>{d}</span>
              </div>
            ))}
          </div>
          <p className="s-rail-note">连续 {DATA.streak} 天 · 再 3 天解锁新猫色</p>
        </section>

        <section className="s-rail-card s-collection">
          <h3>
            <Cat size={14} /> 猫图鉴
          </h3>
          <div className="s-cats">
            {[
              ["/avatars/cat-1.png", true],
              ["/avatars/cat-5.png", true],
              ["/avatars/cat-8.png", true],
              ["/avatars/cat-3.png", false],
            ].map(([src, on], i) => (
              <div key={i} className={on ? "s-col on" : "s-col"}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={String(src)} alt="" aria-hidden />
              </div>
            ))}
          </div>
          <p className="s-rail-note">3 / 12 只 · 练满一周随机解锁一只</p>
        </section>

        <section className="s-rail-card s-rail-tip">
          <span aria-hidden>🐾</span>
          <p>橘子说：卡住的那句先跳过，回头它会自己回来找你。</p>
        </section>
      </aside>
    </div>
  )
}
