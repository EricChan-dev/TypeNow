"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { phonemeFor, splitPhonetic } from "@/lib/phonetic-split"

/**
 * 可点的音标串：每个音素单独一格，点一下发那个音。
 *
 * ── 为什么点出来的是一整个例词，而不是"单音" ──────────────────────
 * 我们没有 48 个音素的独立音频（有道 TTS 念一个 `ʃ` 只会念成字母，比不念更糟），
 * 所以点音素时播的是这个音素的**首个例词**（`ʃ` → sheep）—— 这也是 48 音标页
 * 一直以来的口径（"点开听示例词"）。例词会跟着提示条显示出来，用户不会以为
 * 自己听到的是孤立单音。
 *
 * ── 为什么点击要 stopPropagation ────────────────────────────────
 * 这四处宿主里，音标串都嵌在"整块可点"的容器内（练习页词卡整块点开词条弹层、
 * 查词结果整块可点）。不拦住冒泡的话，点音标会顺带把弹层也打开。
 */

export type PhoneticSize = "xs" | "sm" | "md" | "lg"

export interface PhoneticSymbolsProps {
  /** 原始音标串，带不带 `/ /`、`[ ]` 都行 */
  text: string
  size?: PhoneticSize
  /** 用哪种口音念例词（美音 youyating / 英音 youxiaoying，与查词页同一套） */
  accent?: "us" | "uk"
  /** 放大视图用：每个音素下面标出它的名字（长元音、清辅音…） */
  showLabels?: boolean
  className?: string
}

const SIZE_CLASS: Record<PhoneticSize, string> = {
  xs: "text-[11px]",
  sm: "text-sm",
  md: "text-base",
  lg: "text-2xl",
}

const LABEL_CLASS: Record<PhoneticSize, string> = {
  xs: "text-[8px]",
  sm: "text-[9px]",
  md: "text-[10px]",
  lg: "text-[11px]",
}

/** 提示条存活时长：够看清「例 bee」，又不至于赖在屏幕上 */
const HINT_MS = 1800

export function PhoneticSymbols({
  text,
  size = "sm",
  accent = "us",
  showLabels = false,
  className = "",
}: PhoneticSymbolsProps) {
  const tokens = splitPhonetic(text)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [hint, setHint] = useState<{ key: string; label: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const play = useCallback(
    (key: string, raw: string, ipa: string) => {
      const phoneme = phonemeFor(ipa)
      const example = phoneme?.examples?.[0]
      if (!phoneme || !example) return

      // 清掉上一条计时器，否则连点几个音素时前一个的定时器会把新的高亮抹掉
      if (timer.current) clearTimeout(timer.current)
      setActiveKey(key)
      setHint({ key, label: `${phoneme.name} · 例 ${example.word}` })
      timer.current = setTimeout(() => {
        setActiveKey(null)
        setHint(null)
      }, HINT_MS)

      void globalSpeak(example.word, {
        youdaoVoice: accent === "us" ? "youyating" : "youxiaoying",
        count: 1,
      })
    },
    [accent],
  )

  if (!tokens.length) return null

  return (
    <span
      className={`relative inline-flex flex-wrap items-baseline gap-y-0.5 font-mono ${SIZE_CLASS[size]} ${className}`}
    >
      {tokens.map((token, i) => {
        const key = `${i}-${token.raw}`

        if (token.kind === "break" || token.kind === "unknown") {
          return (
            <span key={key} className="opacity-60">
              {token.raw}
            </span>
          )
        }
        if (token.kind === "stress") {
          return (
            <span key={key} className="opacity-70">
              {token.raw}
            </span>
          )
        }

        const ipa = token.ipa ?? token.raw
        const phoneme = phonemeFor(ipa)
        const isActive = activeKey === key

        return (
          <button
            key={key}
            type="button"
            // 有音素数据才可点；没有的（生僻附加符号）当普通文本，避免点了没反应
            disabled={!phoneme}
            aria-label={
              phoneme ? `音标 ${ipa}，${phoneme.name}，点击听例词 ${phoneme.examples?.[0]?.word ?? ""}` : `音标 ${ipa}`
            }
            title={phoneme ? `${ipa} ${phoneme.name}（${phoneme.mnemonic}）· 例：${phoneme.examples?.[0]?.word ?? ""}` : ipa}
            onClick={(e) => {
              // 宿主整块可点（打开词条弹层），别让点音标顺带把弹层也打开
              e.stopPropagation()
              play(key, token.raw, ipa)
            }}
            className={`inline-flex items-center justify-center rounded px-1 min-h-[1.9em] transition-colors ${
              phoneme ? "cursor-pointer hover:bg-sky-500/15" : "cursor-default"
            } ${isActive ? "bg-sky-500/25 text-sky-600 dark:text-sky-300" : ""}`}
          >
            <span className="flex flex-col items-center leading-none">
              <span>{token.raw}</span>
              {showLabels && phoneme ? (
                <span className={`mt-1 font-sans ${LABEL_CLASS[size]} opacity-50`}>{phoneme.name}</span>
              ) : null}
            </span>
          </button>
        )
      })}

      {hint ? (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 -translate-x-1/2 whitespace-nowrap rounded bg-foreground/90 px-1.5 py-0.5 font-sans text-[10px] text-background shadow">
          {hint.label}
        </span>
      ) : null}
    </span>
  )
}
