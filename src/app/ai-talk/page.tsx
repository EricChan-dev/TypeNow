import type { Metadata } from "next"
import Link from "next/link"
import { LEVELS, PERSONAS, PURPOSES, TOPICS } from "@/lib/ai-talk/catalog"
import "./launcher.css"

export const metadata: Metadata = {
  title: "AI 口语对练",
}

/**
 * 方案选择页。
 *
 * 六套方案共用同一套引擎（useAiTalk + /api/ai-talk/*），差别只在「怎么组织一轮对话」：
 * 聊天室靠滚动，剧场靠三幕，闯关靠关卡，电台靠耳朵，专注靠目标清单。
 * 放在同一个入口下，是想让用户在 30 秒内看懂差异，而不是读五段说明。
 */

const VARIANTS = [
  {
    href: "/ai-talk/chat",
    icon: "💬",
    name: "聊天室",
    sub: "像发微信一样对练",
    pitch:
      "消息一条条往下滚，每句英文都能点朗读、看翻译，AI 还会顺手给三个「你可以这么回」。最不容易出错的一套。",
    tags: ["零学习成本", "每句可朗读", "打字/回车发送"],
    flow: ["选助教和场景", "点「打招呼」", "接话，看建议句"],
  },
  {
    href: "/ai-talk/stage",
    icon: "🎬",
    name: "情景剧场",
    sub: "三幕剧情，你演对手戏",
    pitch:
      "整个屏幕就是场景：开场、交涉、收尾三幕推进，AI 的台词当成字幕浮在画面上，自动朗读。适合练「整段对话」而不是一句句蹦。",
    tags: ["沉浸全屏", "自动朗读", "幕次推进"],
    flow: ["进场景", "听 AI 开场", "接戏，剧情往前走"],
  },
  {
    href: "/ai-talk/quest",
    icon: "🎯",
    name: "任务闯关",
    sub: "一关一个任务，达成才翻卡",
    pitch:
      "每轮只给你一张任务卡（比如「点一杯不加糖的拿铁」），说对要点才算过关，进度条一格格亮起来。最有推进感，适合目标明确的人。",
    tags: ["任务卡", "过关判定", "进度条"],
    flow: ["看任务卡", "按要点说", "过关 → 下一关"],
  },
  {
    href: "/ai-talk/radio",
    icon: "🎧",
    name: "播客电台",
    sub: "先听后说，练耳朵",
    pitch:
      "屏幕只有一条字幕和一个波形，重点全在听。默认慢速朗读、逐词高亮，适合通勤时练听力，也适合怕看字的人。",
    tags: ["音频优先", "慢速", "逐词高亮"],
    flow: ["戴耳机", "听一句", "跟读一遍"],
  },
  {
    href: "/ai-talk/focus",
    icon: "📊",
    name: "专注分栏",
    sub: "左边目标，右边对话",
    pitch:
      "桌面端左右分栏：左边是本场要达成的三个目标，达成自动打勾；右边是对话。手机端目标折叠进抽屉。适合想「带着任务练」的人。",
    tags: ["双栏", "目标实时打勾", "桌面优先"],
    flow: ["看目标", "开口说", "目标亮起来"],
  },
  {
    href: "/ai-talk/voice",
    icon: "🎙",
    name: "语音对练",
    sub: "助教说完，话筒自动递给你",
    pitch:
      "一圈会呼吸的话筒，主视觉只回答一个问题：现在轮到谁。助教说完自动开听，你说完自动发出去，全程不用碰键盘。浏览器不支持语音识别时，底下有输入框兜底。",
    tags: ["自动开听", "实时字幕", "可完全免手"],
    flow: ["点开始", "助教开口", "你说完它接"],
  },
] as const

export default function AiTalkHomePage() {
  return (
    <div className="at-root att-home">
      {/*
        /ai-talk 在 /home 之外（沉浸式页面不进侧栏），所以自己留一条回首页的路。
        没接进侧边栏是有意的：六套方案还在选型阶段，等定下来再从导航开正式入口，
        否则首页八宫格会变成九项，跟刚调好的排版打架。
      */}
      <nav className="att-nav">
        <Link href="/home" className="att-nav-back">
          <span aria-hidden>‹</span> 返回首页
        </Link>
        <span className="att-nav-tag">选型预览</span>
      </nav>

      <header className="att-hero">
        <div className="att-hero-badge">AI 口语对练</div>
        <h1>
          四个维度，六套玩法
          <br />
          挑一套顺手的开口
        </h1>
        <p>
          助教决定谁在跟你说话、什么音色；主题决定场景；难度决定 AI 说多难；目的决定它重点练你什么。
          六套方案的配置是同一份，换个入口不丢设置。
        </p>
        <div className="att-hero-stats">
          <span>
            <b>{PERSONAS.length}</b> 位助教
          </span>
          <span>
            <b>{TOPICS.length}</b> 个场景
          </span>
          <span>
            <b>{LEVELS.length}</b> 档难度
          </span>
          <span>
            <b>{PURPOSES.length}</b> 种目的
          </span>
        </div>
      </header>

      <section className="att-list">
        {VARIANTS.map((v, i) => (
          <Link key={v.href} href={v.href} className="att-card">
            <div className="att-card-top">
              <span className="att-card-icon" aria-hidden>
                {v.icon}
              </span>
              <div className="att-card-head">
                <div className="att-card-name">
                  {v.name}
                  <span className="att-card-no">0{i + 1}</span>
                </div>
                <div className="att-card-sub">{v.sub}</div>
              </div>
              <span className="att-card-go" aria-hidden>
                →
              </span>
            </div>
            <p className="att-card-pitch">{v.pitch}</p>
            <div className="att-tags">
              {v.tags.map((t) => (
                <span key={t} className="att-tag">
                  {t}
                </span>
              ))}
            </div>
            <ol className="att-flow">
              {v.flow.map((f, k) => (
                <li key={f}>
                  <b>{k + 1}</b>
                  {f}
                </li>
              ))}
            </ol>
          </Link>
        ))}
      </section>

      <footer className="att-foot">
        <div className="att-foot-title">四维度说明</div>
        <div className="att-foot-grid">
          <div>
            <b>助教 · 音色</b>
            <span>{PERSONAS.map((p) => `${p.name}（${p.voiceLabel}）`).join("、")}</span>
          </div>
          <div>
            <b>主题 · 场景</b>
            <span>{TOPICS.map((t) => t.name).join("、")}</span>
          </div>
          <div>
            <b>难度</b>
            <span>{LEVELS.map((l) => `${l.name}：${l.desc}`).join("；")}</span>
          </div>
          <div>
            <b>目的</b>
            <span>{PURPOSES.map((p) => `${p.name}：${p.desc}`).join("；")}</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
