"use client"

/**
 * N · 成长岛（PC 三栏 · 养成）
 *
 * 为什么要做三栏：这是**桌面学习网站**最标准的骨架（Duolingo / ClassDojo /
 * 学而思 PC 都是这个结构）。手机只能做单列，PC 有大片横向空间，正确用法是
 * 「左导航 + 中间做一件事 + 右侧随时能扫一眼」，而不是把单列拉宽。
 *
 * 和 J（成长树）的关系：J 是单栏竖排，适合平板；N 把同一个"养成"想法搬到
 * 三栏里 —— 中间是一整块**岛屿画布**（树、猫、三个待办气泡），右侧常驻
 * 今日任务 / 连续天数 / 排行榜，练到一半抬头就能看见"还差什么"。
 *
 * 视觉：天空蓝到草绿的渐变画布 + 云朵，其他区域仍是白色卡片，避免整页花掉。
 */

import { BookOpen, BookMarked, Crown, Flame, GraduationCap, Home, Library, Sparkles, Star, Trophy } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-n.css"

const NAV = [
  { icon: Home, label: "我的小岛", on: true },
  { icon: BookOpen, label: "我的课程" },
  { icon: GraduationCap, label: "教材同步" },
  { icon: BookMarked, label: "错题本" },
  { icon: Library, label: "知识库" },
  { icon: Sparkles, label: "趣学音标" },
  { icon: Crown, label: "会员" },
]

/** 岛屿画布：天空、云、草地、树、猫。纯装饰，不进无障碍树 */
function Island() {
  return (
    <svg className="n-island" viewBox="0 0 760 300" aria-hidden>
      <defs>
        <linearGradient id="n-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#e8f6ff" />
          <stop offset="62%" stopColor="#f4fdf3" />
          <stop offset="100%" stopColor="#eaf8e6" />
        </linearGradient>
        <linearGradient id="n-hill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a8e6a3" />
          <stop offset="100%" stopColor="#6fce74" />
        </linearGradient>
        <radialGradient id="n-leaf" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0%" stopColor="#9cecb0" />
          <stop offset="100%" stopColor="#43b06a" />
        </radialGradient>
      </defs>

      <rect width="760" height="300" rx="22" fill="url(#n-sky)" />
      {/* 云 */}
      <g fill="#fff" opacity="0.9">
        <ellipse cx="120" cy="52" rx="42" ry="16" />
        <ellipse cx="152" cy="46" rx="28" ry="13" />
        <ellipse cx="636" cy="42" rx="38" ry="14" />
        <ellipse cx="668" cy="36" rx="24" ry="11" />
      </g>
      {/* 远山 */}
      <path d="M0 210 C120 160 210 200 300 186 C400 170 470 205 560 184 C650 163 700 190 760 176 L760 300 L0 300 Z" fill="#d6f2d2" />
      <path d="M0 236 C130 200 230 232 340 218 C450 204 560 236 760 214 L760 300 L0 300 Z" fill="url(#n-hill)" />
      {/* 树 */}
      <path d="M418 250 C416 220 414 200 412 180" stroke="#9a663c" strokeWidth="12" strokeLinecap="round" fill="none" />
      <path d="M413 200 C396 190 384 182 372 176" stroke="#9a663c" strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M413 192 C430 182 442 176 454 170" stroke="#9a663c" strokeWidth="7" strokeLinecap="round" fill="none" />
      <circle cx="382" cy="146" r="52" fill="url(#n-leaf)" />
      <circle cx="466" cy="140" r="46" fill="url(#n-leaf)" />
      <circle cx="424" cy="120" r="44" fill="url(#n-leaf)" />
      {/* 果实 */}
      {[[392, 126], [452, 112], [470, 158], [408, 168], [434, 142]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="9" fill="#ff9f43" stroke="#ef7d10" strokeWidth="2" />
      ))}
      <circle cx="486" cy="176" r="8" fill="#fff" stroke="#ffb877" strokeWidth="2" strokeDasharray="4 3" />
      {/* 小旗：这一关的终点 */}
      <g>
        <line x1="590" y1="250" x2="590" y2="190" stroke="#8a6a4a" strokeWidth="4" />
        <path d="M590 192 L626 202 L590 212 Z" fill="#ff8a3d" />
      </g>
      {/* 光斑 */}
      <circle cx="676" cy="240" r="26" fill="#fff" opacity="0.35" />
    </svg>
  )
}

