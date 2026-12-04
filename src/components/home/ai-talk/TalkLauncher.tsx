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
import { useRouter } from "next/navigation"
import { useEffect, useSyncExternalStore, useState } from "react"
import { createPortal } from "react-dom"
import {
  ArrowRight,
  AudioLines,
  BookOpen,
  Compass,
  MessagesSquare,
  Mic,
  Settings2,
  Shuffle,
  Sparkles,
  Target,
  X,
} from "lucide-react"
import { LEVELS, PERSONAS, TOPICS } from "@/lib/ai-talk/catalog"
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
import { cn } from "@/lib/utils"
import { PersonaAvatar } from "@/components/home/ai-talk/PersonaAvatar"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"

const HERO_TOPIC_IDS = ["cafe", "campus", "travel", "interview"] as const
const heroTopics = HERO_TOPIC_IDS.map((id) => TOPICS.find((t) => t.id === id)).filter(
  (t): t is (typeof TOPICS)[number] => Boolean(t),
)

const FEATURES = [
  { icon: MessagesSquare, label: "实时纠错", text: "说错当场改" },
  { icon: AudioLines, label: "发音反馈", text: "听得出的进步" },
  { icon: BookOpen, label: "课程词汇", text: "学过的会用上" },
  { icon: Compass, label: "场景陪练", text: "换场景接着聊" },
] as const

const SPEEDS = [
  { value: 0.5, label: "0.5x", hint: "慢速" },
  { value: 1, label: "1x", hint: "正常" },
  { value: 1.5, label: "1.5x", hint: "较快" },
  { value: 2, label: "2x", hint: "快" },
  { value: 3, label: "3x", hint: "很快" },
] as const

const OUTCOMES = [
  {
    icon: MessagesSquare,
    title: "说错当场改",
    text: "发音或用词有问题，AI 会顺着对话纠正，不打断你。",
  },
  {
    icon: BookOpen,
    title: "把课词用起来",
    text: "本节学过的词汇，会在后面的问题里再出现一次。",
  },
  {
    icon: Compass,
    title: "卡住也能接",
    text: "不知道怎么回时，点底部建议句先听示范再开口说。",
  },
] as const

