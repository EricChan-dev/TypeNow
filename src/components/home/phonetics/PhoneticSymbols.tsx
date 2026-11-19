"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { phonemeAudioUrl, playPhonemeAudio, stopPhonemeAudio } from "@/lib/phoneme-audio"
import { analyzeBlend, playBlend, stopBlend } from "@/lib/phoneme-blend"
import { phonemeFor, splitPhonetic } from "@/lib/phonetic-split"

/**
 * 可点的音标串：每个音素单独一格，点一下发那个音。
 *
 * ── 播的到底是什么（2026-11 变了口径）────────────────────────────
 * 以前播的是**例词**：`ʃ` → sheep。那时没有单音素材，而有道 TTS 念一个 `ʃ`
 * 只会念成字母音（实测返回 1.9KB 的近空音频），比不念更误导。
 *
 * 现在有 48 条自录单音（`src/lib/phoneme-audio.ts`），所以**优先播那个音本身**，
 * 提示条显示「清辅音 · 单音」。只有该音素缺音频时才回落成播例词，并在提示条里
 * 写明「例 sheep」—— 两种情况的提示条不同，用户不会误以为听到的是孤立单音。
 *
 * ── 为什么点击要 stopPropagation ────────────────────────────────
 * 这四处宿主里，音标串都嵌在"整块可点"的容器内（练习页词卡整块点开词条弹层、
 * 查词结果整块可点）。不拦住冒泡的话，点音标会顺带把弹层也打开。
 */

export type PhoneticSize = "xs" | "sm" | "md" | "lg" | "xl" | "card"

export interface PhoneticSymbolsProps {
  /** 原始音标串，带不带 `/ /`、`[ ]` 都行 */
  text: string
  size?: PhoneticSize
  /** 用哪种口音念例词（美音 youyating / 英音 youxiaoying，与查词页同一套） */
  accent?: "us" | "uk"
  /** 放大视图用：每个音素下面标出它的名字（长元音、清辅音…） */
  showLabels?: boolean
  className?: string
  /**
   * 点过的音素保持选中（点下一个才换），默认跟随提示条一起在 HINT_MS 后消失。
   *
   * 为什么要这个开关：提示条（「清辅音 · 单音」）是**一次性的播报**，看完就该走；
   * 选中态是**状态**，回答的是"我刚点的是哪个音"。练习页单词卡片把音标放大成
   * 独立一行后，一排符号长得像，1.8 秒闪一下就没了，用户回头找不到自己点的是谁。
   * 别的宿主（词本、查词、回顾屏）沿用短闪，避免留下一个不知道从哪来的高亮。
   */
  persist?: boolean
  /**
   * 只展示拆解后的音标，不响应点击、也不渲染「拼读」。
   *
   * 单词卡 / 查词 / 词本这些「看词」场景只要静态音标 + 整词朗读；
   * 音标教学页仍保持可点，让用户听单个音素。
   */
  readOnly?: boolean
  /**
   * 传了单词原文就渲染「拼读」小按钮：逐音 → 整词，见 `lib/phoneme-blend`。
   *
   * 为什么显式传而不是从 `text` 反推词：音标串里没有词形（`naʊ` 对应 now 还是
   * knowledge 的某个音，无从知道），而第三段要念的正是那个词。
   * 不传就等于关掉拼读——音标详情页那种"只是看符号"的场景不需要它。
   */
  blendWord?: string
}

const SIZE_CLASS: Record<PhoneticSize, string> = {
  xs: "text-[11px]",
  sm: "text-sm",
  md: "text-base",
  lg: "text-2xl",
  /** 练习页单词卡片专用：音标是那一屏的「主标题」，要压过词头 */
  xl: "text-[32px]",
  /**
   * 练习页单词卡片（2026-11-19 改版）：音标跟在词头后面同一行，
   * 所以不再是「主标题」而是一个注释 —— 但也不能退回 12px 那种看不清的尺寸。
   * 20px 相对词头（约 34px）约 0.58 倍，读得清又不抢字。
   */
  card: "text-[20px]",
}

const LABEL_CLASS: Record<PhoneticSize, string> = {
  xs: "text-[8px]",
  sm: "text-[9px]",
  md: "text-[10px]",
  lg: "text-[11px]",
  xl: "text-[13px]",
  card: "text-[10px]",
}

/** 提示条存活时长：够看清「例 bee」，又不至于赖在屏幕上 */
const HINT_MS = 1800

