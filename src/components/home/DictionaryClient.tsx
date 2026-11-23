"use client"

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react"
import Image from "next/image"
import {
  ArrowLeft, BookmarkCheck, BookmarkPlus, History, Loader2, RefreshCw, Search, Trash2, Volume2,
} from "lucide-react"
import { toast } from "sonner"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { groupSensesByPos, mergeChineseGlosses, wrapPhonetic, type DictSense } from "@/lib/dict-display"
import { PhoneticSymbols } from "@/components/home/phonetics/PhoneticSymbols"
import { PhoneticZoom } from "@/components/home/phonetics/PhoneticZoom"
import { cn } from "@/lib/utils"
import { WordDetailsSections } from "@/components/home/word-details/WordDetailsSections"
import type { WordDetails } from "@/lib/word-details"

interface DictResult {
  word: string
  phonetic?: string | null
  phoneticUk?: string | null
  translations?: string[] | null
  /** 上游无中文时由 LLM 生成并缓存的中文释义（形如 "n. 猫"） */
  aiTranslations?: string[] | null
  pos?: DictSense[] | null
  synonyms?: string[] | null
  examples?: { en: string; zh: string }[] | null
  /** 词图（见 lib/word-images）。没有就是 null，不渲染占位。 */
  imageUrl?: string | null
  inWordbook?: boolean
  /**
   * AI 生成了的「详解」（13 段）。
   *
   * 默认**不**在查词时现生成 —— 查词是高频动作，打开就烧一次 LLM 成本会失控。
   * 命中批量预热过的词直接带回来；没有就让用户点「生成 AI 详解」按需触发
   * （见 `loadDetails`）。
   */
  details?: WordDetails | null
}

/** `/api/words/explore` 的一张词卡 —— 只从「已有 AI 详解」的词里抽 */
interface ExploreWord {
  word: string
  phonetic: string | null
  gloss: string | null
  tag: string | null
  rank: number | null
  /** 词图（见 lib/word-images）；没有就是 null，卡片不渲染图片区 */
  imageUrl: string | null
}

/** 空态给几个可直接点查的示例词 —— 都是能命中词典接口的常用词 */
const EXAMPLE_WORDS = ["adopt", "gravity", "journey", "knowledge"]

const RECENT_KEY = "typenow:dict-recent"
const RECENT_MAX = 12

/** 错误码 → 用户文案（与 /api/dict/word 的返回对齐） */
const ERROR_TEXT: Record<string, string> = {
  not_found: "词典里没有查到这个词，检查一下拼写",
  empty_result: "词典里没有查到这个词，检查一下拼写",
  invalid_word: "请输入英文单词（字母、空格、连字符或撇号）",
  lookup_failed: "查询服务暂时不可用，请稍后再试",
}

/** 与 WordDetailPopover 同一套归一化：只留字母/撇号/空格/连字符并小写 */
function normalizeWord(raw: string): string {
  return raw.replace(/[^a-zA-Z' -]/g, "").trim().toLowerCase()
}

/**
 * 查询历史不是普通 state，而是 localStorage 这个**外部 store**：
 * 用 useSyncExternalStore 订阅，而不是「mount 后 setState 回填」——
 * 后者是 react-hooks/set-state-in-effect 明确反对的模式，且会多一帧渲染。
 * 快照做模块级缓存，保证「store 没变时返回同一引用」这一契约。
 */
const EMPTY_RECENT: string[] = []
let recentCache: string[] | null = null
const recentListeners = new Set<() => void>()

function readRecentFromStorage(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw) as unknown
    return Array.isArray(arr)
      ? arr.filter((w): w is string => typeof w === "string").slice(0, RECENT_MAX)
      : []
  } catch {
    return []
  }
}

function getRecentSnapshot(): string[] {
  if (recentCache === null) recentCache = readRecentFromStorage()
  return recentCache
}

function subscribeRecent(onChange: () => void): () => void {
  recentListeners.add(onChange)
  return () => recentListeners.delete(onChange)
}

