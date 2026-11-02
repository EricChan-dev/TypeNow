"use client"

/**
 * K · 学习中心（课程为主）
 *
 * 参考方向：学而思 / 猿辅导 / 作业帮 的"我的学习"页 —— 家长最认这套结构：
 * 上面一张课程 banner，中间今日清单，下面课程进度 + 学情小结。
 * 它不花哨，但每一块都在回答家长的问题："在学什么、学到哪、学得怎么样"。
 *
 * 和 F（小班课）的区别：F 是"一节课一节课的课表 + 老师评语"，K 是
 * "一个学习中心"——课程货架 + 进度 + 学情，没有老师角色。
 */

import { BookOpen, BookMarked, BookText, ChevronRight, ClipboardList, GraduationCap, Home, Sparkles, TrendingUp } from "lucide-react"
import { Bar, D as DATA, Spark } from "./primitives"
import "./v-k.css"

const NAV = [
  { icon: Home, label: "首页" },
  { icon: BookOpen, label: "我的课程", on: true },
  { icon: GraduationCap, label: "教材同步" },
  { icon: ClipboardList, label: "今日任务" },
  { icon: BookMarked, label: "错题本" },
  { icon: BookText, label: "单词本" },
  { icon: TrendingUp, label: "学情报告" },
]

export function ScreenK() {
  return (
    <div className="k-shell">
      <aside className="k-side">
        <div className="k-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>
        <nav className="k-nav">
          {NAV.map(({ icon: Icon, label, on }) => (
            <a key={label} className={on ? "on" : ""}>
              <Icon size={16} strokeWidth={1.9} />
              {label}
            </a>
          ))}
        </nav>
        <div className="k-week-card">
          <span>本周已练</span>
          <b>{DATA.weekMinutes} 分钟</b>
          <p>比上周多 {DATA.weekDelta} 分钟</p>
        </div>
      </aside>

      <main className="k-main">
        {/* 课程 banner：教培产品的第一块永远是"你在上什么课" */}
        <section className="k-banner">
          <div className="k-banner-txt">
            <span className="k-tag">三年级 · 课本同步</span>
            <h1>人教版 三年级上册 · Unit 4</h1>
            <p>We love animals —— 本周目标：会说 8 种动物，会用 “I like …” 造句</p>
            <div className="k-banner-act">
              <button className="k-btn">继续上课</button>
              <span className="k-banner-prog">
                本单元 {DATA.course.step}/{DATA.course.total} 句
                <Bar pct={(DATA.course.step / DATA.course.total) * 100} />
              </span>
            </div>
          </div>
          <div className="k-banner-art" aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/mimi/mimi-awake-static.png" alt="" />
          </div>
        </section>

        <div className="k-row">
          {/* 今日清单 */}
          <section className="k-card k-today">
            <div className="k-card-head">
              <h2>今天的任务</h2>
              <span>2 / 4</span>
            </div>
            {[
              ["练完 Unit 4 · 12 句", "约 6 分钟", true],
              ["复习 7 句错题", "约 4 分钟", true],
              ["跟读 3 句（口语）", "约 3 分钟", false],
              ["背 8 个动物单词", "约 2 分钟", false],
            ].map(([t, s, done]) => (
              <div key={String(t)} className={`k-task ${done ? "done" : ""}`}>
                <i aria-hidden>{done ? "✓" : ""}</i>
                <b>{t}</b>
                <span>{s}</span>
                <ChevronRight size={14} className="k-arrow" />
              </div>
            ))}
          </section>

          {/* 学情小结 */}
          <section className="k-card k-stat">
            <div className="k-card-head">
              <h2>学情小结</h2>
              <span>本周</span>
            </div>
            <div className="k-stat-grid">
              <div>
                <b>{DATA.accuracy}%</b>
                <span>正确率</span>
              </div>
              <div>
                <b>{DATA.weekMinutes}</b>
                <span>分钟</span>
              </div>
              <div>
                <b>{DATA.totalSentences}</b>
                <span>累计句数</span>
              </div>
              <div>
                <b>{DATA.streak}</b>
                <span>连续天数</span>
              </div>
            </div>
            <Spark data={[22, 30, 26, 34, 28, 38, 26]} width={360} height={90} />
            <p className="k-advice">
              <b>给家长的建议：</b>这周错题集中在「过去时」，可以让孩子把 “I left my keys…” 这句多读两遍再听写。
            </p>
          </section>
        </div>

        {/* 课程进度：家长最认的"学到哪了" */}
        <section className="k-card">
          <div className="k-card-head">
            <h2>在学的课</h2>
            <span>3 门</span>
          </div>
          {[
            ["人教版 三年级上册", "Unit 4 · We love animals", 3, 12, "教材同步"],
            ["牛津树 3", "起床与清晨", 6, 12, "分级阅读"],
            ["趣学音标", "元音 /æ/ /e/ /ɪ/", 9, 20, "专项"],
          ].map(([name, unit, s, t, tag]) => (
            <div key={String(name)} className="k-course">
              <span className="k-course-ico" aria-hidden>
                <BookOpen size={16} />
              </span>
              <div>
                <b>{name}</b>
                <em>{unit}</em>
              </div>
              <span className="k-course-tag">{tag}</span>
              <Bar pct={(Number(s) / Number(t)) * 100} />
              <span className="k-course-num">
                {s}/{t}
              </span>
            </div>
          ))}
        </section>

        <section className="k-card k-tip">
          <Sparkles size={16} strokeWidth={2} />
          <p>
            明天可以试试「视频跟练」：一集小猪佩奇 3 分钟，看完再逐句跟读，孩子通常比纯文本更愿意开口。
          </p>
          <button className="k-btn-ghost">去看看</button>
        </section>
      </main>
    </div>
  )
}
