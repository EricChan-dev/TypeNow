"use client"

import { useState } from "react"
import { posText } from "@/lib/pos-labels"
import type { Word, Phonetic } from "@/types"
import { WordDetailPopover } from "./WordDetailPopover"
import { wrapPhonetic } from "@/lib/dict-display"
import { getPosColor } from "@/lib/pos-color"
import { PhoneticSymbols } from "@/components/home/phonetics/PhoneticSymbols"
import { PhoneticZoom } from "@/components/home/phonetics/PhoneticZoom"

/**
 * 展示用的音标。
 *
 * 一律包进 `/ /`（IPA 惯例）：库里存的 phonetic 大多是 `{uk, us}` 且**不带斜杠**，
 * 直接渲染出来是一串光秃秃的音标符号，看着不像音标也不像单词。
 * wrapPhonetic 是幂等的，所以词典接口那份本就带斜杠的不会被包成 `//x//`。
 *
 * 传 `"slash"`：这里是「给这一句话注音」，所有词要长一个样；
 * 库里少数方括号写法（`[wɒt]`）也统一成斜杠，别和斜杠词混排（见 dict-display）。
 *
 * 没音标时返回一个空格（不是空串）：这一列是 grid 的一行，返回空串会让
 * 词块高度塌陷、整行文字上下跳动。
 */
export function phoneticDisplay(phonetic: Word["phonetic"]): string {
  if (!phonetic) return " "
  if (typeof phonetic === "string") return wrapPhonetic(phonetic, "slash") || " "
  // {uk, us} object — 默认显示英式，hover 显示美式
  return wrapPhonetic(phonetic.uk || phonetic.us, "slash") || " "
}

function phoneticAlt(phonetic: Word["phonetic"]): string | null {
  if (!phonetic || typeof phonetic === "string") return null
  if (!phonetic.us || phonetic.us === phonetic.uk) return null
  // hover 提示里的美式音标同样包斜杠，保持与主显示一致
  return wrapPhonetic(phonetic.us, "slash")
}

/** 取美式原文（放大弹层要分口音列出来，所以不能只给拼好的显示串） */
function rawUs(phonetic: Word["phonetic"]): string | null {
  if (!phonetic) return null
  return typeof phonetic === "string" ? phonetic : phonetic.us ?? null
}

/** 取英式原文；字符串形态没有独立英式，交给调用方回落 */
function rawUk(phonetic: Word["phonetic"]): string | null {
  if (!phonetic || typeof phonetic === "string") return null
  return phonetic.uk ?? null
}

interface CompletedSentenceProps {
  words: Word[]
  small?: boolean
  sentenceId?: string
  /** 「显示音标」开关（默认 true）。练习页回顾屏在 practice-shell 里，由 hide-phonetics
   *  类经 practice.css 控制；复习屏不在 practice-shell 里，由调用方显式传入同一偏好。 */
  showPhonetics?: boolean
}

export function CompletedSentence({ words, small, sentenceId, showPhonetics = true }: CompletedSentenceProps) {
  const [hovered, setHovered] = useState<number | null>(null)

  const phoneticClass = small ? "text-sm" : "text-lg"
  const wordClass    = small ? "text-3xl" : "text-5xl"
  const labelClass   = small ? "text-[11px]" : "text-[13px]"
  const gapClass     = small ? "gap-x-2 gap-y-3" : "gap-x-5 gap-y-6"

  return (
    <div className={`flex flex-wrap justify-center items-end ${gapClass}`}>
      {words.map((word, i) => {
        const isPunct = word.pos === "标点"
        const isHov   = hovered === i && !isPunct

        if (isPunct) {
          return (
            <div key={i} className="flex flex-col items-center gap-1.5 self-end pb-1">
              {!small && <span className="invisible text-lg">.</span>}
              <span className={`${wordClass} font-bold text-foreground/70`}>{word.english}</span>
              {!small && <span className="invisible text-[13px]">.</span>}
              {!small && <span className="invisible text-[13px]">.</span>}
            </div>
          )
        }

        const wordBlock = (
          <div
            className="relative flex flex-col items-center gap-1.5"
            onMouseEnter={() => !small && setHovered(i)}
            onMouseLeave={() => !small && setHovered(null)}
          >
            {/* Phonetic — 兼容 string 和 {uk,us}。关闭时用 invisible 保位：返回空串
                会让词块高度塌陷、整行文字上下跳动（同 phoneticDisplay 的注释口径） */}
            <span
              className={`${phoneticClass} text-foreground/45 font-mono leading-none${showPhonetics ? "" : " invisible"}`}
              title={phoneticAlt(word.phonetic) ? `美式: ${phoneticAlt(word.phonetic)}` : undefined}
            >
              {/* 音素逐格可点：点 `ʊ` 只发 ʊ 的例词，见 PhoneticSymbols。
                  没音标时保留那个空格 —— 这一列塌了整行字会上下跳（见上方注释）。 */}
              {(() => {
                const p = phoneticDisplay(word.phonetic)
                if (!p.trim()) return p
                return (
                  <span className="inline-flex items-center gap-0.5">
                    <PhoneticSymbols text={p} size={small ? "xs" : "md"} readOnly />
                    {/* 11–16px 的音素在手机上点不准，旁边给一个「音标放大」入口：
                        24px 音素 + 名字 + 大点击区，见 PhoneticZoom */}
                    <PhoneticZoom
                      word={word.english}
                      phoneticUs={rawUs(word.phonetic)}
                      phoneticUk={rawUk(word.phonetic)}
                    />
                  </span>
                )
              })()}
            </span>

            {/* Word chip */}
            <span
              className={`${wordClass} font-bold text-white leading-snug rounded-xl px-3 py-0.5 transition-all duration-150 select-none cursor-pointer ${
                isHov ? "brightness-125 scale-105" : ""
              }`}
              style={{ backgroundColor: getPosColor(word.pos) }}
            >
              {word.english}
            </span>

            {/* POS label */}
            <span className={`${labelClass} font-semibold text-foreground/60 mt-0.5 bg-foreground/10 border border-foreground/10 rounded-full px-2.5 py-0.5`}>
              {posText(word.pos)}
            </span>

            {/* Chinese */}
            <span className={`${labelClass} font-medium text-foreground/75`}>
              {word.chinese || ""}
            </span>
          </div>
        )

        if (small) return <div key={i}>{wordBlock}</div>

        return (
          <WordDetailPopover
            key={i}
            word={word.english}
            sentenceId={sentenceId}
            // 句子词表里已经有中文，直接带给浮层 —— 词典那边对常用词经常没有中文
            contextZh={(word.definition || word.chinese || "").trim() || null}
          >
            {wordBlock}
          </WordDetailPopover>
        )
      })}
    </div>
  )
}
