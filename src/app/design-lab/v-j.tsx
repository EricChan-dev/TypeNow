"use client"

/**
 * J · 成长树（养成系）
 *
 * 参考方向：小猴启蒙 / 洪恩 的"养成 + 成长"叙事 —— 练习不是为了刷分，
 * 而是为了把自己的小树养大。对家长来说，这比"正确率 86%"更像"成长"；
 * 对孩子来说，它比任何数字都值得每天回来看一眼。
 *
 * 关键取舍：
 *   · 首屏不放数字排名，放**一棵会长的树**：每完成一关长一颗果实；
 *   · 今天还差 3 句，就说"再浇 3 次水"，不说"还差 3 句"——同一件事，两种语言；
 *   · 奖励做成"果实兑换"（贴纸/头像框），不做抽奖，避免赌博感。
 */

import { Bar, D as DATA } from "./primitives"
import "./v-j.css"

/** 成长树：纯 SVG 画，果实位置写死（设计稿不需要算法） */
function Tree() {
  const fruits = [
    { x: 92, y: 62, r: 13, ripe: true },
    { x: 168, y: 48, r: 12, ripe: true },
    { x: 214, y: 78, r: 12, ripe: true },
    { x: 132, y: 92, r: 12, ripe: true },
    { x: 62, y: 96, r: 11, ripe: true },
    { x: 186, y: 118, r: 10, ripe: false },
  ]
  return (
    <svg className="j-tree" viewBox="0 0 280 210" aria-hidden>
      <defs>
        <linearGradient id="j-trunk" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#a9713f" />
          <stop offset="100%" stopColor="#8a5a30" />
        </linearGradient>
        <radialGradient id="j-leaf" cx="0.35" cy="0.3" r="0.85">
          <stop offset="0%" stopColor="#8fe0a6" />
          <stop offset="100%" stopColor="#3fae68" />
        </radialGradient>
      </defs>
      {/* 土坡 */}
      <ellipse cx="140" cy="196" rx="118" ry="12" fill="#dff3e0" />
      {/* 树干 + 枝 */}
      <path d="M134 196 C132 160 128 140 126 116" stroke="url(#j-trunk)" strokeWidth="11" fill="none" strokeLinecap="round" />
      <path d="M126 132 C110 120 96 112 82 104" stroke="url(#j-trunk)" strokeWidth="6" fill="none" strokeLinecap="round" />
      <path d="M126 122 C146 112 160 104 174 96" stroke="url(#j-trunk)" strokeWidth="5.5" fill="none" strokeLinecap="round" />
      <path d="M127 108 C127 92 128 84 130 74" stroke="url(#j-trunk)" strokeWidth="5" fill="none" strokeLinecap="round" />
      {/* 三团树冠 */}
      <circle cx="96" cy="76" r="46" fill="url(#j-leaf)" />
      <circle cx="176" cy="70" r="42" fill="url(#j-leaf)" />
      <circle cx="136" cy="56" r="38" fill="url(#j-leaf)" />
      {/* 果实 */}
      {fruits.map((f, i) => (
        <g key={i} className={f.ripe ? "j-fruit" : "j-fruit growing"}>
          <circle cx={f.x} cy={f.y} r={f.r} fill={f.ripe ? "#ff9f43" : "#fff"} stroke={f.ripe ? "#f07d16" : "#ffb877"} strokeWidth="2.5" strokeDasharray={f.ripe ? undefined : "4 3"} />
          {f.ripe && <path d={`M${f.x} ${f.y - f.r + 1} q2 -5 5 -6`} stroke="#3fae68" strokeWidth="2" fill="none" strokeLinecap="round" />}
        </g>
      ))}
    </svg>
  )
}

export function ScreenJ() {
  const weeks = [
    { w: "第 1 周", h: 34 },
    { w: "第 2 周", h: 52 },
    { w: "第 3 周", h: 61 },
    { w: "这周", h: 78 },
  ]
  return (
    <div className="j-shell">
      <aside className="j-side">
        <div className="j-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="j-nav">
          {["我的小树", "今日练习", "课程", "错题本", "单词本", "果实兑换", "成长记录"].map((t, i) => (
            <a key={t} className={i === 0 ? "on" : ""}>
              {t}
            </a>
          ))}
        </nav>
        <div className="j-kid">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/avatars/cat-5.png" alt="" aria-hidden />
          <div>
            <b>{DATA.kid}的小树</b>
            <span>已经养了 {DATA.streak} 天</span>
          </div>
        </div>
      </aside>

      <main className="j-main">
        <header className="j-head">
          <div>
            <h1>今天也来浇浇水吧</h1>
            <p>练完这 3 句，你的小树就会长出第 6 颗果实</p>
          </div>
          <span className="j-streak">🌱 连续 {DATA.streak} 天</span>
        </header>

        {/* 成长树：首屏的主角 */}
        <section className="j-tree-card">
          <div className="j-tree-wrap">
            <Tree />
          </div>
          <div className="j-tree-info">
            <span className="j-kicker">我的小树 · 三年级</span>
            <h2>
              再浇 <em>{3}</em> 次水
              <br />
              就能结果啦
            </h2>
            <div className="j-water">
              <div className="j-water-top">
                <span>今天的水量</span>
                <b>
                  {DATA.todaySentences}/{DATA.goal}
                </b>
              </div>
              <Bar pct={(DATA.todaySentences / DATA.goal) * 100} />
            </div>
            <button className="j-btn">去浇水（练 3 句）</button>
          </div>
          {/* 浇水的猫：和树形成一个小场景，而不是一个孤零零的头像 */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="j-cat" src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
        </section>

        <div className="j-row">
          <section className="j-card">
            <h3>小树这一个月长了多少</h3>
            <div className="j-growth">
              {weeks.map((w) => (
                <div key={w.w} className="j-growth-col">
                  <i style={{ height: `${w.h}%` }} />
                  <span>{w.w}</span>
                </div>
              ))}
            </div>
            <p className="j-note">每次练习都会让树干变粗一点 —— 这周比上周多了 42 分钟。</p>
          </section>

          <section className="j-card">
            <h3>果实可以换什么</h3>
            <ul className="j-shop">
              {[
                ["🐟", "小鱼干贴纸", 4],
                ["🎀", "猫咪头像框", 6],
                ["📕", "小破书徽章", 8],
              ].map(([icon, name, cost]) => (
                <li key={String(name)}>
                  <span className="j-shop-ico" aria-hidden>
                    {icon}
                  </span>
                  <div>
                    <b>{name}</b>
                    <em>{cost} 颗果实</em>
                  </div>
                  <button className={Number(cost) <= 5 ? "j-shop-btn on" : "j-shop-btn"}>
                    {Number(cost) <= 5 ? "可以换" : "还差"}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <section className="j-card j-daily">
          <h3>今天的浇水清单</h3>
          {[
            ["练完 20 句", "已完成 18 句", true],
            ["复习 3 句错题", "巩固昨天的那几句", false],
            ["和猫老师读一句", "开口就算完成", false],
          ].map(([t, s, done]) => (
            <div key={String(t)} className={`j-task ${done ? "done" : ""}`}>
              <i aria-hidden>{done ? "✓" : ""}</i>
              <b>{t}</b>
              <span>{s}</span>
            </div>
          ))}
        </section>
      </main>
    </div>
  )
}