function notifyRecent() {
  for (const listener of recentListeners) listener()
}

function pushRecent(word: string) {
  const prev = getRecentSnapshot()
  const next = [word, ...prev.filter((w) => w !== word)].slice(0, RECENT_MAX)
  recentCache = next
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    // 隐私模式等场景写不进就算了 —— 历史只是体验增强，内存态照常生效
  }
  notifyRecent()
}

function clearRecent() {
  recentCache = []
  try {
    localStorage.removeItem(RECENT_KEY)
  } catch {
    // 同上
  }
  notifyRecent()
}

/** 区块小标题 —— 字号/颜色对齐 WordbookClient 的展开详情区 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <span className="ww-sec-title">{title}</span>
      {children}
    </div>
  )
}

/**
 * 查单词页。数据全部来自现成的 `/api/dict/word`（freedictionaryapi 上游 +
 * word_dictionary_cache 全站缓存），本组件只负责查询交互与展示：
 *
 * - 美/英两个口音按钮直接指定有道音色（youyating / youxiaoying），不走用户
 *   TTS 设置 —— 口音按钮的意义就在于「明确的口音」，音标旁边标着美/英；
 * - 查询历史存 localStorage（RECENT_KEY），纯客户端、不上服务端；
 * - 同义词可点击继续查。
 */
