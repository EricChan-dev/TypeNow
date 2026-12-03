"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { KEYBOARD_ROWS, type KeyCap } from "@/lib/fingering"
import { playError, playTyping } from "@/lib/sfx"
import { buildWordPhoneticMap, phoneticForToken } from "@/lib/slot-phonetics"
import type { Word } from "@/types"

/**
 * 指法练习（打字教练）—— 按参考实现的练习页还原（用户要求完全一致）：
 *
 * 视觉与交互按参考实现的实测行为：
 *   1. 打字行 40px/700，词组不折行；打对字符用主题色（`--fg-accent-ink`）、
 *      打错原地标红 #ff0055（不闪掉，打对才恢复）、未打（含空格标点）opacity .6；
 *      当前字符下 3.43px 高主题色光标线 1s step-end 闪烁，空格永不挂光标；
 *   2. 空格/标点不入期望序列（自动跳过，光标只在字母间移动）；大小写不敏感
 *      比对（参考语义：双方 toUpperCase 后比对，Caps Lock 开着也判对）；
 *   3. DOM 键盘（参考实现的键盘行布局）：只有 26 个字母带 data-key，
 *      下一键键帽用主题色（`--fg-accent`）常亮（keyActive），打错的那个键帽红
 *      #ef4444 闪 400ms（keyError，闪的是按下去的键，不是期望键）；
 *      ⚠️ 主题色 2026-11 从参考实现的紫 #7e79f7 改成站内品牌蓝（用户要求），
 *      规则见 fingering-practice.css 顶部变量块；
 *   4. 键盘上方双手姿势 SVG 覆盖层（vkeyboardhand hand.svg，MIT）：定位按
 *      参考实现公式（宽 = 键盘宽×1.3、scaleX(1.24)、A 键中心上移 200×比例），
 *      姿势切换 = 击键手摆 hand-<字母>，另一只手保持自然中立姿势。
 *
 * 交互模型：整句英文逐字母输入，按对前进、按错原地红 + 错键帽闪红，
 * Backspace 回退一格（清当前 + 上一格状态），打完整句定格 600ms 再回调 ——
 * 外壳（DictationPractice.handleFingeringResult）记进度并自动进下一句。
 *
 * 键盘监听挂 `window` 而不是输入框：本模式没有 `<input>`。⌘/Ctrl/Alt 组合
 * 放行（外壳全局快捷键）；isComposing / e.repeat 守卫照旧。
 *
 * 音效沿用听写同一套（playTyping/playError），typeof 守卫防 chunk 重启瞬间的
 * undefined import。
 */
const sfxTyping = () => { const f = playTyping; if (typeof f === "function") f() }
const sfxError = () => { const f = playError; if (typeof f === "function") f() }

/** 打错的键帽红闪亮多久（参考实现 keyError 400ms）。 */
const ERROR_FLASH_MS = 400
/** 打完整句的定格时长（ms），之后才回调 onResult。 */
const DONE_HOLD_MS = 600
/** 移动端隐藏输入框的哨兵值：靠它捕获 Android 软键盘 Backspace（空框不触发 onChange）。 */
const MOBILE_INPUT_SENTINEL = " "

/** hand.svg 静态资源路径（public/fingering/hand.svg）。 */
const HAND_SVG_URL = "/fingering/hand.svg"
/** 姿势组 g@id 的统一前缀（vkeyboardhand hand.svg 的命名约定）。 */
const HAND_PREFIX = "hand-"
const HAND_NEUTRAL_LEFT = "neutral-left"
const HAND_NEUTRAL_RIGHT = "neutral-right"

/* 参考实现手部定位公式的常量（实测原值）。 */
/** hand.svg 设计宽（viewBox 0 0 716.3 380）。 */
const HAND_DESIGN_W = 716.3
/** SVG 渲染宽 = 键盘宽 × 1.3。 */
const HAND_SCALE_BASE = 1.3
/** left = 键盘left − 覆盖层left + 50 − (T−键盘宽)/2。 */
const HAND_LEFT_NUDGE = 50
/** top = A 键中心 Y − 200 × 缩放比。 */
const HAND_TOP_ANCHOR = 200
/** 额外横向拉伸 scaleX(1.24)，transformOrigin center top。 */
const HAND_EXTRA_SCALE_X = 1.24

