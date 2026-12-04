"use client"

import { useEffect, useState } from "react"
import { CatHeadIcon } from "@/components/common/CatBrandMarks"
import "./practice-mode-showcase.css"

export type ShowcaseModeId = "dictation" | "puzzle" | "fingering" | "speaking" | "video"

export interface ShowcaseModeMeta {
  id: ShowcaseModeId
  shortLabel: string
  emoji: string
  lessonTag: string
  mimiTip: string
  headline: string
  highlight: string
  summary: string
}

export const SHOWCASE_MODES: readonly ShowcaseModeMeta[] = [
  {
    id: "dictation",
    shortLabel: "键盘听写",
    emoji: "🎧",
    lessonTag: "听写模式 · 日常高频句",
    mimiTip: "小咪伴学：听发音敲整句，肌肉记忆最牢喵～",
    headline: "听一句英文",
    highlight: "手指顺着敲出来",
    summary: "标准美音/英音示范，按词格逐词敲出英文；卡壳可随时点开看音标与词图。",
  },
  {
    id: "puzzle",
    shortLabel: "词块拼图",
    emoji: "🧩",
    lessonTag: "拼图模式 · 语感闯关",
    mimiTip: "小咪伴学：零基础先点词块，轻松理顺英语语序！",
    headline: "像玩拼图一样",
    highlight: "把地道句子搭出来",
    summary: "暂时拼不出长单词也没关系，点击打乱的词块排好语序，自然掌握主谓宾结构。",
  },
  {
    id: "fingering",
    shortLabel: "跟打指法",
    emoji: "⌨️",
    lessonTag: "指法跟打 · 磨砂键盘引导",
    mimiTip: "小咪伴学：跟着发光键帽敲，学英语顺便练盲打🐾",
    headline: "键位实时高亮",
    highlight: "边学英语边练盲打",
    summary: "逐字母变色推进，屏幕下方磨砂键盘同步点亮对应按键，小朋友和新手都能轻松上手。",
  },
  {
    id: "speaking",
    shortLabel: "口语跟读",
    emoji: "🎙️",
    lessonTag: "口语模式 · 逐词发音评分",
    mimiTip: "小咪伴学：大胆开口读，每个词都有独立评分哦！",
    headline: "大胆开口跟读",
    highlight: "逐词当场知道准不准",
    summary: "读完立刻给出整句流利度与逐词发音分，薄弱单词一目了然，告别哑巴英语。",
  },
  {
    id: "video",
    shortLabel: "视频跟练",
    emoji: "🎬",
    lessonTag: "视频跟练 · 原声动画剧集",
    mimiTip: "小咪伴学：看经典动画猜台词，学累了换个口味～",
    headline: "看原声动画短片",
    highlight: "把鲜活台词听写出来",
    summary: "精选分级动画与经典片段，一句一停，支持盲听揭晓、台词听写与角色配音跟读。",
  },
] as const

const TOTAL_TICKS = 10
const TICK_MS = 460

const PUZZLE_CHIPS = [
  { text: "I left", role: "主谓", bankIdx: 2 },
  { text: "my keys", role: "宾语", bankIdx: 1 },
  { text: "at the office", role: "地点状语", bankIdx: 3 },
  { text: "yesterday", role: "时间状语", bankIdx: 0 },
] as const

const PUZZLE_BANK = ["yesterday", "my keys", "I left", "at the office"] as const

const KB_ROWS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M"],
] as const

const FINGERING_SENTENCE = "Let's open the window."
const FINGERING_STEPS = [6, 7, 8, 9, 10, 11, 15, 16, 17, 22] as const

const SPEAK_WORDS = [
  { word: "Nice", score: 98 },
  { word: "to", score: 96 },
  { word: "meet", score: 95 },
  { word: "you!", score: 97 },
] as const

export interface PracticeModeShowcaseProps {
  variant?: "login" | "landing"
  compact?: boolean
  /** 外部受控或联动时可传入当前模式 */
  activeMode?: ShowcaseModeId
  onModeChange?: (mode: ShowcaseModeId) => void
}

