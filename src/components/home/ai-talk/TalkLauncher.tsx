"use client"

/**
 * 口语对练入口（客户端）。
 *
 * 为什么整页是客户端：这一页要做的事就是「让家长在 10 秒内把老师调成想要的样子」——
 * 选人、选场景、五个开关，全部要即时反映到下面的链接上。用服务端渲染这堆开关，
 * 要么每次点一下都跑一次请求，要么状态和链接各算一遍、迟早对不上。
 *
 * 偏好存在 localStorage：家长第二次进来不该重新设一遍。
 */

import Link from "next/link"
import { useSyncExternalStore, useState } from "react"
import { PERSONAS, TOPICS } from "@/lib/ai-talk/catalog"
import type { TalkPersona } from "@/lib/ai-talk/types"
import type { TalkFocus, TalkOffTopic, TalkReplyLength } from "@/lib/ai-talk/types"
import {
  getPrefs,
  getServerPrefs,
  prefsToQuery,
  subscribePrefs,
  updatePrefs,
  type TalkPrefs,
} from "@/lib/ai-talk/prefs"
import { PersonaAvatar } from "@/components/home/ai-talk/PersonaAvatar"

const SCENE_IDS = ["cafe", "campus", "shopping", "restaurant", "hotel", "hospital"] as const
const scenes = SCENE_IDS.map((id) => TOPICS.find((t) => t.id === id)).filter(
  (t): t is (typeof TOPICS)[number] => Boolean(t),
)