export function PhoneticSymbols({
  text,
  size = "sm",
  accent = "us",
  showLabels = false,
  className = "",
  persist = false,
  readOnly = false,
  blendWord,
}: PhoneticSymbolsProps) {
  const tokens = splitPhonetic(text)
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [hint, setHint] = useState<{ key: string; label: string } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  /**
   * 拼读计划。`null` = 这段音标拼不了（多音节 / 缺素材 / 少于两个音），
   * 此时**不渲染按钮**——摆一个点了没用的按钮比没有更糟。
   */
  const blendPlan = useMemo(
    () => (blendWord ? analyzeBlend(text) : null),
    [blendWord, text],
  )
  /** 正在拼读到第几步；`steps.length` = 正在念整词；`null` = 没在拼读 */
  const [blendStep, setBlendStep] = useState<number | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current)
      // 组件被卸载（关弹层、换词条）时把正在响的单音掐掉，否则声音会留在真空里
      stopPhonemeAudio()
      // 拼读是一条长序列，光停单音拦不住后面的整词
      stopBlend()
    }
  }, [])

  const runBlend = useCallback(() => {
    if (!blendPlan || !blendWord) return
    // 再点一次 = 取消，避免"想停停不下来"
    if (blendStep !== null) {
      stopBlend()
      setBlendStep(null)
      return
    }
    if (timer.current) clearTimeout(timer.current)
    setHint(null)
    setActiveKey(null)
    void playBlend(blendPlan, {
      word: blendWord,
      accent,
      onStep: (index) => setBlendStep(index),
    })
  }, [accent, blendPlan, blendStep, blendWord])

  /** 拼读正在念的那个音素，落在 `tokens` 的哪个下标上 */
  const blendTokenIndex =
    blendPlan && blendStep !== null && blendStep < blendPlan.steps.length
      ? blendPlan.steps[blendStep]?.tokenIndex ?? null
      : null

  const play = useCallback(
    (key: string, _raw: string, ipa: string) => {
      const phoneme = phonemeFor(ipa)
      if (!phoneme) return

      // 清掉上一条计时器，否则连点几个音素时前一个的定时器会把新的高亮抹掉
      if (timer.current) clearTimeout(timer.current)
      setActiveKey(key)
      timer.current = setTimeout(() => {
        // 选中态是"我刚点的是哪个音"，persist 时留着（点下一个才换）；
        // 提示条是一次性播报，两种模式都让它走。
        if (!persist) setActiveKey(null)
        setHint(null)
      }, HINT_MS)

      /** 兜底路径：没有单音素材，或素材加载失败时，播这个音素的首个例词。 */
      const speakExample = () => {
        const example = phoneme.examples?.[0]
        if (!example) return
        setHint({ key, label: `${phoneme.name} · 例 ${example.word}` })
        void globalSpeak(example.word, {
          youdaoVoice: accent === "us" ? "youyating" : "youxiaoying",
          count: 1,
        })
      }

      const audioUrl = phonemeAudioUrl(ipa)
      if (audioUrl) {
        // 提示条先按"单音"显示；若加载失败会由 speakExample 改写成"例 xxx"。
        setHint({ key, label: `${phoneme.name} · 单音` })
        playPhonemeAudio(audioUrl, speakExample)
      } else {
        speakExample()
      }
    },
    [accent, persist],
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
        const isActive = activeKey === key || i === blendTokenIndex

        if (readOnly) {
          return (
            <span
              key={key}
              aria-label={`音标 ${ipa}`}
              className="phonetic-symbol inline-flex min-h-[1.9em] items-center justify-center rounded px-0.5"
            >
              <span className="flex flex-col items-center leading-none">
                <span>{token.raw}</span>
                {showLabels && phoneme ? (
                  <span className={`mt-1 font-sans ${LABEL_CLASS[size]} opacity-50`}>{phoneme.name}</span>
                ) : null}
              </span>
            </span>
          )
        }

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
            className={`phonetic-symbol inline-flex items-center justify-center rounded px-1 min-h-[1.9em] transition-colors ${
              phoneme ? "cursor-pointer hover:bg-sky-500/15" : "cursor-default"
            } ${isActive ? "is-active bg-sky-500/25 text-sky-600 dark:text-sky-300" : ""}`}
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

      {!readOnly && blendPlan && blendWord ? (
        <button
          type="button"
          onClick={(e) => {
            // 同音素按钮：宿主整块可点，别让拼读顺带打开词条弹层
            e.stopPropagation()
            runBlend()
          }}
          aria-label={`拼读 ${blendWord}：${blendPlan.steps.map((s) => s.ipa).join(" → ")} → ${blendWord}`}
          title={`逐音拼读：${blendPlan.steps.map((s) => s.ipa).join(" → ")} → ${blendWord}`}
          className={`ml-1 shrink-0 self-center rounded-full border px-1.5 py-px font-sans text-[10px] leading-tight transition-colors ${
            blendStep !== null
              ? "border-sky-500/60 bg-sky-500/20 text-sky-600 dark:text-sky-300"
              : "border-border/70 text-muted-foreground hover:border-sky-500/50 hover:text-sky-600 dark:hover:text-sky-300"
          }`}
        >
          {blendStep === null
            ? "拼读"
            : blendStep >= blendPlan.steps.length
              ? "整词…"
              : "拼读…"}
        </button>
      ) : null}

      {hint ? (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1 -translate-x-1/2 whitespace-nowrap rounded bg-foreground/90 px-1.5 py-0.5 font-sans text-[10px] text-background shadow">
          {hint.label}
        </span>
      ) : null}
    </span>
  )
}