export function PracticeModeShowcase({
  variant = "login",
  compact = false,
  activeMode,
  onModeChange,
}: PracticeModeShowcaseProps) {
  const [internalIndex, setInternalIndex] = useState(0)
  const [tick, setTick] = useState(0)
  const [paused, setPaused] = useState(false)

  const modeIndex =
    activeMode !== undefined
      ? Math.max(
          0,
          SHOWCASE_MODES.findIndex((m) => m.id === activeMode),
        )
      : internalIndex

  const currentMode = SHOWCASE_MODES[modeIndex] ?? SHOWCASE_MODES[0]

  const selectMode = (idx: number) => {
    const target = SHOWCASE_MODES[idx]
    if (!target) return
    if (activeMode === undefined) {
      setInternalIndex(idx)
    }
    onModeChange?.(target.id)
    setTick(0)
  }

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    if (reduced) {
      setTick(TOTAL_TICKS - 1)
      return
    }
    if (paused) return

    const timer = window.setInterval(() => {
      setTick((prev) => {
        if (prev + 1 < TOTAL_TICKS) return prev + 1
        const nextIdx = (modeIndex + 1) % SHOWCASE_MODES.length
        if (activeMode === undefined) {
          setInternalIndex(nextIdx)
        }
        onModeChange?.(SHOWCASE_MODES[nextIdx].id)
        return 0
      })
    }, TICK_MS)

    return () => window.clearInterval(timer)
  }, [paused, modeIndex, activeMode, onModeChange])

  const progressPct = Math.round(((tick + 1) / TOTAL_TICKS) * 100)

  const rootClass = [
    "pms-root",
    variant === "landing" ? "pms-root--landing" : "pms-root--login",
    compact ? "pms-root--compact" : "",
  ]
    .filter(Boolean)
    .join(" ")

  return (
    <div
      className={rootClass}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {/* 顶部五大模式胶囊标签 */}
      <div className="pms-tabs" role="tablist" aria-label="五大核心练习模式预览">
        {SHOWCASE_MODES.map((m, idx) => {
          const active = idx === modeIndex
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={`pms-tab${active ? " is-active" : ""}`}
              onClick={() => selectMode(idx)}
            >
              <span aria-hidden>{m.emoji}</span>
              <span>{m.shortLabel}</span>
            </button>
          )
        })}
      </div>

      {/* 微缩真实练习窗口 */}
      <div className="pms-window">
        <div className="pms-winbar">
          <div className="pms-winbar-left">
            <span className="pms-dot pms-dot--r" />
            <span className="pms-dot pms-dot--y" />
            <span className="pms-dot pms-dot--g" />
            <span className="pms-lesson-tag">{currentMode.lessonTag}</span>
          </div>
          <span className="pms-mimi-tip inline-flex items-center gap-1">
            <CatHeadIcon size={14} className="shrink-0" />
            {currentMode.mimiTip}
          </span>
          <div className="pms-progress-line" style={{ width: `${progressPct}%` }} />
        </div>

        <div className="pms-stage">
          {currentMode.id === "dictation" && <DictationStage tick={tick} />}
          {currentMode.id === "puzzle" && <PuzzleStage tick={tick} />}
          {currentMode.id === "fingering" && <FingeringStage tick={tick} compact={compact} />}
          {currentMode.id === "speaking" && <SpeakingStage tick={tick} />}
          {currentMode.id === "video" && <VideoStage tick={tick} />}
        </div>

        <div className="pms-foot">
          <span className="pms-foot-badge">🐾 小咪实时伴学 · 答错自动收进记忆曲线</span>
          <span className="pms-foot-hint">悬停可暂停 · 点击上方标签自由切换</span>
        </div>
      </div>
    </div>
  )
}

function DictationStage({ tick }: { tick: number }) {
  const w1 = tick <= 0 ? "" : tick === 1 ? "Brea" : "Breakfast"
  const w2 = tick <= 2 ? "" : "is"
  const w3 = tick <= 3 ? "" : tick === 4 ? "rea" : "ready"
  const done = tick >= 6

  const waveHeights = [6, 12, 9, 14, 7, 11].map((h, i) =>
    tick <= 3 ? Math.max(4, ((h + tick * 4 + i * 3) % 13) + 3) : 5,
  )

  return (
    <>
      <div className="pms-audio-pill">
        <span>🔊</span>
        <span className="pms-wave" aria-hidden>
          {waveHeights.map((h, idx) => (
            <i key={idx} style={{ height: h }} />
          ))}
        </span>
        <span>{done ? "✓ 听写全对 · 连对 +1" : "听原声，敲出英文句子"}</span>
      </div>

      <p className="pms-cn">早餐准备好了。</p>

      <div className="pms-slots">
        <span className={`pms-slot${done ? " is-done" : tick <= 2 ? " is-focus" : ""}`}>
          {w1}
          {!done && tick <= 2 && <i className="pms-caret" />}
        </span>
        <span className={`pms-slot${done ? " is-done" : tick === 3 ? " is-focus" : ""}`}>
          {w2}
          {!done && tick === 3 && <i className="pms-caret" />}
        </span>
        <span className={`pms-slot${done ? " is-done" : tick >= 4 && !done ? " is-focus" : ""}`}>
          {w3}
          {!done && tick >= 4 && <i className="pms-caret" />}
        </span>
        <strong style={{ color: "#64748b", fontSize: 18 }}>.</strong>
      </div>
    </>
  )
}