export function TalkLauncher() {
  // 服务端快照固定成默认值，客户端用真实偏好：首帧不 mismatch，也不用在 effect 里补一次
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getServerPrefs)
  const update = updatePrefs
  const [customScene, setCustomScene] = useState("")

  // 换老师时念一句她的试听句：四个人各一句、口音不同，
  // 不点开对话也能听出「温柔的美式」和「严谨的英式」差在哪。
  function choosePersona(p: TalkPersona) {
    update({ personaId: p.id })
    speakSample(p)
  }

  function startCustomScene() {
    const name = customScene.trim()
    if (!name) return
    window.location.href = `/home/ai-talk/chat?${prefsToQuery(prefs, undefined)}&ctn=${encodeURIComponent(name)}`
  }

  const persona = PERSONAS.find((p) => p.id === prefs.personaId) ?? PERSONAS[0]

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
          <span>每天 3 分钟，和 {persona.name} 聊一局</span>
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
            六个生活场景，每个 5 轮。听不懂可以点「看中文」，卡住了小猫会给你一句能照着说的。
          </p>
          <div className="kids-cta">
            <Link className="kids-btn kids-btn-primary" href={`/home/ai-talk/chat?${prefsToQuery(prefs, "cafe")}`}>
              <MicIcon />
              开始说
            </Link>
          </div>
        </div>

        <div className="kids-hero-card">
          <div className="kids-bubble">
            Hi! I&apos;m {persona.enName}.
            <span>今天想聊什么呀？</span>
          </div>
          <PersonaAvatar persona={persona} className="kids-portrait" />
          <div className="kids-hero-tag">
            <b>{persona.name}</b>
            <span>{persona.voiceLabel} · 语速慢</span>
          </div>
        </div>
      </section>

      {/* ── 选老师 ── */}
      <section className="kids-block">
        <div className="kids-section-head">
          <h2>跟谁练</h2>
          <span>换老师会一起换声音和说话方式</span>
        </div>
        <div className="kids-teachers">
          {PERSONAS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="kids-teacher"
              data-active={p.id === prefs.personaId}
              onClick={() => choosePersona(p)}
              aria-pressed={p.id === prefs.personaId}
            >
              <PersonaAvatar persona={p} size="sm" />
              <span>
                <b>{p.name}</b>
                <small>{p.voiceLabel}</small>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* ── 怎么练 ── */}
      <section className="kids-block">
        <div className="kids-section-head">
          <h2>怎么练</h2>
          <span>设置会记住，下次不用再调</span>
        </div>

        <div className="kids-settings">
          <Row label="她说多长" hint="孩子刚开口，推荐「短句」">
            <Seg
              value={prefs.replyLength}
              onChange={(v) => update({ replyLength: v as TalkReplyLength })}
              options={[
                ["short", "短句"],
                ["normal", "正常"],
                ["long", "长一点"],
              ]}
            />
          </Row>

          <Row label="这一局盯什么" hint="同一局里只盯一件事，孩子才不会手忙脚乱">
            <Seg
              value={prefs.focus}
              onChange={(v) => update({ focus: v as TalkFocus })}
              options={[
                ["fluency", "敢说"],
                ["accuracy", "说对"],
                ["pronunciation", "发音"],
              ]}
            />
          </Row>

          <Row label="跑题了怎么办" hint="孩子常会突然讲起学校的事">
            <Seg
              value={prefs.offTopic}
              onChange={(v) => update({ offTopic: v as TalkOffTopic })}
              options={[
                ["pull", "拉回来"],
                ["follow", "先顺着聊"],
              ]}
            />
          </Row>

          <Row label="怎么回答" hint="语音输入需要 Chrome / Edge；其它浏览器自动切打字">
            <Seg
              value={prefs.inputMode}
              onChange={(v) => update({ inputMode: v as TalkPrefs["inputMode"] })}
              options={[
                ["voice", "点按说话"],
                ["text", "打字"],
              ]}
            />
          </Row>

          <div className="kids-toggles">
            <Toggle
              checked={prefs.useCourse}
              onChange={(v) => update({ useCourse: v })}
              label="复现本节句型"
              hint="她会把这一课的重点句型再用一遍，不引入超纲词"
            />
            <Toggle
              checked={prefs.useMistakes}
              onChange={(v) => update({ useMistakes: v })}
              label="错过的再考一次"
              hint="这一局里说错的地方，隔两轮换个问法再问一遍"
            />
          </div>
        </div>
      </section>

      <section className="kids-scenes">
        <div className="kids-section-head">
          <h2>选个场景</h2>
          <span>点进去就直接开始，不用再选一遍</span>
        </div>
        <div className="kids-grid">
          {scenes.map((t) => (
            <Link key={t.id} className="kids-scene" href={`/home/ai-talk/chat?${prefsToQuery(prefs, t.id)}`}>
              <span className="kids-scene-icon" aria-hidden>
                {t.icon}
              </span>
              <b>{t.name}</b>
              <small>{t.sceneEn}</small>
              <span className="kids-scene-go">{t.goals[0]}</span>
            </Link>
          ))}
        </div>

        {/* 六个是起点，不是上限：想要别的场景，自己写一个词就行 */}
        <div className="kids-custom">
          <label htmlFor="custom-scene">想练别的？写一个场景</label>
          <div className="kids-custom-row">
            <input
              id="custom-scene"
              value={customScene}
              onChange={(e) => setCustomScene(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") startCustomScene()
              }}
              placeholder="比如：看牙医、点外卖、生日派对"
              maxLength={40}
            />
            <button type="button" className="kids-btn kids-btn-ghost" onClick={startCustomScene} disabled={!customScene.trim()}>
              用这个场景
            </button>
          </div>
          <p>她会把自己当成这个场景里的对方，从一句最简单的问话开始。</p>
        </div>
      </section>

      <p className="kids-foot">
        说完会自动收尾，不用点「结束」。语音识别的结果只用来生成回复，不会保存录音。
      </p>
    </main>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="kids-row">
      <div className="kids-row-label">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </div>
      <div className="kids-row-control">{children}</div>
    </div>
  )
}

function Seg({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (v: string) => void
  options: [string, string][]
}) {
  return (
    <div className="kids-seg" role="group">
      {options.map(([v, label]) => (
        <button key={v} type="button" data-active={value === v} onClick={() => onChange(v)} aria-pressed={value === v}>
          {label}
        </button>
      ))}
    </div>
  )
}

function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  hint: string
}) {
  return (
    <button type="button" className="kids-toggle" onClick={() => onChange(!checked)} aria-pressed={checked}>
      <span className="kids-toggle-text">
        <b>{label}</b>
        <small>{hint}</small>
      </span>
      <span className="kids-switch" data-on={checked} aria-hidden />
    </button>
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


/**
 * 用浏览器自带的 speechSynthesis 念一句试听。
 *
 * 为什么不用有道 TTS：试听要「点一下立刻出声」，走服务端要一次请求 + 一段音频，
 * 而换老师是高频轻动作。音色不如真人，但口音和语速的差别是能听出来的。
 */
function speakSample(persona: TalkPersona) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return
  const text = persona.sampleLine
  if (!text) return
  const synth = window.speechSynthesis
  synth.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = persona.accent ?? "en-US"
  u.rate = Math.min(1.15, Math.max(0.75, persona.rate ?? 0.95))
  const voice = synth.getVoices().find((v) => v.lang.replace("_", "-").startsWith(u.lang))
  if (voice) u.voice = voice
  synth.speak(u)
}