export function ScreenN() {
  return (
    <div className="n-shell">
      <aside className="n-side">
        <div className="n-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="n-nav">
          {NAV.map(({ icon: Icon, label, on }) => (
            <a key={label} className={on ? "on" : ""}>
              <Icon size={16} strokeWidth={1.9} />
              {label}
            </a>
          ))}
        </nav>
        <div className="n-kid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/avatars/cat-3.png" alt="" aria-hidden />
          <div>
            <b>{DATA.kid}</b>
            <span>三年级 · Lv.{DATA.level}</span>
          </div>
        </div>
      </aside>

      <main className="n-main">
        <header className="n-head">
          <div>
            <h1>欢迎回到你的小岛</h1>
            <p>
              今天是第 {DATA.streak} 天。练完 3 句，岛上就会多一颗果实。
            </p>
          </div>
          <div className="n-head-chips">
            <span className="n-chip n-chip-star">
              <Star size={13} fill="currentColor" /> 128
            </span>
            <span className="n-chip n-chip-coin">
              <Flame size={13} /> {DATA.coins}
            </span>
          </div>
        </header>

        {/* 岛屿画布：中间那块"看得见成长"的地方 */}
        <section className="n-canvas">
          <Island />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="n-cat" src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
          <div className="n-bubble">
            <b>再练 3 句，果实就熟了</b>
            <span>今天已经练了 {DATA.todaySentences} 句</span>
            <button className="n-btn">继续在岛上练 →</button>
          </div>
          <span className="n-canvas-tag">我的小岛 · 第 3 片草地</span>
        </section>

        <div className="n-cols">
          <section className="n-card">
            <div className="n-card-head">
              <h2>今天在岛上做的事</h2>
              <span>3 件</span>
            </div>
            {[
              ["拼一句 · 起床与清晨", "4 分钟", "2 ⭐", true],
              ["跟读 · 台词语调", "3 分钟", "2 ⭐", false],
              ["听写 · 今天的一句", "5 分钟", "3 ⭐", false],
            ].map(([t, m, s, done]) => (
              <button key={String(t)} className={`n-task ${done ? "done" : ""}`}>
                <i aria-hidden>{done ? "✓" : ""}</i>
                <b>{t}</b>
                <span className="n-task-m">{m}</span>
                <span className="n-task-s">{s}</span>
              </button>
            ))}
          </section>

          <section className="n-card">
            <div className="n-card-head">
              <h2>我的课程</h2>
              <span>3 门</span>
            </div>
            {[
              ["牛津树 3 · 起床与清晨", 6, 12, "分级阅读"],
              ["人教版三上 · Unit 4", 3, 12, "教材同步"],
              ["趣学音标 · 元音", 9, 20, "专项"],
            ].map(([name, s, t, tag]) => (
              <div key={String(name)} className="n-course">
                <div>
                  <b>{name}</b>
                  <em>{tag}</em>
                </div>
                <div className="n-course-track">
                  <i style={{ width: `${(Number(s) / Number(t)) * 100}%` }} />
                </div>
                <span>
                  {s}/{t}
                </span>
              </div>
            ))}
          </section>
        </div>
      </main>

      {/* 右栏：随时能扫一眼的三块（PC 三栏的价值就在这里） */}
      <aside className="n-rail">
        <section className="n-rail-card">
          <h3>今日任务</h3>
          <div className="n-goal">
            <b>
              {DATA.todaySentences}
              <em>/{DATA.goal} 句</em>
            </b>
            <div className="n-bar">
              <i style={{ width: `${(DATA.todaySentences / DATA.goal) * 100}%` }} />
            </div>
            <p>还差 2 句</p>
          </div>
          <ul className="n-check">
            <li className="on">练完今天的 20 句</li>
            <li>复习 3 句错题</li>
            <li>和猫老师读一句</li>
          </ul>
        </section>

        <section className="n-rail-card">
          <h3>这周</h3>
          <div className="n-days">
            {["一", "二", "三", "四", "五", "六", "日"].map((d, i) => (
              <div key={d} className={`n-day ${i < 5 ? "on" : ""} ${i === 5 ? "today" : ""}`}>
                <i aria-hidden />
                <span>{d}</span>
              </div>
            ))}
          </div>
          <p className="n-rail-note">连续 {DATA.streak} 天，再 3 天有徽章</p>
        </section>

        <section className="n-rail-card n-rank">
          <h3>
            <Trophy size={14} /> 班级小榜
          </h3>
          {[
            ["1", "小宇", 1280, "🥇"],
            ["2", "朵朵", 1140, "🥈"],
            ["3", "乐乐", 980, "🥉"],
          ].map(([no, name, score, medal], i) => (
            <div key={String(name)} className={`n-rank-row ${i === 1 ? "me" : ""}`}>
              <span className="n-rank-no">{no}</span>
              <b>{name}</b>
              <em>{score}</em>
              <span className="n-medal" aria-hidden>
                {medal}
              </span>
            </div>
          ))}
          <p className="n-rail-note">只和同班同学比，不公开排名</p>
        </section>
      </aside>
    </div>
  )
}
