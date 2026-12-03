"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import Image from "next/image"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { Volume2, BookmarkPlus, BookmarkCheck, ChevronDown, ChevronUp, Loader2, X } from "lucide-react"
import { toast } from "sonner"
import { groupSensesByPos, mergeChineseGlosses, wrapPhonetic, type DictSense } from "@/lib/dict-display"
import { PhoneticSymbols } from "@/components/home/phonetics/PhoneticSymbols"
import { PhoneticZoom } from "@/components/home/phonetics/PhoneticZoom"

interface DictResult {
  word: string
  phonetic?: string | null
  phoneticUk?: string | null
  translations?: string[] | null
  pos?: { pos: string; meaning: string }[] | null
  synonyms?: string[] | null
  /** 反义词：接口早就有了，这里以前没接 */
  antonyms?: string[] | null
  /** 词形变化（复数/过去式/过去分词…） */
  forms?: { word: string; tags: string[] }[] | null
  variants?: { text: string; tags: string[] }[] | null
  examples?: { en: string; zh: string }[] | null
  sourceUrl?: string | null
  /**
   * 上游词典一条中文都没有时，由 LLM 生成并缓存的中文释义（形如 `n. 苹果`）。
   *
   * 以前这个字段**没被渲染** —— 接口早就返回了，悬浮卡却只显示英文释义，
   * 用户看到的就是「查出来一堆英文」。2026-11 起它排在中文释义第一位。
   */
  aiTranslations?: string[] | null
  /** 词图（见 lib/word-images）。没有就是 null，**不渲染占位块**。 */
  imageUrl?: string | null
  inWordbook?: boolean
  cached?: boolean
}

interface Props {
  word: string
  sentenceId?: string
  /**
   * 本句中的中文（来自 `sentence.words[]`）。
   *
   * 词典接口的中文常缺（常用词尤其），而句子词表里本来就有 —— 用户反馈
   * 「点击查出来的单词怎么没有中文翻译」，所以这份要排在词典释义前面。
   */
  contextZh?: string | null
  children: React.ReactNode
}

const HOVER_DELAY = 300
const LEAVE_DELAY = 200

/** 浮层宽度。比原来的 340 宽一些：释义/词性/同义词挤在 340px 里会频繁折行。 */
const POPOVER_WIDTH = 380
/** 与可视区域边缘留的空隙 */
const VIEWPORT_MARGIN = 12
/** 浮层与单词之间的间距 */
const ANCHOR_GAP = 10

function clamp(v: number, min: number, max: number): number {
  // max 可能小于 min（窗口比浮层还窄），此时取 min，保证至少左边缘可见
  return Math.max(min, Math.min(v, Math.max(min, max)))
}