function PuzzleStage({ tick }: { tick: number }) {
  const placedCount = Math.min(4, Math.max(0, tick - 1))
  const complete = tick >= 6

  return (
    <>
      <p className="pms-cn">我昨天把钥匙落在办公室了。</p>

      <div className="pms-puzzle-slots">
        {PUZZLE_CHIPS.map((chip, idx) => {
          const filled = idx < placedCount
          if (!filled) {
            return (
              <span key={chip.text} className="pms-pchip pms-pchip--empty">
                {chip.text}
              </span>
            )
          }
          return (
            <span
              key={chip.text}
              className={`pms-pchip pms-pchip--filled${complete ? " is-complete" : ""}`}
            >
              <span>{chip.text}</span>
              {complete && <span className="pms-pchip-role">{chip.role}</span>}
            </span>
          )
        })}
      </div>

      <div className="pms-puzzle-pool">
        {PUZZLE_BANK.map((word) => {
          const used = PUZZLE_CHIPS.slice(0, placedCount).some((c) => c.text === word)
          return (
            <span key={word} className={`pms-pchip pms-pchip--bank${used ? " pms-pchip--used" : ""}`}>
              {word}
            </span>
          )
        })}
      </div>
    </>
  )
}

function FingeringStage({ tick, compact }: { tick: boolean | number; compact?: boolean }) {
  const stepIdx = typeof tick === "number" ? Math.min(FINGERING_STEPS.length - 1, tick) : 5
  const typedLen = FINGERING_STEPS[stepIdx]
  const donePart = FINGERING_SENTENCE.slice(0, typedLen)
  const curChar = FINGERING_SENTENCE[typedLen] ?? ""
  const restPart = FINGERING_SENTENCE.slice(typedLen + 1)
  const hitKey = curChar === " " ? "SPACE" : curChar.toUpperCase()

  return (
    <>
      <div className="pms-type-track">
        <span className="pms-type-done">{donePart}</span>
        {curChar && <span className="pms-type-cur">{curChar === " " ? "␣" : curChar}</span>}
        <span className="pms-type-rest">{restPart}</span>
      </div>

      <div className="pms-kb" aria-hidden>
        {(compact ? KB_ROWS.slice(0, 2) : KB_ROWS).map((row, rIdx) => (
          <div key={rIdx} className="pms-kb-row">
            {row.map((k) => (
              <span key={k} className={`pms-key${hitKey === k ? " is-hit" : ""}`}>
                {k}
              </span>
            ))}
          </div>
        ))}
        <div className="pms-kb-row">
          <span className={`pms-key pms-key--space${hitKey === "SPACE" ? " is-hit" : ""}`}>
            🐾 Space
          </span>
        </div>
      </div>
    </>
  )
}

function SpeakingStage({ tick }: { tick: number }) {
  const scoredCount = Math.min(SPEAK_WORDS.length, Math.max(0, tick - 1))
  const finished = tick >= 6

  return (
    <>
      <p className="pms-cn">很高兴认识你！</p>

      <div className="pms-speak-words">
        {SPEAK_WORDS.map((item, idx) => {
          const scored = idx < scoredCount
          return (
            <span key={item.word} className={`pms-sword${scored ? " is-scored" : ""}`}>
              <span>{item.word}</span>
              {scored && <small>{item.score}</small>}
            </span>
          )
        })}
      </div>

      <div className="pms-mic-bar">
        <span className="pms-mic-btn" aria-hidden>
          🎙️
        </span>
        {finished ? (
          <span className="pms-score-pill">🌟 96 分 · Excellent 发音地道！</span>
        ) : (
          <span className="pms-audio-pill">正在实时声纹评测…</span>
        )}
      </div>
    </>
  )
}

function VideoStage({ tick }: { tick: number }) {
  const revealed = tick >= 4
  const step = tick < 3 ? 0 : tick < 7 ? 1 : 2

  return (
    <div className="pms-video-box">
      <div className="pms-video-top">
        <div className="pms-vsteps">
          <span className={`pms-vstep${step === 0 ? " is-on" : ""}`}>① 看原片</span>
          <span className={`pms-vstep${step === 1 ? " is-on" : ""}`}>② 听写台词</span>
          <span className={`pms-vstep${step === 2 ? " is-on" : ""}`}>③ 配音跟读</span>
        </div>
        <span style={{ fontSize: 11, color: "#94a3b8", fontFamily: "monospace" }}>00:14 / 01:20</span>
      </div>

      <div className="pms-video-scene">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/landing/shots/video.webp"
          alt="动画剧集跟练画面"
          className="pms-video-thumb"
        />
        <div className="pms-video-lines">
          <p className="pms-video-en">
            Sorry{" "}
            <span className={`pms-video-mask${revealed ? " is-open" : ""}`}>George</span>
            , it&apos;s only{" "}
            <span className={`pms-video-mask${revealed ? " is-open" : ""}`}>mud</span>!
          </p>
          <p className="pms-video-cn">对不起乔治，这只是泥巴呀！</p>
        </div>
      </div>
    </div>
  )
}
