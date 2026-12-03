"use client"

import { useRef, useState, type ReactNode } from "react"
import { AuthLink } from "@/components/layout/AuthLink"

interface HeroSentence {
  cn: string
  en: string
  ipa: string
  words: readonly string[]
  punct: string
}

const HERO_SENTENCES: readonly HeroSentence[] = [
  {
    cn: "早餐准备好了。",
    en: "Breakfast is ready.",
    ipa: "/ˈbrekfəst ɪz ˈredi/",
    words: ["Breakfast", "is", "ready"],
    punct: ".",
  },
  {
    cn: "好久不见！",
    en: "Long time no see!",
    ipa: "/lɒŋ taɪm nəʊ siː/",
    words: ["Long", "time", "no", "see"],
    punct: "!",
  },
  {
    cn: "放轻松，慢慢来。",
    en: "Take it easy.",
    ipa: "/teɪk ɪt ˈiːzi/",
    words: ["Take", "it", "easy"],
    punct: ".",
  },
] as const

function cleanWord(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z']/g, "")
}

/**
 * 落地页首屏听写试敲组件（纯键盘输入，不放点选词块）。
 */
export function DictationHeroDemo({ puzzleSlot }: { puzzleSlot: ReactNode }) {
  const [tab, setTab] = useState<"dictation" | "puzzle">("dictation")
  const [idx, setIdx] = useState(0)
  const item = HERO_SENTENCES[idx] ?? HERO_SENTENCES[0]

  const [inputs, setInputs] = useState<string[]>(() => item.words.map(() => ""))
  const [status, setStatus] = useState<"idle" | "correct" | "wrong">("idle")
  const [peek, setPeek] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const inputRefs = useRef<Array<HTMLInputElement | null>>([])

  const solved = status === "correct"

  function speakSentence(text: string) {
    setSpeaking(true)
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel()
        const u = new SpeechSynthesisUtterance(text)
        u.lang = "en-US"
        u.rate = 0.92
        u.onend = () => setSpeaking(false)
        u.onerror = () => setSpeaking(false)
        window.speechSynthesis.speak(u)
        window.setTimeout(() => setSpeaking(false), 2400)
        return
      }
    } catch {
      /* 浏览器禁音时降级为声波视觉动效 */
    }
    window.setTimeout(() => setSpeaking(false), 1400)
  }

  function loadSentence(nextIdx: number) {
    const nextItem = HERO_SENTENCES[nextIdx] ?? HERO_SENTENCES[0]
    setIdx(nextIdx)
    setInputs(nextItem.words.map(() => ""))
    setStatus("idle")
    setPeek(false)
    window.setTimeout(() => {
      inputRefs.current[0]?.focus()
    }, 0)
  }

  function evaluate(nextInputs: string[]) {
    const allFilled = nextInputs.every((v) => v.trim().length > 0)
    if (!allFilled) {
      setStatus("idle")
      return
    }
    const allOk = nextInputs.every(
      (v, i) => cleanWord(v) === cleanWord(item.words[i] ?? ""),
    )
    setStatus(allOk ? "correct" : "wrong")
  }

  function handleWordChange(wordIdx: number, raw: string) {
    if (solved) return
    const val = raw.replace(/\s+/g, "")
    const next = [...inputs]
    next[wordIdx] = val
    setInputs(next)

    const expected = item.words[wordIdx] ?? ""
    if (cleanWord(val) === cleanWord(expected) && wordIdx + 1 < item.words.length) {
      inputRefs.current[wordIdx + 1]?.focus()
    }
    evaluate(next)
  }

  function handleKeyDown(wordIdx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === " ") {
      e.preventDefault()
      if (wordIdx + 1 < item.words.length) {
        inputRefs.current[wordIdx + 1]?.focus()
      } else {
        evaluate(inputs)
      }
      return
    }
    if (e.key === "Enter") {
      e.preventDefault()
      evaluate(inputs)
      return
    }
    if (e.key === "Backspace" && !inputs[wordIdx] && wordIdx > 0) {
      e.preventDefault()
      inputRefs.current[wordIdx - 1]?.focus()
    }
    if (e.key === "ArrowUp") {
      e.preventDefault()
      setPeek((v) => !v)
    }
  }

  function focusFirstAvailableSlot() {
    if (solved) return
    const emptyIdx = inputs.findIndex((v) => !v.trim())
    const targetIdx = emptyIdx === -1 ? inputs.length - 1 : emptyIdx
    inputRefs.current[targetIdx]?.focus()
  }

  function resetCurrent() {
    setInputs(item.words.map(() => ""))
    setStatus("idle")
    setPeek(false)
    window.setTimeout(() => {
      inputRefs.current[0]?.focus()
    }, 0)
  }

  return (
    <div className="hero-demo-box">
      <div className="main-top">
        <div className="hero-mode-tabs" role="tablist" aria-label="首屏试玩模式切换">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "dictation"}
            className={`hero-mode-tab${tab === "dictation" ? " is-on" : ""}`}
            onClick={() => setTab("dictation")}
          >
            🎧 听写试敲
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "puzzle"}
            className={`hero-mode-tab${tab === "puzzle" ? " is-on" : ""}`}
            onClick={() => setTab("puzzle")}
          >
            🧩 词块拼图
          </button>
        </div>
        <span className="stat">
          {tab === "dictation" ? `第 ${idx + 1}/${HERO_SENTENCES.length} 句 · 键盘输入试练` : "点词块拼句子"}
        </span>
      </div>

      {tab === "puzzle" ? (
        puzzleSlot
      ) : (
        <div className="dh-body">
          <div className="dh-prompt-row">
            <div>
              <p className="cn-line">{item.cn}</p>
              <p className="en-line">
                {peek || solved ? `${item.en}  ${item.ipa}` : `音标提示：${item.ipa}`}
              </p>
            </div>
            <div className="dh-tools">
              <button
                type="button"
                className={`dh-audio-btn${speaking ? " is-playing" : ""}`}
                onClick={() => speakSentence(item.en)}
              >
                <span>🔊</span>
                <span>{speaking ? "朗读中…" : "听发音"}</span>
              </button>
              <button
                type="button"
                className="dh-ghost-btn"
                onClick={() => setPeek((v) => !v)}
              >
                {peek ? "隐藏答案" : "看答案"}
              </button>
            </div>
          </div>

          {/* 纯键盘输入听写词格（点空白区域自动聚焦第一个待输入词格） */}
          <div
            className={`dh-slots${status === "wrong" ? " shake" : ""}`}
            onClick={(e) => {
              if (e.target === e.currentTarget) focusFirstAvailableSlot()
            }}
          >
            {item.words.map((expected, wIdx) => {
              const val = inputs[wIdx] ?? ""
              const wordOk = solved || (status === "wrong" && cleanWord(val) === cleanWord(expected))
              const wordBad = status === "wrong" && !wordOk
              const defaultPlaceholder =
                wIdx === 0 && inputs.every((x) => !x)
                  ? `敲入单词 (${expected.length}字母)`
                  : "_".repeat(expected.length)
              return (
                <input
                  key={`${idx}-${wIdx}`}
                  ref={(el) => {
                    inputRefs.current[wIdx] = el
                  }}
                  type="text"
                  inputMode="email"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  value={val}
                  disabled={solved}
                  placeholder={peek ? expected : defaultPlaceholder}
                  aria-label={`输入第 ${wIdx + 1} 个单词`}
                  style={{
                    width:
                      wIdx === 0 && inputs.every((x) => !x) && !peek
                        ? Math.max(132, expected.length * 14 + 34)
                        : Math.max(76, expected.length * 14 + 30),
                  }}
                  className={`dh-slot-input${solved ? " is-solved" : wordOk ? " is-ok" : wordBad ? " is-bad" : ""}`}
                  onChange={(e) => handleWordChange(wIdx, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(wIdx, e)}
                />
              )
            })}
            <span className="dh-punct">{item.punct}</span>
          </div>

          {/* 答对小咪庆祝条 / 输入快捷键说明 */}
          <div className="dh-foot" aria-live="polite">
            {solved ? (
              <div className="dh-win-banner">
                <div className="dh-win-left">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/mimi/mimi-sit-static.png" alt="" aria-hidden className="dh-mimi" />
                  <span>🎉 敲对啦！手耳脑一起过一遍，这句已经刻进记忆里喵～</span>
                </div>
                <div className="dh-win-actions">
                  <button
                    type="button"
                    className="dh-ghost-btn"
                    onClick={() => loadSentence((idx + 1) % HERO_SENTENCES.length)}
                  >
                    换一句再敲 ↻
                  </button>
                  <AuthLink className="dh-login-cta" cta="landing_hero_dictation_win">
                    登录解锁 700+ 课 →
                  </AuthLink>
                </div>
              </div>
            ) : (
              <div className="demo-foot" style={{ margin: 0, width: "100%" }}>
                {status === "wrong" ? (
                  <span className="fb bad">✕ 标红的词拼写不对，可直接修改或点「看答案」对照</span>
                ) : (
                  <span className="fb hint">⌨️ 点击上方输入框直接敲英文 · 空格下一词 · Enter 提交</span>
                )}
                <div style={{ marginLeft: "auto", display: "flex", gap: 12 }}>
                  {(inputs.some(Boolean) || status === "wrong") && (
                    <button type="button" className="reset" onClick={resetCurrent}>
                      重置
                    </button>
                  )}
                  <button
                    type="button"
                    className="reset"
                    onClick={() => loadSentence((idx + 1) % HERO_SENTENCES.length)}
                  >
                    换一句 ↻
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
