"use client"

import { useState, type CSSProperties } from "react"
import {
  PracticeModeShowcase,
  type ShowcaseModeId,
} from "@/components/common/PracticeModeShowcase"
import { PRACTICE_MODE_LABELS, type PracticeMode } from "@/lib/practice-mode"

export interface LandingPracticeCardItem {
  mode: PracticeMode
  showcaseId: ShowcaseModeId
  pill: string
  pillStyle: CSSProperties
  desc: string
}

/**
 * 落地页 #features 区块：四种练法卡片 + 五大模式实时动态展板联动。
 *
 * 点击任意练法卡片即可把下方动态展板切到对应模式的实时动画，
 * 取代原本静态过时的黑底截图条（.shot-strip）。
 */
export function LandingFeaturesBoard({
  cards,
}: {
  cards: readonly LandingPracticeCardItem[]
}) {
  const [activeMode, setActiveMode] = useState<ShowcaseModeId>("dictation")

  return (
    <div className="lv2-features-board">
      <div className="features">
        {cards.map((m) => {
          const isCurrent = activeMode === m.showcaseId
          return (
            <article
              key={m.mode}
              className={`mode-card is-text lv2-clickable-card${isCurrent ? " is-selected" : ""}`}
              onClick={() => setActiveMode(m.showcaseId)}
            >
              <div className="txt">
                <div className="lv2-card-top">
                  <span className="pill" style={m.pillStyle}>
                    {m.pill}
                  </span>
                  <span className="lv2-preview-tag">
                    {isCurrent ? "● 正在下方演示" : "点击看动效 →"}
                  </span>
                </div>
                <h3 className="h3">{PRACTICE_MODE_LABELS[m.mode]}</h3>
                <p>{m.desc}</p>
              </div>
            </article>
          )
        })}
      </div>

      {/* 动态展板：与登录页同源的高清微缩界面动画（含指法键盘与视频跟练共 5 种展示） */}
      <div className="lv2-showcase-wrap">
        <PracticeModeShowcase
          variant="landing"
          activeMode={activeMode}
          onModeChange={setActiveMode}
        />
      </div>
    </div>
  )
}
