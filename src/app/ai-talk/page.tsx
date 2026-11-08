import type { Metadata } from "next"
import Link from "next/link"
import { PERSONAS, TOPICS } from "@/lib/ai-talk/catalog"
import "./launcher.css"

export const metadata: Metadata = {
  title: "AI 口语对练",
}

/**
 * 口语对练入口。
 *
 * 这里以前是「六套方案选一个」：聊天室 / 剧场 / 闯关 / 电台 / 专注 / 语音。
 * 那套结构是给成人自学者做功能对比用的——六个模式摆在同一屏，用户要先读六段
 * 说明才能决定点哪个，对宝妈和孩子等于劝退。
 *
 * 现在收成一个入口：一位老师（小美）、一句话（今天想聊什么）、六个场景。
 * 其余五套的页面与引擎仍在（/ai-talk/stage 等），只是不再从任何地方链过去；
 * 等这版跑出数据，再决定删还是留。
 */

const SCENE_IDS = ["cafe", "campus", "shopping", "restaurant", "hotel", "hospital"] as const

const scenes = SCENE_IDS.map((id) => TOPICS.find((t) => t.id === id)).filter(
  (t): t is (typeof TOPICS)[number] => Boolean(t),
)

export default function AiTalkPage() {
  const mia = PERSONAS[0]

  return (
    <main className="kids">
      <header className="kids-bar">
        <Link href="/home" className="kids-back" aria-label="返回首页">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M15 18l-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <div className="kids-title">
          <b>说英语</b>
          <span>每天 3 分钟，和 Mia 聊一局</span>
        </div>
      </header>

      <section className="kids-hero">
        <div className="kids-hero-copy">
          <p className="kids-eyebrow">今天想聊什么？</p>
          <h1>
            说错也没关系，
            <br />
            我会等你 3 秒。
          </h1>
          <p className="kids-sub">
            六个生活场景，每个 5 轮。听不懂可以点「说中文」，卡住了小猫会给你一句能照着说的。
          </p>
          <div className="kids-cta">
            <Link className="kids-btn kids-btn-primary" href="/ai-talk/chat?p=mia&t=cafe">
              <MicIcon />
              开始说
            </Link>
            <Link className="kids-btn" href="/ai-talk/chat?p=mia&t=cafe&listen=1">
              先听一遍
            </Link>
          </div>
        </div>

        <div className="kids-hero-card">
          <div className="kids-bubble">
            Hi! I&apos;m Mia.
            <span>今天想聊什么呀？</span>
          </div>
          {/* 定妆图；30–130px 走 next/image 收益为负，直接 img */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="kids-portrait" src={mia.avatarImage} alt="外教 Mia" />
          <div className="kids-hero-tag">
            <b>{mia.name}</b>
            <span>{mia.voiceLabel} · 语速慢</span>
          </div>
        </div>
      </section>

      <section className="kids-goals" aria-label="这一局要做的三件事">
        <span>这一局：</span>
        <em>5 轮对话</em>
        <em>1 个新表达</em>
        <em>约 3 分钟</em>
      </section>

      <section className="kids-scenes">
        <div className="kids-section-head">
          <h2>选个场景</h2>
          <span>不知道选哪个，就从第一个开始</span>
        </div>
        <div className="kids-grid">
          {scenes.map((t) => (
            <Link key={t.id} className="kids-scene" href={`/ai-talk/chat?p=mia&t=${t.id}`}>
              <span className="kids-scene-icon" aria-hidden>
                {t.icon}
              </span>
              <b>{t.name}</b>
              <small>{t.sceneEn}</small>
              <span className="kids-scene-go">{t.goals[0]}</span>
            </Link>
          ))}
        </div>
      </section>

      <p className="kids-foot">
        说完会自动收尾，不用点「结束」。录音只在你的设备上转文字，不会留在服务器。
      </p>
    </main>
  )
}

function MicIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
    </svg>
  )
}
