"use client"

/**
 * F · 小班课（Tutor）
 *
 * 给谁：把孩子当"在上一门课"看的妈妈。她们的判断标准是「有没有人管」——
 * 有老师、有课表、有作业、有批改，比"数据仪表盘"更让她们安心。
 *
 * 设计取向：
 *   · 产品被包装成一个**班级**：侧边栏是"我的班级"（课程表 / 作业本 / 成绩单），
 *     底部常驻"猫老师"卡片；
 *   · 首屏是一张**今日课表**（三节课，各 5 分钟，带状态），而不是进度环；
 *   · 一张手写便签式的**老师评语** —— 这一套的情绪价值全在这张便签上，
 *     语气必须是"老师跟家长说话"，不是系统通知；
 *   · 配色用天蓝 + 鹅黄（小学教室的墙面感），圆角偏小、有边框，像纸质课表。
 */

import { BookMarked, BookOpen, CalendarDays, ClipboardList, Crown, FileText, Library } from "lucide-react"
import { D as DATA } from "./primitives"
import "./v-f.css"

const CLASSES = [
  { time: "08:30", name: "听写 · 起床与清晨", state: "done", stateText: "已完成 12 句" },
  { time: "现在", name: "拼读 · 音标 /θ/ /ð/", state: "now", stateText: "等你上课" },
  { time: "明天", name: "跟读 · 台词语调", state: "next", stateText: "未开始" },
]

const HOMEWORK = [
  { name: "Unit 4 · 单词抄写", progress: "8 / 12", late: false },
  { name: "错题重做 · 时态 7 句", progress: "0 / 7", late: true },
]

const NAV = [
  { icon: CalendarDays, label: "课程表", on: true },
  { icon: BookOpen, label: "我的课程" },
  { icon: ClipboardList, label: "作业本", badge: "2" },
  { icon: FileText, label: "成绩单" },
  { icon: BookMarked, label: "错题本" },
  { icon: Library, label: "知识库" },
  { icon: Crown, label: "会员中心" },
]

export function ScreenF() {
  return (
    <div className="f-shell">
      <aside className="f-side">
        <div className="f-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/icon.png" alt="" aria-hidden />
          <span>喵学社</span>
        </div>

        <p className="f-class-name">三年级 · 朵朵的班</p>

        <nav className="f-nav">
          {NAV.map(({ icon: Icon, label, on, badge }) => (
            <a key={label} className={on ? "on" : ""}>
              <Icon size={16} strokeWidth={1.8} />
              {label}
              {badge && <em>{badge}</em>}
            </a>
          ))}
        </nav>

        {/* 猫老师：常驻在侧边栏底部，是这一套的"人味儿"来源 */}
        <div className="f-teacher">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mimi/mimi-awake-static.png" alt="" aria-hidden />
          <div>
            <b>猫老师</b>
            <span>带这个班 46 天</span>
          </div>
        </div>
      </aside>

      <main className="f-main">
        <header className="f-head">
          <div>
            <h1>今天的课表</h1>
            <p>11 月 14 日 周五 · 共 3 节，全部上完约 15 分钟</p>
          </div>
          <span className="f-badge">第 46 周</span>
        </header>

        <section className="f-schedule">
          {CLASSES.map((c) => (
            <div key={c.name} className={`f-class ${c.state}`}>
              <span className="f-time">{c.time}</span>
              <div className="f-class-main">
                <b>{c.name}</b>
                <em>{c.stateText}</em>
              </div>
              {c.state === "done" ? (
                <span className="f-done">✓ 完成</span>
              ) : c.state === "now" ? (
                <button className="f-go">上课</button>
              ) : (
                <span className="f-lock">未开始</span>
              )}
            </div>
          ))}
        </section>

        <div className="f-row">
          {/* 老师评语：便签 + 手写感倾斜，唯一用鹅黄的地方 */}
          <section className="f-note">
            <span className="f-note-pin" aria-hidden />
            <p>
              朵朵这两天时态明显稳了。昨天那句 “I left my keys at the office” 一次就写对，
              说明她开始自己留意过去了 —— 这是这周最值钱的一步。
            </p>
            <p className="f-note-sign">
              猫老师 · 今天 08:20
              <span>语音留言 0:42</span>
            </p>
          </section>

          <section className="f-hw">
            <h2>作业本</h2>
            {HOMEWORK.map((h) => (
              <div key={h.name} className="f-hw-row">
                <div>
                  <b>{h.name}</b>
                  <em>{h.progress}</em>
                </div>
                <span className={h.late ? "f-late" : "f-ok"}>
                  {h.late ? "已过期" : "进行中"}
                </span>
              </div>
            ))}
            <a className="f-hw-more">看全部作业 →</a>
          </section>
        </div>

        <div className="f-row">
          <section className="f-report">
            <h2>这周的成绩单</h2>
            <div className="f-report-grid">
              <div>
                <b>{DATA.accuracy}%</b>
                <span>正确率</span>
              </div>
              <div>
                <b>{DATA.weekMinutes}</b>
                <span>分钟</span>
              </div>
              <div>
                <b>{DATA.streak}</b>
                <span>连续天数</span>
              </div>
              <div>
                <b>{DATA.mistakes}</b>
                <span>错题待订正</span>
              </div>
            </div>
            <p className="f-comment">
              老师建议：先把 7 句时态错题订正掉，再上明天的跟读课 —— 这两件是同一类问题。
            </p>
          </section>

          <section className="f-feed">
            <h2>班级小报</h2>
            <ul>
              <li>
                <b>朵朵</b> 完成了第 12 天连续打卡
                <span>2 小时前</span>
              </li>
              <li>
                本周全班平均练了 <b>96 分钟</b>，朵朵多练了 46 分钟
                <span>昨天</span>
              </li>
              <li>
                新上架：<b>牛津树 4 · 海边的一天</b>
                <span>周三</span>
              </li>
            </ul>
          </section>
        </div>
      </main>
    </div>
  )
}