/**
 * 模块级缓存：hand.svg 整页只需 fetch+解析一次，句间/重挂共享同一模板。
 * 注入时克隆（cloneNode），模板本身不被组件改到 —— 重挂直接再来一份。
 */
let handSvgTemplate: SVGSVGElement | null = null
let handSvgPromise: Promise<SVGSVGElement | null> | null = null

function loadHandSvg(): Promise<SVGSVGElement | null> {
  if (handSvgTemplate) return Promise.resolve(handSvgTemplate)
  if (!handSvgPromise) {
    handSvgPromise = fetch(HAND_SVG_URL)
      .then((res) => (res.ok ? res.text() : Promise.reject(new Error(`hand.svg ${res.status}`))))
      .then((raw) => {
        const doc = new DOMParser().parseFromString(raw, "image/svg+xml")
        // lib.dom 把 documentElement 定型成 HTMLElement，svg 文档得断言回来。
        const svg = doc.documentElement as unknown as SVGSVGElement
        if (svg.nodeName.toLowerCase() !== "svg") throw new Error("hand.svg 解析失败")
        // 剥掉它自带的 <style>（.st0~.st5 是全文档规则，会外泄污染页面），
        // 配色规则由 fingering-practice.css 收敛在 .fg-hands 之下重写，
        // 主题换色也在那里做。可见性从此完全由 inline style 驱动。
        svg.querySelector("style")?.remove()
        svg.removeAttribute("id")
        // 只隐藏「有 id 的姿势组」：hand.svg 里还有一大批无 id 的结构 <g>
        //（Illustrator 导出的分组壳），动它们会把整个姿势一起藏掉。
        svg.querySelectorAll("g[id]").forEach((g) => {
          ;(g as SVGGraphicsElement).style.display = "none"
        })
        handSvgTemplate = svg
        return svg
      })
      .catch(() => {
        // 资产加载失败不阻塞打字：覆盖层留空，键盘高亮仍然完整可用。
        handSvgPromise = null
        return null
      })
  }
  return handSvgPromise
}

/** 把一串姿势组 id 应用到覆盖层 svg：不在名单里的姿势组一律隐藏（只动有 id 的组）。 */
function applyPose(svg: Element, ids: string[]): void {
  const wanted = new Set(ids.map((id) => HAND_PREFIX + id))
  svg.querySelectorAll("g[id]").forEach((g) => {
    ;(g as SVGGraphicsElement).style.display = wanted.has(g.id) ? "inline" : "none"
  })
}

/** 参考实现左手字母集（vkeyboardhand/参考实现同源划分）。 */
const LEFT_LETTERS: ReadonlySet<string> = new Set("qwertasdfgzxcvb".split(""))

/**
 * 下一字符 → 应显示的姿势组（参考实现 Hands.pose 语义）：
 *   - 字母：击键手摆 hand-<小写字母>，另一只手保持自然中立姿势；
 *   - 空格/标点/无句：双手自然中立（参考实现空格自动跳过，不给拇指姿势）。
 */
function poseGroupsFor(ch: string | null | undefined): string[] {
  const lower = ch?.toLowerCase() ?? ""
  if (!/^[a-z]$/.test(lower)) return [HAND_NEUTRAL_LEFT, HAND_NEUTRAL_RIGHT]
  return LEFT_LETTERS.has(lower)
    ? [lower, HAND_NEUTRAL_RIGHT]
    : [lower, HAND_NEUTRAL_LEFT]
}

/** 打字行 token：词（不折行）或空格段；chars 带原文下标供状态表查询。 */
interface LineToken {
  word: boolean
  chars: { char: string; index: number }[]
}

/** 把句子切成词/空格 token（按空格分段，词内不折行）。 */
function tokenize(text: string): LineToken[] {
  const tokens: LineToken[] = []
  let cur: LineToken | null = null
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const isSpace = ch === " "
    if (!cur || cur.word === isSpace) {
      cur = { word: !isSpace, chars: [] }
      tokens.push(cur)
    }
    cur.chars.push({ char: ch, index: i })
  }
  return tokens
}

/** 字符状态：0 未打（opc6）/ 1 打对（青）/ 2 打错（原地红）。 */
type CharStatus = 1 | 2

