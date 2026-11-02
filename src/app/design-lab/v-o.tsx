"use client"

/**
 * O · 成长路径（PC 纵向关卡）
 *
 * 参考：Duolingo Web 的路径页、Prodigy 的地图 —— PC 上最典型的"路径"呈现：
 * 中间一条**纵向**节点流（左右交错），右侧常驻成就与奖励。手机做纵向路径
 * 也能做，但只有 PC 才有空间把"下一个节点 + 右侧奖励"同时摆在眼前。
 *
 * 和 C（闯关式，横向 5 个节点）的区别：C 只是把"当前关卡"画成一条横条；
 * O 是一整条**连续的路径**，能看到已经走过的和接下来要走的十几关。
 */

import { BookOpen, Check, Flame, Gift, Lock, Star, Trophy } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-o.css"

const PATH = [
  { id: 9, title: "第 9 关 · 我渴了", state: "done", stars: 3 },
  { id: 10, title: "第 10 关 · 几点了", state: "done", stars: 3 },
  { id: 11, title: "第 11 关 · 天气怎么样", state: "done", stars: 2 },
  { id: 12, title: "第 12 关 · 起床与清晨", state: "now", stars: 0 },
  { id: 13, title: "第 13 关 · 我喜欢动物", state: "next", stars: 0 },
  { id: 14, title: "第 14 关 · 在教室里", state: "lock", stars: 0 },
  { id: 15, title: "第 15 关 · 我的家人", state: "lock", stars: 0 },
]

export function ScreenO() {
  return (
    <div className="o-shell">
      <aside className="o-side">
        <div className="o-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="o-nav">
          {[
            ["学习路径", true],
            ["我的课程", false],
            ["错题本", false],
            ["单词本", false],
            ["成长记录", false],
          ].map(([label, on]) => (
            <a key={String(label)} className={on ? "on" : ""}>
              {label}
            </a>
          ))}
        </nav>
        <div className="o-side-foot">
          <span>三年级 · 牛津树路线</span>
          <b>12 / 40 关</b>
        </div>
      </aside>

      <main className="o-main">
        <header className="o-head">
          <div>
            <h1>我的学习路径</h1>
            <p>牛津树 3 · 40 关，已通关 12 关</p>
          </div>
          <div className="o-head-right">
            <span className="o-chip">
              <Star size={13} fill="currentColor" /> 128
            </span>
            <span className="o-chip o-chip-flame">
              <Flame size={13} /> {DATA.streak}
            </span>
          </div>
        </header>

        {/*
          纵向路径：三列网格（1fr / 64px 球 / 1fr），卡片按奇偶放进左右列。
          第一版用 flex + row-reverse + left:50% 让球居中，结果 right 行的球
          被推到容器外面、跑进右侧栏（截图里能看到两个圆球浮在右栏上）——
          网格布局没有这个坑。
        */}
        <section className="o-path">
          <div className="o-path-line" aria-hidden />
          {PATH.map((n) => {
            const side = n.id % 2 ? "left" : "right"
            const card = (
              <div className="o-node-card">
                <b>{n.title}</b>
                {n.state === "done" && (
                  <span className="o-stars">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <Star
                        key={i}
                        size={11}
                        className={i < n.stars ? "on" : ""}
                        fill={i < n.stars ? "currentColor" : "none"}
                      />
                    ))}
                  </span>
                )}
                {n.state === "now" && <span className="o-now">现在这一关 · 还差 3 句</span>}
                {n.state === "next" && <span className="o-next">下一关 · 通关第 12 关后解锁</span>}
                {n.state === "lock" && <span className="o-lock">做完前一关才能来</span>}
              </div>
            )
            return (
              <div key={n.id} className={`o-node o-node-${n.state} ${side}`}>
                <div className="o-slot o-slot-left">{side === "left" && card}</div>
                <div className="o-slot o-slot-mid">
                  <div className="o-ball">
                    {n.state === "done" ? (
                      <Check size={22} strokeWidth={3} />
                    ) : n.state === "lock" ? (
                      <Lock size={18} />
                    ) : (
                      n.id
                    )}
                  </div>
                  {n.state === "now" && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="o-cat" src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
                  )}
                </div>
                <div className="o-slot o-slot-right">{side === "right" && card}</div>
              </div>
            )
          })}
        </section>
      </main>

      {/* 右栏：奖励与成就常驻 */}
      <aside className="o-rail">
        <section className="o-rail-card o-rail-goal">
          <h3>本周目标</h3>
          <b>4 / 6 关</b>
          <div className="o-bar">
            <i style={{ width: "66%" }} />
          </div>
          <p>再通 2 关，周末解锁「宝箱」</p>
        </section>

        <section className="o-rail-card">
          <h3>
            <Gift size={14} /> 下一份奖励
          </h3>
          <div className="o-gift">
            <span className="o-gift-ico" aria-hidden>
              🎁
            </span>
            <div>
              <b>动漫头像框</b>
              <span>还差 1 关</span>
            </div>
          </div>
        </section>

        <section className="o-rail-card">
          <h3>
            <Trophy size={14} /> 通关记录
          </h3>
          {[
            ["第 12 关 · 起床与清晨", "进行中"],
            ["第 11 关 · 天气怎么样", "2 天前"],
            ["第 10 关 · 几点了", "3 天前"],
          ].map(([t, s], i) => (
            <div key={String(t)} className={`o-rec ${i === 0 ? "now" : ""}`}>
              <span>{t}</span>
              <em>{s}</em>
            </div>
          ))}
        </section>

        <section className="o-rail-card o-rail-tip">
          <BookOpen size={14} />
          <p>卡住的时候，点节点上的「换一种练法」—— 同一句话可以听写、拼图、精讲、跟读。</p>
        </section>
      </aside>
    </div>
  )
}