export function DictionaryClient() {
  const [input, setInput] = useState("")
  /** 当前查询词。空串表示还没查过（展示引导态）。 */
  const [query, setQuery] = useState("")
  const [data, setData] = useState<DictResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recent = useSyncExternalStore(subscribeRecent, getRecentSnapshot, () => EMPTY_RECENT)
  const [busyBookmark, setBusyBookmark] = useState(false)
  const [detailsBusy, setDetailsBusy] = useState(false)
  /** 正在朗读的口音："us" | "uk" | null */
  const [speaking, setSpeaking] = useState<"us" | "uk" | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  /** 查询序号：清空查询时要能作废「还在飞」的那次请求，否则它回来又把结果盖上去 */
  const reqSeq = useRef(0)
  const [explore, setExplore] = useState<ExploreWord[]>([])
  const [exploreBusy, setExploreBusy] = useState(false)
  /** 首批是否已经回来 —— 用来区分「还没拉」和「真的有 0 个」，前者出骨架屏 */
  const [exploreLoaded, setExploreLoaded] = useState(false)

  // 查单词是「来了就搜」的场景，进页面直接聚焦输入框
  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  /**
   * 「探索单词」的一批随机词。
   *
   * 接口只从 `word_detail_cache` 里 ready 的行抽 —— 这些词点开立刻有完整详解，
   * 不会出现「点一个失望一个」。失败就静默降级成空数组：探索区是锦上添花，
   * 它挂了不该让整个查词页报错。
   */
  /** 「换一批」用；首屏那一次走 effect 里的 IIFE（见下） */
  const loadExplore = useCallback(async () => {
    setExploreBusy(true)
    try {
      const res = await fetch("/api/words/explore?limit=9")
      if (!res.ok) return
      const body = (await res.json().catch(() => ({}))) as { words?: ExploreWord[] }
      if (Array.isArray(body.words)) setExplore(body.words)
    } catch {
      // 静默：保留上一批，避免每次网络抖动都把卡片清空
    } finally {
      setExploreBusy(false)
      setExploreLoaded(true)
    }
  }, [])

  // 进页面拉第一批。写成 effect 内的 async IIFE 而不是复用 loadExplore：
  // 这条规则（react-hooks/set-state-in-effect）只放行「await 之后再 setState」，
  // 而 loadExplore 里首个分支是同步的 setExploreBusy。
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch("/api/words/explore?limit=9")
        if (!res.ok) return
        const body = (await res.json().catch(() => ({}))) as { words?: ExploreWord[] }
        if (!cancelled && Array.isArray(body.words)) setExplore(body.words)
      } catch {
        // 静默：探索区挂了不该影响查词主流程
      } finally {
        if (!cancelled) setExploreLoaded(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  /**
   * 回到「探索单词」九宫格。
   *
   * 之前只有「前进」没有「后退」：一旦查到某个词，`data` 就永远非空，探索区那个
   * `!data` 分支再也进不去，用户只能刷新页面 —— 这就是「查到单词就回不去了」。
   * 现在两条路都能回来：详情页顶部的「返回探索」按钮，以及把输入框删空。
   */
  function backToExplore() {
    // 先作废飞行中的查询，再清状态；顺序反了会把刚清掉的 data 又写回来
    reqSeq.current += 1
    setInput("")
    setQuery("")
    setData(null)
    setError(null)
    setLoading(false)
    setDetailsBusy(false)
    setSpeaking(null)
    inputRef.current?.focus()
  }

  async function search(raw: string) {
    const word = normalizeWord(raw)
    if (!word) {
      setQuery(raw.trim())
      setData(null)
      setError("invalid_word")
      return
    }
    if (word.length > 64) {
      toast.error("单词太长了")
      return
    }
    const seq = ++reqSeq.current
    setQuery(word)
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`/api/dict/word?word=${encodeURIComponent(word)}`)
      const body = (await res.json().catch(() => ({}))) as Partial<DictResult> & { error?: string }
      if (seq !== reqSeq.current) return
      if (!res.ok) {
        setData(null)
        setError(body.error ?? "lookup_failed")
        return
      }
      setData(body as DictResult)
      pushRecent(word)
    } catch {
      if (seq !== reqSeq.current) return
      setData(null)
      setError("lookup_failed")
    } finally {
      // 无论成功/失败都要退出加载态 —— 不然卡片永远被「查询中…」挡住
      if (seq === reqSeq.current) setLoading(false)
    }
  }

  /**
   * 按需生成详解。`?details=1` 是接口侧唯一会打模型的开关（见 `attachWordDetails`），
   * 所以这里单独请求一次，不掺进主查询 —— 主查询必须永远快。
   */
  async function loadDetails() {
    if (!data || detailsBusy) return
    setDetailsBusy(true)
    try {
      const res = await fetch(`/api/dict/word?word=${encodeURIComponent(data.word)}&details=1`)
      const body = (await res.json().catch(() => ({}))) as Partial<DictResult>
      if (body.details) setData((prev) => (prev ? { ...prev, details: body.details } : prev))
      else toast.error("生成失败，稍后再试")
    } catch {
      toast.error("生成失败，稍后再试")
    } finally {
      setDetailsBusy(false)
    }
  }

  async function toggleBookmark() {
    if (!data || busyBookmark) return
    setBusyBookmark(true)
    try {
      if (data.inWordbook) {
        const res = await fetch(`/api/wordbook?word=${encodeURIComponent(data.word)}`, { method: "DELETE" })
        if (!res.ok) throw new Error()
        setData({ ...data, inWordbook: false })
        toast.success("已从单词本移除")
      } else {
        const res = await fetch("/api/wordbook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ word: data.word }),
        })
        if (!res.ok) throw new Error()
        setData({ ...data, inWordbook: true })
        toast.success("已加入单词本")
      }
    } catch {
      toast.error("操作失败")
    } finally {
      setBusyBookmark(false)
    }
  }

  /**
   * 朗读。音色名来自 YOUDAO_EN_VOICES（useTTSSettings）：
   * youyating = 美式·女（默认音色）、youxiaoying = 英式·女。
   */
  async function speak(accent: "us" | "uk") {
    if (!query || speaking) return
    setSpeaking(accent)
    try {
      const ok = await globalSpeak(query, {
        youdaoVoice: accent === "us" ? "youyating" : "youxiaoying",
        count: 1,
      })
      // globalSpeak 如实返回 false 时是浏览器自动播放策略拦截 —— 如实交代
      if (!ok) toast("浏览器未允许自动播放，点击页面后重试")
    } finally {
      setSpeaking(null)
    }
  }

  const phoneticUs = wrapPhonetic(data?.phonetic)
  const phoneticUk = wrapPhonetic(data?.phoneticUk)
  const posGroups = data?.pos ? groupSensesByPos(data.pos, 3) : []
  /** 中文释义：AI 那份排前面，词典直译补在后面，去重（见 `mergeChineseGlosses`）。 */
  const zhGlosses = mergeChineseGlosses(data?.translations, data?.aiTranslations, 6)

  return (
    <div className="h-full overflow-y-auto scrollbar-none ww-page">
      <div className="ww-wrap">
        {/* 头部 —— 对齐 word-warehouse 的小 kicker + 大标题 + 一行说明 */}
        <header className="ww-hero">
          <span className="ww-kicker">Word Warehouse</span>
          <h1 className="ww-title">单词仓库</h1>
          <p className="ww-subtitle">查一个词，看清它的用法、搭配与例句；查过的词会留在下方，随时回来看。</p>
        </header>

        <form onSubmit={(e) => { e.preventDefault(); void search(input) }} className="ww-search">
          <Search className="ww-search__icon" />
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => {
              const next = e.target.value
              setInput(next)
              // 把输入框删空 = 放弃这次查询，回到探索态（手机上点 × 走的就是这条路）
              if (next === "" && (data || error || query)) backToExplore()
            }}
            placeholder="输入英文单词，回车查询"
            aria-label="要查询的英文单词"
            spellCheck={false}
            autoComplete="off"
            className="ww-search__input"
          />
          <button type="submit" disabled={loading || !input.trim()} className="ww-search__submit">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
            搜索
          </button>
        </form>

        {/* 查到词之后的唯一出口：详情与报错两种结果都从这里退回九宫格 */}
        {(data || error) && !loading && (
          <div className="ww-back-row">
            <button type="button" onClick={backToExplore} className="ww-link">
              <ArrowLeft className="h-3.5 w-3.5" />
              返回探索
            </button>
          </div>
        )}

        {recent.length > 0 && (
          <div className="ww-chips">
            <History className="h-3.5 w-3.5 text-indigo-300 shrink-0" />
            {recent.map((w) => (
              <button key={w} type="button" onClick={() => { setInput(w); void search(w) }} className="ww-chip">
                {w}
              </button>
            ))}
            <button
              type="button"
              onClick={clearRecent}
              title="清空查询历史"
              aria-label="清空查询历史"
              className="ww-chip ww-chip--ghost"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20 gap-2 text-[13px] text-indigo-400">
            <Loader2 className="h-4 w-4 animate-spin" /> 查询中…
          </div>
        ) : error ? (
          <div className="ww-error">
            <div className="text-sm font-semibold text-indigo-900">
              {ERROR_TEXT[error] ?? "查询失败，请稍后再试"}
            </div>
            {query && <div className="mt-1 text-xs font-mono text-indigo-300">{query}</div>}
          </div>
        ) : data ? (
          <div className="ww-detail">
            <div className="ww-detail__head">
              {/* 词头：左边单词 + 美/英音标 + 单词本，右边词图。
                  词图原来是贴卡片顶边的整幅 16:9（720×405），比释义还抢眼；
                  2026-11 缩到右栏 280 宽以内 —— 图是辅助记忆，不该压过单词本身。 */}
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-6">
                <div className="min-w-0 flex-1">
                  <h2 className="ww-word">{data.word}</h2>
                  <div className="ww-phon-row">
                    {/* 喇叭管整词，音标逐格管单音 —— 刻意分成两个元素：
                        把可点的音标塞进 button 里会变成嵌套 button，
                        而且点音标会顺带播整词，用户听到的就不是他点的那个符号了。 */}
                    {phoneticUs && (
                      <span className="ww-phon-pill">
                        <button
                          type="button"
                          onClick={() => speak("us")}
                          disabled={speaking !== null}
                          title="播放美式发音"
                          className="ww-phon-pill__btn"
                        >
                          {speaking === "us"
                            ? <Loader2 className="h-3 w-3 animate-spin" />
                            : <Volume2 className="h-3 w-3" />}
                        </button>
                        美 <PhoneticSymbols text={phoneticUs} size="xs" accent="us" readOnly />
                      </span>
                    )}
                    {phoneticUk && (
                      <span className="ww-phon-pill">
                        <button
                          type="button"
                          onClick={() => speak("uk")}
                          disabled={speaking !== null}
                          title="播放英式发音"
                          className="ww-phon-pill__btn"
                        >
                          {speaking === "uk"
                            ? <Loader2 className="h-3 w-3 animate-spin" />
                            : <Volume2 className="h-3 w-3" />}
                        </button>
                        英 <PhoneticSymbols text={phoneticUk} size="xs" accent="uk" readOnly />
                      </span>
                    )}
                    {/* 11px 的音素点不准，给一个放大的门（见 PhoneticZoom） */}
                    <PhoneticZoom word={data?.word ?? ""} phoneticUs={data?.phonetic} phoneticUk={data?.phoneticUk} />
                  </div>

                  <div className="ww-actions">
                    <button
                      type="button"
                      onClick={toggleBookmark}
                      disabled={busyBookmark}
                      className={cn("ww-btn", data.inWordbook && "ww-btn--on")}
                    >
                      {busyBookmark
                        ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        : data.inWordbook
                          ? <BookmarkCheck className="h-3.5 w-3.5" />
                          : <BookmarkPlus className="h-3.5 w-3.5" />}
                      {data.inWordbook ? "已在单词本" : "加入单词本"}
                    </button>
                  </div>
                </div>
                {data.imageUrl && (
                  <div className="relative aspect-[16/9] w-full shrink-0 overflow-hidden rounded-xl bg-indigo-50 sm:w-[46%] sm:max-w-[280px]">
                    <Image
                      src={data.imageUrl}
                      alt={data.word}
                      fill
                      /* 直连 CDN 原图（960×540 WebP，20~40KB，边缘已缓存），不过 next/image 优化器：
                         词图是「查完才出现」的二段内容，优化器要多一次往返（dev 下新宽度首次命中尤其慢），
                         而宽度还得落进 deviceSizes/imageSizes 白名单，改一版尺寸就可能取不到图。 */
                      unoptimized
                      sizes="(max-width: 640px) 100vw, 280px"
                      className="object-cover"
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="ww-detail__body space-y-4">
              {/*
                中文释义：LLM 那份（自带词性）排在词典直译前面，两份合并去重。
                口径与练习页的悬浮卡一致（`mergeChineseGlosses`）—— 同一个接口、
                两个入口显示两种顺序，用户会以为是两个功能。
              */}
              {zhGlosses.length > 0 ? (
                <Section title="中文释义">
                  <div className="text-[14px] text-foreground/85 leading-relaxed">
                    {zhGlosses.join("；")}
                  </div>
                  {(data.translations?.length ?? 0) === 0 && (data.aiTranslations?.length ?? 0) > 0 ? (
                    <div className="text-[11px] text-foreground/40 mt-1">
                      该词词典源无中文，此处为 AI 生成的补充释义
                    </div>
                  ) : null}
                </Section>
              ) : null}

              {posGroups.length > 0 && (
                <Section title="词性 · 释义">
                  <div className="space-y-2.5">
                    {posGroups.map((g, i) => (
                      <div key={i} className="flex gap-2.5 text-[13px]">
                        {/* 不加 uppercase：那会把 `adj.` 变成 `ADJ.`，词典体缩写必须小写 */}
                        <span className="shrink-0 px-1.5 py-0.5 h-fit rounded bg-brand/15 text-brand font-mono text-[10px]">
                          {g.text}
                        </span>
                        <div className="space-y-1 min-w-0">
                          {g.meanings.map((m, j) => (
                            <div key={j} className="text-foreground/75 leading-snug">{m}</div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {data.examples && data.examples.length > 0 && (
                <Section title="例句">
                  <div className="space-y-2">
                    {data.examples.slice(0, 6).map((e, i) => (
                      <div key={i} className="text-[13px] text-foreground/70 leading-relaxed">
                        <div>{e.en}</div>
                        {e.zh && <div className="text-foreground/45">{e.zh}</div>}
                      </div>
                    ))}
                  </div>
                </Section>
              )}

              {data.synonyms && data.synonyms.length > 0 && (
                <Section title="同义词">
                  <div className="flex flex-wrap gap-1.5">
                    {data.synonyms.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => { setInput(s); void search(s) }}
                        className="ww-chip"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </Section>
              )}

              {/* AI 详解（13 段）。命中预热缓存就直接有内容，否则给一个按需生成的入口。 */}
              {data.details ? (
                <WordDetailsSections details={data.details} />
              ) : (
                <Section title="详解">
                  <div className="flex flex-col gap-2">
                    <div className="text-[12px] text-foreground/45">
                      用法讲解、搭配、辨析与例句分级，由系统生成，供参考。
                    </div>
                    <button
                      type="button"
                      onClick={() => void loadDetails()}
                      disabled={detailsBusy}
                      className="self-start ww-btn ww-btn--primary"
                    >
                      {detailsBusy ? "生成中…" : "生成 AI 详解"}
                    </button>
                  </div>
                </Section>
              )}

              {!data.translations?.length && !data.aiTranslations?.length && !posGroups.length && !data.examples?.length && !data.synonyms?.length && !data.details && (
                <div className="text-[13px] text-foreground/45">词典里暂时没有这个词的详细释义</div>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* 空态：新手引导 + 探索词卡（词卡都来自已生成详解的词，点开即完整） */}
            <div className="mb-6 flex flex-wrap items-center gap-2">
              <span className="text-[12px] text-indigo-400">试试这些：</span>
              {EXAMPLE_WORDS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => { setInput(w); void search(w) }}
                  className="ww-chip"
                >
                  {w}
                </button>
              ))}
            </div>

            <div className="ww-section-head">
              <div>
                <h2 className="ww-section-title">探索单词</h2>
                <p className="ww-section-desc">随手翻几个词，看看别人正在查什么</p>
              </div>
              <button
                type="button"
                onClick={() => void loadExplore()}
                disabled={exploreBusy}
                className="ww-link"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", exploreBusy && "animate-spin")} />
                换一批
              </button>
            </div>

            {!exploreLoaded || (exploreBusy && explore.length === 0) ? (
              <div className="ww-explore">
                {Array.from({ length: 6 }).map((_, i) => <div key={i} className="ww-skel" />)}
              </div>
            ) : explore.length === 0 ? (
              <div className="ww-empty">暂时没有可探索的单词</div>
            ) : (
              <div className="ww-explore">
                {explore.map((item) => (
                  <button
                    key={item.word}
                    type="button"
                    onClick={() => { setInput(item.word); void search(item.word) }}
                    className="ww-card"
                  >
                    {/* 词图：和查词详情、练习页词卡同一份清单（lib/word-images），
                        一个词全站一张。没有图就不渲染这块，不留灰占位。 */}
                    {item.imageUrl && (
                      <span className="ww-card__img">
                        <Image
                          src={item.imageUrl}
                          alt={item.word}
                          fill
                          unoptimized
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                          className="object-cover"
                        />
                      </span>
                    )}
                    <div className="ww-card__top">
                      <span className="ww-card__word">{item.word}</span>
                      {item.phonetic && <span className="ww-card__phon">{item.phonetic}</span>}
                      {item.tag && <span className="ww-tag">{item.tag}</span>}
                    </div>
                    <div className="ww-card__gloss">{item.gloss ?? "点开查看释义与用法"}</div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
