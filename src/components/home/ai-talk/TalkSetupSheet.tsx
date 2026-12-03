"use client"

/**
 * 四个维度（助教 / 主题 / 难度 / 目的）的选择面板。
 *
 * 五个方案都用同一个面板：换成别套交互时，用户在哪儿改设置应该是一样的肌肉记忆。
 * 面板里只做「选」，不负责提交——选完点「应用」才写回会话，避免边选边重建对话。
 */

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { LEVELS, PERSONAS, PURPOSES, TOPICS, isRecommended } from "@/lib/ai-talk/catalog"
import { PersonaAvatar } from "@/components/home/ai-talk/PersonaAvatar"
import type { TalkConfig } from "@/lib/ai-talk/types"

export interface TalkSetupSheetProps {
  open: boolean
  config: TalkConfig
  onClose: () => void
  onApply: (next: TalkConfig) => void
  /** 已经在对话中时，改设置会重开会话，需要提示 */
  inProgress?: boolean
}

export function TalkSetupSheet({ open, config, onClose, onApply, inProgress }: TalkSetupSheetProps) {
  const [draft, setDraft] = useState<TalkConfig>(config)
  const [openedFor, setOpenedFor] = useState(false)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  // 每次打开时把 draft 对齐到当前配置（用户上次点了取消不该留下草稿）
  if (open && !openedFor) {
    setDraft(config)
    setOpenedFor(true)
  }
  if (!open && openedFor) setOpenedFor(false)

  if (!mounted || !open) return null

  return createPortal(
    <div className="at-sheet-mask" role="dialog" aria-modal="true" aria-label="对话设置" onClick={onClose}>
      <div className="at-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="at-sheet-title">换一套组合</div>
        <div className="at-sheet-sub">助教决定音色和说话方式，主题决定场景，难度决定 AI 说多难。</div>

        <div className="at-section-title" style={{ marginTop: 4 }}>
          助教 · 音色
        </div>
        <div className="at-option-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {PERSONAS.map((p) => (
            <button
              key={p.id}
              className="at-option"
              data-active={draft.personaId === p.id}
              onClick={() => setDraft({ ...draft, personaId: p.id })}
            >
              <PersonaAvatar persona={p} />
              <span className="at-option-main">
                <span className="at-option-name">
                  {p.name}
                  {isRecommended(p, draft.purposeId) && <span className="at-chip at-chip-accent">适</span>}
                </span>
                <span className="at-option-desc">{p.voiceLabel}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="at-section-title">
          主题 · 场景 <span>12 个</span>
        </div>
        <div className="at-option-grid" style={{ gridTemplateColumns: "repeat(2, 1fr)" }}>
          {TOPICS.map((t) => (
            <button
              key={t.id}
              className="at-option"
              data-active={draft.topicId === t.id}
              onClick={() => setDraft({ ...draft, topicId: t.id })}
            >
              <span className="at-avatar" style={{ background: "var(--at-bg-soft)", borderColor: "var(--at-line)" }}>
                {t.icon}
              </span>
              <span className="at-option-main">
                <span className="at-option-name">{t.name}</span>
                <span className="at-option-desc">{t.sceneEn}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="at-section-title">难度</div>
        <div className="at-option-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {LEVELS.map((l) => (
            <button
              key={l.id}
              className="at-option"
              data-active={draft.levelId === l.id}
              onClick={() => setDraft({ ...draft, levelId: l.id })}
            >
              <span className="at-option-main">
                <span className="at-option-name">{l.name}</span>
                <span className="at-option-desc">{l.desc}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="at-section-title">目的</div>
        <div className="at-option-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          {PURPOSES.map((p) => (
            <button
              key={p.id}
              className="at-option"
              data-active={draft.purposeId === p.id}
              onClick={() => setDraft({ ...draft, purposeId: p.id })}
            >
              <span className="at-option-main">
                <span className="at-option-name">
                  <span aria-hidden>{p.icon}</span>
                  {p.name}
                </span>
                <span className="at-option-desc">{p.desc}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="at-row" style={{ gap: 10, marginTop: 18 }}>
          <button className="at-btn at-grow" onClick={onClose}>
            取消
          </button>
          <button
            className="at-btn at-btn-primary at-grow"
            onClick={() => {
              onApply(draft)
              onClose()
            }}
          >
            {inProgress ? "换组合并重开" : "开始"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