export function TalkLauncher() {
  const router = useRouter()
  // 服务端快照固定成默认值，客户端用真实偏好：首帧不 mismatch，也不用在 effect 里补一次
  const prefs = useSyncExternalStore(subscribePrefs, getPrefs, getServerPrefs)
  const update = updatePrefs
  const [customScene, setCustomScene] = useState("")
  const [settingsOpen, setSettingsOpen] = useState(false)

  // 弹窗要盖住 home 底部 tab 栏，必须挂到 body；挂在 .talk-dash 里会被
  // 页面的层叠上下文截住，手机上「完成」按钮会被 tab 栏压住。
  useEffect(() => {
    if (!settingsOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSettingsOpen(false)
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [settingsOpen])

  // 换老师时念一句她的试听句：四个人各一句、口音不同，
  // 不点开对话也能听出「温柔的美式」和「严谨的英式」差在哪。
  function choosePersona(p: TalkPersona) {
    update({ personaId: p.id })
    speakSample(p)
  }

  function startCustomScene() {
    const name = customScene.trim()
    if (!name) return
    router.push(`/home/ai-talk/chat?${prefsToQuery(prefs, undefined)}&ctn=${encodeURIComponent(name)}`)
  }

  function startRandomScene() {
    const t = TOPICS[Math.floor(Math.random() * TOPICS.length)]
    router.push(`/home/ai-talk/chat?${prefsToQuery(prefs, t.id)}`)
  }

  const persona = PERSONAS.find((p) => p.id === prefs.personaId) ?? PERSONAS[0]
  const level = LEVELS.find((l) => l.id === prefs.levelId) ?? LEVELS[1]
  const speed = prefs.speed ?? 1
  const speedText = SPEEDS.find((s) => Math.abs(s.value - speed) < 0.01)?.label ?? `${speed}x`
  const [talkQuota, setTalkQuota] = useState<{
    used: number
    limit: number
    remaining: number
  } | null>(null)
  const [recentTopicId, setRecentTopicId] = useState<string>("cafe")

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("typenow:ai-talk:last-topic")
      if (saved && TOPICS.some((t) => t.id === saved)) setRecentTopicId(saved)
    } catch {
      // 忽略
    }
  }, [])

  function rememberTopic(topicId: string) {
    setRecentTopicId(topicId)
    try {
      window.localStorage.setItem("typenow:ai-talk:last-topic", topicId)
    } catch {
      // 忽略
    }
  }

  useEffect(() => {
    let cancelled = false
    fetch("/api/ai-talk/limit")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data?.ok) return
        setTalkQuota({
          used: Number(data.used ?? 0),
          limit: Number(data.limit ?? 0),
          remaining: Number(data.remaining ?? 0),
        })
      })
      .catch(() => {
        // 额度接口失败不阻断入口页，服务端仍会在首轮兜底
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <main className="talk-dash">
      <header className="talk-top">
        <div className="talk-brand">
          <span className="talk-logo" aria-hidden>
            <Sparkles size={18} />
          </span>
          <div className="talk-brand-text">
            <b>AI 口语</b>
            <span>
              当前助教：{persona.name} · {persona.voiceLabel}
            </span>
          </div>
        </div>
        <div className="talk-top-right">
          {talkQuota &&
            (talkQuota.remaining === 0 ? (
              <Link
                href="/home/membership"
                className="talk-quota is-empty"
                style={{ textDecoration: "none" }}
                title="升级会员解锁每日 30–50 局 AI 口语对话"
              >
                今日 {talkQuota.used}/{talkQuota.limit} · 升级会员 →
              </Link>
            ) : (
              <span
                className="talk-quota"
                title="每局按第一条发言计数，0 点重置"
              >
                今日 AI 口语 {talkQuota.used}/{talkQuota.limit}
              </span>
            ))}
          <button type="button" className="talk-random" onClick={startRandomScene}>
            <Shuffle size={15} />
            随机话题
          </button>
        </div>
      </header>

      <div className="talk-layout">
        <section className="talk-main">
          <div className="talk-hero">
            <div className="talk-hero-art">
              <span className="talk-glow" aria-hidden />
              <PersonaAvatar persona={persona} size="lg" className="talk-portrait" />
              <div className="talk-bubble">
                Hi! I&apos;m {persona.enName}.
                <span>今天想聊什么？</span>
              </div>
            </div>

            <div className="talk-hero-copy">
              <p className="talk-eyebrow">
                <Sparkles size={14} />
                AI 口语陪练
              </p>
              <h1>
                开始今天的<span>口语练习</span>
              </h1>
              <p className="talk-sub">
                选一个话题，或直接和 {persona.name} 自由对话。AI 会实时纠正口语，并把课程里学过的词汇带进对话。
              </p>

              <Link
                className="talk-cta talk-cta-inline"
                href={`/home/ai-talk/chat?${prefsToQuery(prefs, recentTopicId)}`}
              >
                <Mic size={18} />
                开始对话
                <ArrowRight size={17} />
              </Link>

              <div className="talk-topics">
                {heroTopics.map((t) => (
                  <Link
                    key={t.id}
                    className="talk-topic"
                    href={`/home/ai-talk/chat?${prefsToQuery(prefs, t.id)}`}
                    onClick={() => rememberTopic(t.id)}
                  >
                    <span className="talk-topic-icon" aria-hidden>
                      {t.icon}
                    </span>
                    <span className="talk-topic-text">
                      <b>{t.name}</b>
                      <small>{t.goals[0]}</small>
                    </span>
                  </Link>
                ))}
              </div>

              <div className="talk-features">
                {FEATURES.map(({ icon: Icon, label, text }) => (
                  <div className="talk-feature" key={label}>
                    <span className="talk-feature-icon" aria-hidden>
                      <Icon size={15} />
                    </span>
                    <span>
                      <b>{label}</b>
                      <small>{text}</small>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="talk-custom">
            <label htmlFor="custom-scene">想练别的？写一个场景</label>
            <div className="talk-custom-row">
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
              <button
                type="button"
                className="talk-mini-btn"
                onClick={startCustomScene}
                disabled={!customScene.trim()}
              >
                用这个场景
              </button>
            </div>
            <p>她会把自己当成这个场景里的对方，从一句最简单的问话开始。</p>
          </div>

          <div className="talk-outcomes">
            <div className="talk-outcomes-head">
              <b>这一局，练三件事</b>
              <span>不用准备，开口就行</span>
            </div>
            <div className="talk-outcomes-grid">
              {OUTCOMES.map(({ icon: Icon, title, text }) => (
                <div className="talk-outcome" key={title}>
                  <span className="talk-outcome-icon" aria-hidden>
                    <Icon size={15} />
                  </span>
                  <b>{title}</b>
                  <small>{text}</small>
                </div>
              ))}
            </div>
          </div>

          <div className="talk-action">
            <Link className="talk-cta" href={`/home/ai-talk/chat?${prefsToQuery(prefs, recentTopicId)}`}>
              <Mic size={18} />
              开启对话
              <ArrowRight size={17} />
            </Link>
            <p>目标达成后可查看评分报告并一键收藏好表达。语音识别结果只用来生成回复，不保存录音。</p>
          </div>

        </section>

        <aside className="talk-side">
          <section className="talk-panel">
            <div className="talk-panel-head">
              <h2>当前助教</h2>
              <span>点一下试听</span>
            </div>
            <div className="talk-tutors">
              {PERSONAS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="talk-tutor"
                  data-active={p.id === prefs.personaId}
                  onClick={() => choosePersona(p)}
                  aria-pressed={p.id === prefs.personaId}
                >
                  <PersonaAvatar persona={p} size="sm" />
                  <span className="talk-tutor-text">
                    <b>{p.name}</b>
                    <small>{p.voiceLabel}</small>
                  </span>
                  {p.id === prefs.personaId && <span className="talk-check" aria-hidden>✓</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="talk-panel">
            <div className="talk-panel-head">
              <h2>对话设置</h2>
              <button
                type="button"
                className="talk-settings-open"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings2 size={14} />
                调整
              </button>
            </div>
            <dl className="talk-summary">
              <div>
                <dt>语速</dt>
                <dd>{speedText}</dd>
              </div>
              <div>
                <dt>学习阶段</dt>
                <dd>{level.name}</dd>
              </div>
              <div>
                <dt>这一局盯</dt>
                <dd>
                  {prefs.focus === "fluency" ? "敢说" : prefs.focus === "accuracy" ? "说对" : "发音"}
                </dd>
              </div>
              <div>
                <dt>回答方式</dt>
                <dd>{prefs.inputMode === "voice" ? "点击说" : "打字"}</dd>
              </div>
            </dl>
          </section>

          <section className="talk-panel">
            <div className="talk-panel-head">
              <h2>这一局的目标</h2>
              <Target size={15} />
            </div>
            <div className="talk-toggles">
              <Toggle
                checked={prefs.useCourse}
                onChange={(v) => update({ useCourse: v })}
                label="复现本节句型"
                hint="把这一课的重点句型再用一遍，不引入超纲词"
              />
              <Toggle
                checked={prefs.useMistakes}
                onChange={(v) => update({ useMistakes: v })}
                label="错过的再考一次"
                hint="隔两轮换个问法再问一遍"
              />
            </div>
          </section>
        </aside>
      </div>

      {settingsOpen &&
        createPortal(
        <div
          className="talk-modal-mask"
          role="dialog"
          aria-modal="true"
          aria-label="对话设置"
          onClick={() => setSettingsOpen(false)}
        >
          <div className="talk-modal" onClick={(e) => e.stopPropagation()}>
            <header className="talk-modal-head">
              <div>
                <h2>对话设置</h2>
                <p>设一次，之后每局都按这个来。</p>
              </div>
              <button
                type="button"
                className="talk-modal-close"
                aria-label="关闭"
                onClick={() => setSettingsOpen(false)}
              >
                <X size={18} />
              </button>
            </header>

            <div className="talk-modal-body">
              <section className="talk-modal-section">
                <h3>语速</h3>
                <p>调慢一点先听清，调快一点练反应。</p>
                <div className="talk-speed-grid">
                  {SPEEDS.map((s) => (
                    <button
                      key={s.value}
                      type="button"
                      data-active={Math.abs(speed - s.value) < 0.01}
                      onClick={() => update({ speed: s.value })}
                    >
                      <b>{s.label}</b>
                      <small>{s.hint}</small>
                    </button>
                  ))}
                </div>
              </section>

              <section className="talk-modal-section">
                <h3>学习阶段</h3>
                <p>AI 会按这个阶段控制词汇和句子长度。</p>
                <div className="talk-level-grid">
                  {LEVELS.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      data-active={prefs.levelId === l.id}
                      onClick={() => update({ levelId: l.id })}
                    >
                      <b>{l.name}</b>
                      <small>{l.desc}</small>
                    </button>
                  ))}
                </div>
              </section>

              <section className="talk-modal-section">
                <h3>对话偏好</h3>
                <div className="talk-settings">
                  <Row label="她说多长" hint="孩子刚开口，推荐短句">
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
                  <Row label="这一局盯什么" hint="同一局只盯一件事">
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
                  <Row label="怎么回答" hint="支持 Chrome / Edge / Safari 麦克风录音">
                    <Seg
                      value={prefs.inputMode}
                      onChange={(v) => update({ inputMode: v as TalkPrefs["inputMode"] })}
                      options={[
                        ["voice", "点击说"],
                        ["text", "打字"],
                      ]}
                    />
                  </Row>
                </div>
              </section>

              <section className="talk-modal-section">
                <h3>这一局的目标</h3>
                <div className="talk-toggles">
                  <Toggle
                    checked={prefs.useCourse}
                    onChange={(v) => update({ useCourse: v })}
                    label="复现本节句型"
                    hint="把这一课的重点句型再用一遍，不引入超纲词"
                  />
                  <Toggle
                    checked={prefs.useMistakes}
                    onChange={(v) => update({ useMistakes: v })}
                    label="错过的再考一次"
                    hint="隔两轮换个问法再问一遍"
                  />
                </div>
              </section>

              <dl className="talk-modal-meta">
                <div>
                  <dt>当前话题</dt>
                  <dd>进对话后选择</dd>
                </div>
                <div>
                  <dt>AI 助教反馈</dt>
                  <dd>实时纠错 · 发音反馈</dd>
                </div>
              </dl>
            </div>

            <footer className="talk-modal-foot">
              <button type="button" className="talk-modal-done" onClick={() => setSettingsOpen(false)}>
                完成
              </button>
            </footer>
          </div>
        </div>,
        document.body,
      )}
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



/**
 * 换老师时念一句试听。
 *
 * 必须和对话里用同一套有道音色（persona.voice），不能退回浏览器 speechSynthesis：
 * 系统音色只能按 lang 挑「第一个匹配的」，四个助教会全变成同一个声音，
 * 标签上写的「英式男声 / 美式女声」就完全不成立了。
 */
function speakSample(persona: TalkPersona) {
  if (!persona.sampleLine) return
  void globalSpeak(persona.sampleLine, {
    source: "youdao",
    youdaoVoice: persona.voice,
    count: 1,
  })
}