export function FingeringPractice({
  text,
  words,
  showPhonetics = false,
  hideAnswer = false,
  paused = false,
  onResult,
  showKeyboard = true,
}: {
  /** 本句英文原文。逐字母就是打它（空格/标点自动跳过不录入）。 */
  text: string
  /** 本句词表，用于逐词音标（`words[].phonetic`）。 */
  words?: Word[] | null
  /** 是否在每个单词下显示音标。缺音标的词留白，不占位造假。 */
  showPhonetics?: boolean
  /**
   * 隐藏答案：把英文打字行整体高斯模糊（音标一起模糊，避免泄题）。
   * 由外壳底栏的「隐藏答案 / 显示答案」按钮切换。
   */
  hideAnswer?: boolean
  /** 外壳的暂停态。暂停期间的击键一律忽略（那条击键本身用于恢复练习）。 */
  paused?: boolean
  /** 整句打完回调。correct 恒为 true（打错不结束句子），第二参是本句累计打错次数。 */
  onResult: (correct: boolean, mistakeCount: number) => void
  /** 是否显示屏幕键盘与手位图。关掉后只留打字行，靠实体键盘盲打。 */
  showKeyboard?: boolean
}) {
  /** 字符下标 → 打字状态（只录字母；2=原地红，参考实现语义）。 */
  const [statuses, setStatuses] = useState<ReadonlyMap<number, CharStatus>>(new Map())
  /** 期望序列游标：已打对的字母数（letterIdxs 的下标）。 */
  const [cursor, setCursor] = useState(0)
  const [mistakes, setMistakes] = useState(0)
  const [done, setDone] = useState(false)
  // 打错的键帽红闪（keyError）。带自增 id：同一键连错两次也要重放动画。
  const [errorFlash, setErrorFlash] = useState<{ key: string; id: number } | null>(null)

  const cursorRef = useRef(0)
  const mistakesRef = useRef(0)
  const doneRef = useRef(false)
  const pausedRef = useRef(paused)
  const textRef = useRef(text)
  const onResultRef = useRef(onResult)
  const errorTimerRef = useRef<number | null>(null)
  const doneTimerRef = useRef<number | null>(null)
  const flashIdRef = useRef(0)
  const handsRef = useRef<HTMLDivElement>(null)
  const kbRef = useRef<HTMLDivElement>(null)
  const mobileInputRef = useRef<HTMLInputElement>(null)
  const imeComposingRef = useRef(false)
  const resizeRafRef = useRef(0)
  const [mobileFocused, setMobileFocused] = useState(false)
  const [mobileInputValue, setMobileInputValue] = useState(MOBILE_INPUT_SENTINEL)

  pausedRef.current = paused
  textRef.current = text
  onResultRef.current = onResult

  /** 逐词音标查表：按归一化词形查，标点/大小写不影响。 */
  const wordPhonetics = useMemo(() => buildWordPhoneticMap(words), [words])

  /** 期望序列：句子里全部字母的下标（空格/标点自动跳过）。 */
  const letterIdxs = useMemo(() => {
    const idxs: number[] = []
    for (let i = 0; i < text.length; i++) {
      if (/[a-z]/i.test(text[i])) idxs.push(i)
    }
    return idxs
  }, [text])
  const letterIdxsRef = useRef(letterIdxs)
  letterIdxsRef.current = letterIdxs

  /** 打字行 token（词/空格段）。 */
  const tokens = useMemo(() => tokenize(text), [text])

  /** 当前期望字符（null = 已打完/无句）。 */
  const nextChar = done || cursor >= letterIdxs.length ? null : text[letterIdxs[cursor]]
  const nextCharRef = useRef(nextChar)
  nextCharRef.current = nextChar

  /** 当前光标落在哪个字符上（-1 = 打完了）。 */
  const cursorCharIndex = done || cursor >= letterIdxs.length ? -1 : letterIdxs[cursor]

  // 暂停或弹窗打开时主动失焦，避免手机软键盘遮挡弹窗。
  useEffect(() => {
    if (paused) mobileInputRef.current?.blur()
  }, [paused])

  // 卸载时清掉所有在途定时器：组件是按句重挂的（外壳用 key 换句），
  // 不清的话 600ms 后的 onResult 会打到已经卸载的句子上下文上。
  useEffect(() => {
    return () => {
      if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current)
      if (doneTimerRef.current !== null) window.clearTimeout(doneTimerRef.current)
      if (resizeRafRef.current) window.cancelAnimationFrame(resizeRafRef.current)
    }
  }, [])

  /** 处理一次退格：清当前 + 上一格状态，游标回退一格。 */
  const processBackspace = () => {
    if (doneRef.current || pausedRef.current) return
    if (cursorRef.current > 0) {
      // 参考实现语义：清当前 + 上一格状态，游标回退一格。
      // cursor 必须在 updater 外捕获：updater 由 React 在重渲染时才执行，
      // 那时 cursorRef 已被下面 -1，读到的会是回退后的值（删错两格的元凶）。
      const cur = cursorRef.current
      const idxs = letterIdxsRef.current
      setStatuses((prev) => {
        const m = new Map(prev)
        m.delete(idxs[cur])
        m.delete(idxs[cur - 1])
        return m
      })
      cursorRef.current -= 1
      setCursor(cursorRef.current)
    }
  }

  /** 处理单个英文字母输入（桌面 keydown 与移动端软键盘 onChange 共用）。 */
  const processLetter = (letter: string) => {
    if (doneRef.current || pausedRef.current) return
    if (!/^[a-zA-Z]$/.test(letter)) return
    const idx = letterIdxsRef.current[cursorRef.current]
    if (idx === undefined) return
    const expected = textRef.current[idx]
    // 参考实现语义：大小写不敏感比对（双方 toUpperCase 后比较），
    // Caps Lock 开着 / Shift 没松都不会误报。
    if (letter.toLowerCase() === expected.toLowerCase()) {
      // 对：原地转青，游标前进。
      setStatuses((prev) => {
        const m = new Map(prev)
        m.set(idx, 1)
        return m
      })
      cursorRef.current += 1
      setCursor(cursorRef.current)
      sfxTyping()
      if (cursorRef.current >= letterIdxsRef.current.length) {
        doneRef.current = true
        setDone(true)
        doneTimerRef.current = window.setTimeout(
          () => onResultRef.current(true, mistakesRef.current),
          DONE_HOLD_MS,
        )
      }
      return
    }
    // 错：字符原地标红（游标不动，打对才前进），打错的那个键帽红闪 400ms。
    mistakesRef.current += 1
    setMistakes(mistakesRef.current)
    setStatuses((prev) => {
      const m = new Map(prev)
      m.set(idx, 2)
      return m
    })
    sfxError()
    setErrorFlash({ key: letter.toLowerCase(), id: ++flashIdRef.current })
    if (errorTimerRef.current !== null) window.clearTimeout(errorTimerRef.current)
    errorTimerRef.current = window.setTimeout(() => setErrorFlash(null), ERROR_FLASH_MS)
  }

  // 全局键监听：只挂一次（refs 兜住变化的状态）。
  // 焦点落在移动端辅助输入框时，字母/退格由输入框自身事件处理，避免桌面端点击句子后双触发。
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (doneRef.current || pausedRef.current) return
      // ⌘/Ctrl/Alt 组合放行 —— 它们属于外壳的全局快捷键。
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.target === mobileInputRef.current) return
      if (e.isComposing) return
      if (e.key === "Backspace") {
        e.preventDefault()
        processBackspace()
        return
      }
      if (e.repeat) return
      // 参考实现语义：只收字母键 —— 空格/标点/其它键一律忽略
      //（空格自动跳过，不需要也不允许敲）。
      if (!/^[a-zA-Z]$/.test(e.key)) return
      processLetter(e.key)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 参考实现手部定位公式：宽/left/top/scaleX 全部运行时算（带缩放归一，修复小屏错位）。 */
  const positionHands = (svgArg?: SVGElement) => {
    const overlay = handsRef.current
    const svg = svgArg ?? overlay?.querySelector("svg")
    const kb = kbRef.current
    if (!overlay || !svg || !kb) return
    const a = kb.querySelector<HTMLElement>('[data-key="A"]')
    if (!a) return
    const kbRect = kb.getBoundingClientRect()
    const ovRect = overlay.getBoundingClientRect()
    const aRect = a.getBoundingClientRect()
    const kbWidth = kb.offsetWidth
    if (!kbWidth) return
    const scale = kbRect.width / kbWidth || 1
    svg.setAttribute("preserveAspectRatio", "xMidYMin meet")
    const x = kbWidth / HAND_DESIGN_W
    const w = kbWidth * HAND_SCALE_BASE
    const st = (svg as SVGGraphicsElement).style
    st.position = "absolute"
    st.width = `${w}px`
    st.left = `${(kbRect.left - ovRect.left) / scale + HAND_LEFT_NUDGE - (w - kbWidth) / 2}px`
    st.top = `${(aRect.top + aRect.height / 2 - ovRect.top) / scale - HAND_TOP_ANCHOR * x}px`
    st.transformOrigin = "center top"
    st.transformBox = "fill-box"
    st.transform = `scaleX(${HAND_EXTRA_SCALE_X})`
  }

  // 覆盖层：挂载时加载 hand.svg 模板并克隆注入，随后定位 + 摆当前姿势。
  useEffect(() => {
    let alive = true
    void loadHandSvg().then((tpl) => {
      if (!alive || !tpl || !handsRef.current) return
      const svg = tpl.cloneNode(true) as SVGSVGElement
      handsRef.current.replaceChildren(svg)
      positionHands(svg)
      applyPose(svg, poseGroupsFor(nextCharRef.current))
    })
    return () => { alive = false }
    // 仅挂载时注入；姿势更新走下面那个 effect。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 下一键变化 → 重摆姿势（参考实现 watch TypeingNextChar）。
  useEffect(() => {
    const svg = handsRef.current?.querySelector("svg")
    if (svg) applyPose(svg, poseGroupsFor(nextChar))
  }, [nextChar])

  // 视口变化 → 下一帧重新定位（参考实现 resize 同款 rAF 节流）。
  useEffect(() => {
    const onResize = () => {
      if (resizeRafRef.current) window.cancelAnimationFrame(resizeRafRef.current)
      resizeRafRef.current = window.requestAnimationFrame(() => positionHands())
    }
    window.addEventListener("resize", onResize)
    return () => {
      window.removeEventListener("resize", onResize)
      if (resizeRafRef.current) {
        window.cancelAnimationFrame(resizeRafRef.current)
        resizeRafRef.current = 0
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 键帽状态类：下一键常亮紫（keyActive）+ 打错的键红闪（keyError）。 */
  const keyStateClass = (cap: KeyCap): string => {
    const cls: string[] = []
    if (cap.key) {
      const upper = cap.key.toUpperCase()
      if (nextChar && upper === nextChar.toUpperCase()) cls.push("fg-key-active")
      if (errorFlash && upper === errorFlash.key.toUpperCase()) cls.push("fg-key-error")
    }
    return cls.join(" ")
  }

  /** 打字行字符渲染：状态类 + 当前字符换光标线（空格/标点永不挂光标）。 */
  const renderChar = ({ char, index }: { char: string; index: number }) => {
    const st = statuses.get(index)
    const isCursor = index === cursorCharIndex
    const stateCls = st === 1 ? "fg-char-hit" : st === 2 ? "fg-char-miss" : "fg-char-future"
    const isSpace = char === " "
    return (
      <span key={index} className="fg-char-cell">
        <span className={`fg-char-item ${isSpace ? "fg-space-item" : stateCls}`}>
          {isSpace ? "\u00A0" : char}
        </span>
        {isCursor ? <span className="fg-cursor" /> : <span className="fg-linegap" />}
      </span>
    )
  }

  return (
    <div
      className="fingering-practice"
      data-pos={cursor}
      data-mistakes={mistakes}
      data-done={done || undefined}
    >
      {/* 目标句区：参考实现 .flex1 容器 + .line 打字行 */}
      <div className="fg-type-area">
        {/*
          移动端原生输入框覆盖在打字区上：
          - 手机/平板点击句子任意位置都会同步聚焦并唤起系统键盘（iOS 要求由用户手势同步触发）；
          - type="text" + inputMode="email" + lang="en" 让 iOS / Android 默认弹起英文 QWERTY 键盘且保留空格键；
          - 用单空格哨兵捕获 Android 软键盘退格与逐字母输入。
        */}
        <input
          ref={mobileInputRef}
          className="fg-mobile-input"
          type="text"
          inputMode="email"
          lang="en"
          enterKeyHint="send"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          data-form-type="other"
          data-lpignore="true"
          data-1p-ignore="true"
          data-bwignore="true"
          aria-label="学习模式英文打字输入"
          value={mobileInputValue}
          onFocus={(e) => {
            setMobileFocused(true)
            const len = e.currentTarget.value.length
            try {
              e.currentTarget.setSelectionRange(len, len)
            } catch {}
          }}
          onBlur={() => {
            imeComposingRef.current = false
            setMobileFocused(false)
            setMobileInputValue(MOBILE_INPUT_SENTINEL)
          }}
          onCompositionStart={() => {
            imeComposingRef.current = true
          }}
          onCompositionEnd={(e) => {
            imeComposingRef.current = false
            const raw = e.currentTarget.value
            setMobileInputValue(MOBILE_INPUT_SENTINEL)
            if (doneRef.current || pausedRef.current) return
            const added = raw.startsWith(MOBILE_INPUT_SENTINEL)
              ? raw.slice(MOBILE_INPUT_SENTINEL.length)
              : raw.replaceAll(MOBILE_INPUT_SENTINEL, "")
            // 仅当上屏内容为纯 ASCII 英文字母时才逐字录入，忽略中文候选词防报错音
            if (!/^[a-zA-Z]+$/.test(added)) return
            for (const ch of added) {
              processLetter(ch)
              if (doneRef.current) break
            }
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey || e.metaKey || e.altKey) return
            if (e.nativeEvent.isComposing || imeComposingRef.current) return
            if (e.key === "Backspace") {
              e.preventDefault()
              e.stopPropagation()
              processBackspace()
              return
            }
            if (/^[a-zA-Z]$/.test(e.key)) {
              e.stopPropagation()
            }
          }}
          onChange={(e) => {
            const raw = e.currentTarget.value
            if (imeComposingRef.current) {
              setMobileInputValue(raw)
              return
            }
            setMobileInputValue(MOBILE_INPUT_SENTINEL)
            if (doneRef.current || pausedRef.current) return
            if (raw.length === 0) {
              processBackspace()
              return
            }
            const added = raw.startsWith(MOBILE_INPUT_SENTINEL)
              ? raw.slice(MOBILE_INPUT_SENTINEL.length)
              : raw.replaceAll(MOBILE_INPUT_SENTINEL, "")
            for (const ch of added) {
              if (/^[a-zA-Z]$/.test(ch)) {
                processLetter(ch)
                if (doneRef.current) break
              }
            }
          }}
        />
        <div
          className={`fg-line${showPhonetics ? " has-word-phonetics" : ""}${hideAnswer ? " is-answer-hidden" : ""}`}
          aria-label={hideAnswer ? "英文答案已隐藏" : `要打字的英文句子：${text}`}
        >
          {tokens.map((tok, ti) =>
            tok.word ? (
              <span key={ti} className={`fg-word-group${showPhonetics ? " has-phonetic" : ""}`}>
                {showPhonetics ? (
                  <span className="fg-word-chars">{tok.chars.map(renderChar)}</span>
                ) : (
                  tok.chars.map(renderChar)
                )}
                {showPhonetics ? (
                  <span className="fg-word-phonetic" aria-hidden="true">
                    {phoneticForToken(wordPhonetics, tok.chars.map((c) => c.char).join("")) ||
                      "\u00A0"}
                  </span>
                ) : null}
              </span>
            ) : (
              <span key={ti} className="fg-space-group">{tok.chars.map(renderChar)}</span>
            ),
          )}
        </div>
        {!mobileFocused && !done ? (
          <div className="fg-tap-hint" aria-hidden="true">
            轻点上方句子唤起英文键盘输入
          </div>
        ) : null}
      </div>

      {showKeyboard && (
      <div className="fg-kb-outer">
        <div className="fg-keyboard-area" aria-hidden="true">
          {/* 双手姿势覆盖层：hand.svg 在挂载时注入（见 loadHandSvg）。 */}
          <div className="fg-hands" ref={handsRef} />
          <div className="fg-keyboard" ref={kbRef}>
            {KEYBOARD_ROWS.map((row, r) => (
              <div key={r} className="fg-kb-row">
                {row.map((cap, c) => {
                  const cls = ["fg-key", keyStateClass(cap)].filter(Boolean).join(" ")
                  return (
                    <div key={c} className="fg-keyitem">
                      <div
                        className={cls}
                        style={{ width: cap.w }}
                        data-key={cap.key ? cap.key.toUpperCase() : undefined}
                      >
                        {cap.label ? <span className="fg-key-char">{cap.label.toUpperCase()}</span> : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      )}
    </div>
  )
}