export function WordDetailPopover({ word, sentenceId, contextZh, children }: Props) {
  const triggerRef = useRef<HTMLSpanElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)
  const enterTimer = useRef<NodeJS.Timeout | null>(null)
  const leaveTimer = useRef<NodeJS.Timeout | null>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  /** 首次测量完成前先隐藏，避免看到浮层"跳"到正确位置的那一帧 */
  const [placed, setPlaced] = useState(false)
  const [data, setData] = useState<DictResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyBookmark, setBusyBookmark] = useState(false)
  const [busySpeak, setBusySpeak] = useState(false)

  const normalized = word.replace(/[^a-zA-Z' -]/g, "").trim().toLowerCase()

  /**
   * 词性分组。放在渲染之外算一次：data.pos 每次渲染都是同一个引用，
   * 在 JSX 里现算会每次渲染都重建 Map/数组。
   */
  const posGroups = useMemo(
    // 悬浮卡宽度只有 ~360px，每个词性 4 条已到可读上限；
    // 想「尽可能详细」的走详情弹窗（WordDetailCard，20 条）
    () => groupSensesByPos((data?.pos ?? []) as DictSense[], 4),
    [data?.pos],
  )

  /**
   * 中文释义：LLM 生成的那份在前，词典直译在后面兜底。
   *
   * 为什么要合并两份：上游的中文在常用词上经常是空的（实测 the / needs /
   * apple / must / were 一条都没有），而接口早就会用 LLM 补一份却没被渲染。
   */
  const zhGlosses = useMemo(
    () => mergeChineseGlosses(data?.translations, data?.aiTranslations, 4),
    [data?.translations, data?.aiTranslations],
  )

  /**
   * 英文释义默认**折叠**。
   *
   * 用户反馈原话：「现在显示的是英文释义，最好显示中文释义」。中文有了之后，
   * 一大段英文释义挤在卡片里只会把重点冲淡；想要原文的（考研/雅思场景）点开
   * 就有，不用删掉。
   */
  const [showEnglish, setShowEnglish] = useState(false)

  const clearTimers = useCallback(() => {
    if (enterTimer.current) clearTimeout(enterTimer.current)
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
    enterTimer.current = null
    leaveTimer.current = null
  }, [])

  /**
   * 算出浮层应该摆在哪。
   *
   * 旧实现是 `top = rect.top - 12` 再配合 CSS 的 `-translate-y-full`（向上展开），
   * 并且只把**锚点**夹进了可视区（`Math.max(margin, …)`）—— 夹的是单词的坐标，
   * 不是浮层盒子的坐标。于是内容一多，盒子向上溢出屏幕顶部被直接裁掉：
   * 用户看到的是一张缺了上半截的卡片（释义/音标正好在那半截里）。
   *
   * 现在改成按**盒子实际尺寸**摆放，三级优先：
   *   1. 放单词**右侧** —— 横向空间通常比纵向富余，而且不会盖住正在读的句子；
   *   2. 右侧放不下 → 放**下方**；
   *   3. 下方也放不下 → 放**上方**，并且 top 是按盒子高度算出来的真实位置，
   *      不再依赖 translate。
   * 三种情况都用盒子尺寸把 left/top 夹进可视区域，任何窗口大小都不会被裁。
   */
  const computePosition = useCallback(() => {
    const el = triggerRef.current
    const box = popoverRef.current
    if (!el) return

    const rect = el.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    // 首帧还没渲染出盒子时用估算值兜底（下一帧就会用真实尺寸重算）
    const w = box?.offsetWidth || POPOVER_WIDTH
    const h = box?.offsetHeight || 240

    const fitsRight = rect.right + ANCHOR_GAP + w <= vw - VIEWPORT_MARGIN
    const fitsBelow = rect.bottom + ANCHOR_GAP + h <= vh - VIEWPORT_MARGIN

    /**
     * 默认按"右侧"的横向定位算；只有真的放不下右侧时才回到居中对齐
     * （居中对齐在窄窗口下会把 left 夹到边距上，看着更乱）。
     */
    const centeredLeft = clamp(
      rect.left + rect.width / 2 - w / 2,
      VIEWPORT_MARGIN,
      vw - w - VIEWPORT_MARGIN,
    )

    if (fitsRight) {
      setPos({
        top: clamp(rect.top + rect.height / 2 - h / 2, VIEWPORT_MARGIN, vh - h - VIEWPORT_MARGIN),
        left: rect.right + ANCHOR_GAP,
      })
    } else if (fitsBelow) {
      setPos({
        top: rect.bottom + ANCHOR_GAP,
        left: centeredLeft,
      })
    } else {
      // 上方：即使 fitsAbove 为 false 也选它，因为此时只有上方还有空间，
      // 后面的 maxHeight 会让内容可滚动而不是被裁掉
      setPos({
        top: clamp(rect.top - ANCHOR_GAP - h, VIEWPORT_MARGIN, vh - h - VIEWPORT_MARGIN),
        left: centeredLeft,
      })
    }
    setPlaced(true)
  }, [])

  const fetchWord = useCallback(async () => {
    if (!normalized) return
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/dict/word?word=${encodeURIComponent(normalized)}`)
      if (!res.ok) {
        const j = await res.json().catch(() => ({}))
        setError(j.error === "not_found" ? "未收录" : "查询失败")
        setData({ word: normalized, inWordbook: !!j.inWordbook })
      } else {
        const j: DictResult = await res.json()
        setData(j)
      }
    } catch {
      setError("网络错误")
    } finally {
      setLoading(false)
    }
  }, [normalized])

  const isTouchLike = () =>
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: none), (pointer: coarse)").matches

  const handleEnter = () => {
    if (isTouchLike()) return
    clearTimers()
    enterTimer.current = setTimeout(() => {
      setPlaced(false)
      // 先开再测：位置要在浮层真正渲染出来之后才量得准（见下面的 useLayoutEffect）
      setOpen(true)
      if (!data) fetchWord()
    }, HOVER_DELAY)
  }

  const handleLeave = () => {
    if (isTouchLike()) return
    clearTimers()
    leaveTimer.current = setTimeout(() => setOpen(false), LEAVE_DELAY)
  }

  const handleTriggerClick = (e: React.MouseEvent) => {
    e.stopPropagation()
    clearTimers()
    setOpen((prev) => {
      const next = !prev
      if (next) {
        setPlaced(false)
        if (!data) void fetchWord()
      }
      return next
    })
  }

  const handlePopoverEnter = () => {
    if (leaveTimer.current) clearTimeout(leaveTimer.current)
  }

  /**
   * 摆位。用 useLayoutEffect 而不是 useEffect：它在浏览器绘制**之前**执行，
   * 所以"先隐藏、量完再定位"这个过程用户看不到，不会出现浮层先闪现在错误位置
   * 再跳过去的抖动。
   *
   * 依赖里带上 loading/data：加载完成后盒子会从"查询中…"长成完整内容，
   * 尺寸变了必须重算，否则高度按加载态算出来的位置会不准。
   */
  useLayoutEffect(() => {
    if (!open) return
    computePosition()
    // 内容异步到达后再量一次，确保以最终尺寸定位
  }, [open, loading, data, error, computePosition])

  useEffect(() => {
    if (!open) return
    const onScroll = () => computePosition()
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return
      }
      clearTimers()
      setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      clearTimers()
      setOpen(false)
    }
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", onScroll)
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", onScroll)
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open, computePosition, clearTimers])

  useEffect(() => () => clearTimers(), [clearTimers])

  /**
    * 朗读这个单词。
    *
    * 走全局的 globalSpeak，而不是自己 POST /api/youdao/tts ——
    * 原来那条请求**不带 voiceName**，后端就回落到它自己的默认音色（youxiaomei），
    * 于是"自动念整句"与"悬浮卡片念单词"是两个人的声音。
    * 现在统一读用户的 TTS 设置，并且会先停掉正在播的那一段。
    */
  async function speak() {
    if (!normalized || busySpeak) return
    setBusySpeak(true)
    try {
      const ok = await globalSpeak(normalized)
      if (!ok) toast.error("朗读失败")
    } finally {
      setBusySpeak(false)
    }
  }

  async function toggleBookmark() {
    if (!normalized || busyBookmark || !data) return
    setBusyBookmark(true)
    try {
      if (data.inWordbook) {
        const res = await fetch(`/api/wordbook?word=${encodeURIComponent(normalized)}`, { method: "DELETE" })
        if (!res.ok) throw new Error("delete failed")
        setData({ ...data, inWordbook: false })
        toast.success("已移出单词本")
      } else {
        const res = await fetch("/api/wordbook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ word: normalized, sourceSentenceId: sentenceId }),
        })
        if (!res.ok) throw new Error("add failed")
        setData({ ...data, inWordbook: true })
        toast.success("已加入单词本")
      }
    } catch {
      toast.error("操作失败")
    } finally {
      setBusyBookmark(false)
    }
  }

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        onClick={handleTriggerClick}
        className="inline-block"
      >
        {children}
      </span>

      {open && (
        <div
          ref={popoverRef}
          onMouseEnter={handlePopoverEnter}
          onMouseLeave={handleLeave}
          /*
            不再用 -translate-y-full 做"向上展开"：translate 让 CSS 位置与
            JS 计算出的 top 之间隔了一层语义，夹取可视区域时极易算错（旧实现
            就是只夹了锚点坐标，导致内容一多就从屏幕顶部被裁掉）。
            现在 top/left 就是盒子的最终位置，配合 useLayoutEffect 里的真实尺寸测量。

            maxHeight + overflow-y-auto：极长的词条（词性+释义+同义词+例句）
            在矮窗口里也不会溢出屏幕，而是内部滚动。
            width 用 CSS 变量兜底到 max-w，窄屏时不会超出可视宽度。
          */
          className="fixed z-[70] overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card/97 backdrop-blur-md shadow-2xl text-foreground"
          style={{
            top: pos.top,
            left: pos.left,
            width: POPOVER_WIDTH,
            maxWidth: `calc(100vw - ${VIEWPORT_MARGIN * 2}px)`,
            maxHeight: `calc(100dvh - ${VIEWPORT_MARGIN * 2}px)`,
            visibility: placed ? "visible" : "hidden",
          }}
        >
          {/*
            词图：贴顶满宽，负 margin 抵消下面容器 p-4 的内边距。

            **必须用 aspect-[16/9] 预留高度**，不能让 img 自己撑开：
            这个浮层的 top/left 是按渲染后的真实尺寸算的（见上面 useLayoutEffect），
            图片是晚于 data 到达的，如果它加载完才撑高，浮层会先按小尺寸定位、
            再突然变高，向上展开时就会盖住被点的那个单词。
          */}
          {data?.imageUrl && (
            <div className="relative -mx-4 -mt-4 mb-1 aspect-[16/9] overflow-hidden rounded-t-2xl bg-foreground/5">
              <Image
                src={data.imageUrl}
                alt={data.word}
                fill
                sizes={`${POPOVER_WIDTH}px`}
                className="object-cover"
              />
            </div>
          )}

          <div className="p-4 flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-2xl font-bold">{data?.word ?? normalized}</span>
                {(data?.phonetic || data?.phoneticUk) && (
                  <div className="flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground font-mono">
                    {data.phonetic && (
                      <span className="inline-flex items-center gap-1">
                        美 <PhoneticSymbols text={wrapPhonetic(data.phonetic, "slash")} size="xs" accent="us" readOnly />
                      </span>
                    )}
                    {data.phoneticUk && (
                      <span className="inline-flex items-center gap-1">
                        英 <PhoneticSymbols text={wrapPhonetic(data.phoneticUk, "slash")} size="xs" accent="uk" readOnly />
                      </span>
                    )}
                    {/* 12px 的音素在手机上点不准，给一个放大的门（见 PhoneticZoom） */}
                    <PhoneticZoom
                      word={data?.word ?? normalized}
                      phoneticUs={data?.phonetic}
                      phoneticUk={data?.phoneticUk}
                    />
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={speak}
                  disabled={busySpeak}
                  title="朗读"
                  aria-label="朗读"
                  className="shrink-0 w-9 h-9 rounded-full bg-foreground/10 hover:bg-foreground/20 flex items-center justify-center transition-colors disabled:opacity-50"
                >
                  {busySpeak ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearTimers()
                    setOpen(false)
                  }}
                  title="关闭"
                  aria-label="关闭"
                  className="shrink-0 w-9 h-9 rounded-full bg-foreground/8 hover:bg-foreground/18 text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {loading && (
              <div className="flex items-center justify-center py-6 text-muted-foreground/70 text-sm gap-2">
                <Loader2 className="h-4 w-4 animate-spin" /> 查询中…
              </div>
            )}

            {!loading && error && (
              <div className="text-center text-muted-foreground text-sm py-4">{error}</div>
            )}

            {!loading && !error && data && (
              <>
                {contextZh && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">
                      本句中的意思
                    </span>
                    <div className="text-[13px] text-foreground/85 leading-relaxed">{contextZh}</div>
                  </div>
                )}

                {zhGlosses.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">中文释义</span>
                    <div className="text-[13px] text-foreground/85 leading-relaxed">
                      {zhGlosses.join("；")}
                    </div>
                  </div>
                )}

                {/*
                  词性用**中文**，并且**按词性分组**。

                  原来是把上游的 (partOfSpeech, definition) 平铺最多 5 条：
                    · partOfSpeech 是英文单词（noun / adverb / pronoun…），
                      没登记中文就原样露出来 —— 用户看到的 "pronoun" 就是它；
                    · 一个词通常只有 2 个词性，但每个词性下有 2~4 条义项，
                      平铺后同一词性重复出现，看起来像"一个单词有那么多词性"；
                    · definition 是**英文句子**（"On the day after the present day."），
                      和上面的「中文释义」混在一起，中英对不上。

                  分组之后：每个词性只出现一次、中文标签在前，它下面挂最多 2 条释义。
                  释义保留英文是**如实标注**——那是词典原文，我们没有离线翻译能力，
                  所以把标题写成「词性 · 英文释义」，让人一眼知道这块本来就是英文，
                  而不是"中文没显示出来"。
                */}
                {posGroups.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    {/*
                      英文释义**默认折叠**。用户要的是中文释义；英文原文对
                      考研/雅思用户仍有价值，所以保留成一行可展开的入口，而不是删掉。
                    */}
                    <button
                      type="button"
                      onClick={() => setShowEnglish((v) => !v)}
                      className="self-start flex items-center gap-1 text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold hover:text-foreground/80 transition-colors"
                      aria-expanded={showEnglish}
                    >
                      {showEnglish ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                      英文释义（{posGroups.reduce((n, g) => n + g.meanings.length, 0)}）
                    </button>
                    {showEnglish && (
                      <div className="flex flex-col gap-2 max-h-52 overflow-y-auto pr-1">
                        {posGroups.map((g) => (
                          <div key={g.pos || "none"} className="flex flex-col gap-0.5">
                            <span className="self-start shrink-0 px-2 py-0.5 rounded bg-brand/20 text-brand-strong text-[11px] font-semibold">
                              {g.text}
                            </span>
                            {g.meanings.map((m, i) => (
                              <span key={i} className="text-[12px] text-foreground/70 leading-snug">
                                {m}
                              </span>
                            ))}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {data.synonyms && data.synonyms.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">同义词</span>
                    <div className="flex flex-wrap gap-1.5">
                      {data.synonyms.slice(0, 8).map((s) => (
                        <span key={s} className="text-[11px] px-2 py-0.5 rounded-full bg-foreground/8 text-foreground/70">{s}</span>
                      ))}
                    </div>
                  </div>
                )}

                {data.antonyms && data.antonyms.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">反义词</span>
                    <div className="flex flex-wrap gap-1.5">
                      {data.antonyms.slice(0, 8).map((s) => (
                        <span key={s} className="text-[11px] px-2 py-0.5 rounded-full bg-rose-500/12 text-rose-300/90">{s}</span>
                      ))}
                    </div>
                  </div>
                )}

                {data.forms && data.forms.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">词形变化</span>
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[12px]">
                      {data.forms.slice(0, 8).map((f) => (
                        <span key={f.word}>
                          {f.tags.length > 0 && (
                            <span className="text-muted-foreground/70 mr-1">{f.tags.join("/")}</span>
                          )}
                          <span className="text-foreground/80 font-medium">{f.word}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {data.examples && data.examples.length > 0 && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] uppercase tracking-wider text-muted-foreground/70 font-semibold">例句</span>
                    <div className="flex flex-col gap-1.5">
                      {data.examples.slice(0, 3).map((ex, i) => (
                        <div key={i} className="text-[12px] text-foreground/70 leading-snug pl-2 border-l-2 border-emerald-500/30">
                          {ex.en}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <button
              onClick={toggleBookmark}
              disabled={busyBookmark || !data}
              className={`w-full py-2 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                data?.inWordbook
                  ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                  : "bg-brand/85 text-white hover:bg-brand"
              } disabled:opacity-50`}
            >
              {busyBookmark ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : data?.inWordbook ? (
                <BookmarkCheck className="h-4 w-4" />
              ) : (
                <BookmarkPlus className="h-4 w-4" />
              )}
              {data?.inWordbook ? "已在单词本（点击移除）" : "加入单词本"}
            </button>
          </div>
        </div>
      )}
    </>
  )
}
