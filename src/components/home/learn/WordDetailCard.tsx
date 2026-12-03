"use client"

/**
 * 单词卡（点击可点单词时弹出的浮层）+ 它的「更多」详情弹窗。
 *
 * 关键设计决策（完整理由见下方各处注释）：
 *
 * 1. **挂载点是 `.practice-shell` 而不是 `document.body`。**
 *    本仓 `practice.css` 是抽取产物，选择器全部收敛在 `.practice-shell` 下
 *    （`scripts/extract-practice-css.py`），挂 body 会一条 `.word-card-*` /
 *    `.word-detail-*` 都命中不了、CSS 变量也解析不到。这与 `InlineSpeakingBar`
 *    的处置相同。也不能就地渲染 —— `.learning-container` 带
 *    `animation: fadeInUp … forwards`，收尾帧 `transform` 非 none，会成为
 *    `position: fixed` 后代的 containing block（详见 `InlineSpeakingBar` 文件头）。
 *    `.practice-shell` 自身 `transform: none`，fixed 仍以视口为基准。
 *
 * 2. **数据源是 `/api/dict/word`，单接口一次就返回**
 *    `word/phonetic/phoneticUk/translations/pos/synonyms/antonyms/forms/variants/
 *    examples/sourceUrl/inWordbook`。所以：
 *      · 不做「先简版再详情」的二次拉取；
 *      · 详情弹窗不出现「加载详细信息中…」那一帧（单接口恒有详情字段）。
 *
 *    上游是 **freedictionaryapi.com（Wiktionary 派生）**，不是有道 ——
 *    有道只负责 TTS 发音。所以词典信息以它为准：英文原释义、词形变化、
 *    同反义词、地区读音、例句全都有，只是以前没往界面上放。
 *
 * 3. **不放配图。** 本库 39 张表没有任何句子/单词配图数据源，
 *    原来的 16:9 灰底 `ImageOff` 占位块永远是空的 —— 用户的原话是
 *    「不需要显示图片，只显示查单词的那些详情」。去掉占位，
 *    把弹窗做成一条完整的词典条目。
 *
 * 4. **图标用 lucide 而不是 remixicon。** 本仓没装 remixicon（全仓零引用），
 *    既有约定是换成 lucide 组件。字体图标靠 `font-size` 撑尺寸的几条规则
 *    （`.word-card-not-found i { font-size: 2rem }`、
 *    `.word-modal-section-title i { font-size: 1.1rem; margin-right: 8px; opacity: .8 }`
 *    等）在 svg 上不生效，所以这些**数值**以内联 `style` 落到 svg 上。
 *    CSS 是生成物、不手改（见生成器文件头），所以只能这么做。
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { toast } from "sonner"
import { ChevronRight, FileText, Layers, Link2, ListTree, Quote, Repeat2, SearchX, Sparkles, Star, Volume2 } from "lucide-react"
import { globalSpeak } from "@/lib/hooks/useTTSSettings"
import { distinctPosTexts, groupSensesByPos, mergeChineseGlosses, wrapPhonetic, type DictSense } from "@/lib/dict-display"
import { WordDetailsSections } from "@/components/home/word-details/WordDetailsSections"
import type { WordDetails } from "@/lib/word-details"
import { PhoneticSymbols } from "@/components/home/phonetics/PhoneticSymbols"
import { getWordImage } from "@/lib/word-images"
import { track } from "@/lib/analytics"

interface DictForm {
  word: string
  tags: string[]
}

interface DictVariant {
  text: string
  tags: string[]
}

interface DictResult {
  word: string
  phonetic?: string | null
  phoneticUk?: string | null
  translations?: string[] | null
  pos?: { pos: string; meaning: string }[] | null
  synonyms?: string[] | null
  antonyms?: string[] | null
  forms?: DictForm[] | null
  variants?: DictVariant[] | null
  examples?: { en: string; zh: string }[] | null
  sourceUrl?: string | null
  /** 上游没有中文时由 LLM 生成的中文释义（形如 "n. 猫"），已入缓存 */
  aiTranslations?: string[] | null
  /** 词图（见 lib/word-images）。没有就是 null，**不渲染占位块**。 */
  imageUrl?: string | null
  inWordbook?: boolean
  cached?: boolean
  /**
   * AI 详解（13 段）。默认不带 —— 查词不现生成（见 `lib/word-details` 的成本说明），
   * 命中批量预热就直接有；没有时浮层里给一个「生成 AI 详解」按钮按需拉。
   */
  details?: WordDetails | null
  /**
   * ECDICT 本地补强（`/api/dict/word` 的 `ecdict` 字段，见我 `lib/ecdict`）。
   *
   * 与上游字段**不合并**：上游负责英文义项/例句/同反义，这里只负责中文分组、
   * 考纲、柯林斯、词频、变位。两边的音标也不混（上游分英美）。
   */
  ecdict?: {
    zh: string[]
    tagLabels: string[]
    collins: number | null
    oxford: boolean
    rank: number | null
    forms: { label: string; word: string }[]
    source: string
  } | null
}

/**
 * 本句词表里的中文（`sentence.words[]` 的 `chinese` / `definition`）。
 *
 * 为什么需要它：词典接口的中文释义来自 Wiktionary 的 translation 段，
 * 对常用词经常是**空的**（`the`/`needs`/`were` 这些查出来一条中文都没有，
 * 只剩下英文释义和英文例句）—— 用户的原话是「点击查出来的单词怎么没有中文翻译」。
 * 但**本句的词表里本来就有**这个词的中文（复习屏每个词下面那行就是它），
 * 词形变化、词性、当时的语境义都在。所以点词时优先用这一份，词典详情继续兜底。
 */
export interface ContextWord {
  english: string
  chinese?: string | null
  definition?: string | null
  phonetic?: string | { uk?: string; us?: string } | null
  pos?: string | null
}

/** 会话级查词内存缓存与并发去重池：预取过或点开过的词再次点击 0ms 秒开。 */
const WORD_CACHE_MAX = 240
const wordResultCache = new Map<string, DictResult>()
const inflightWordFetches = new Map<string, Promise<DictResult | null>>()
const preloadedImages = new Set<string>()

function putWordCache(key: string, val: DictResult): void {
  if (wordResultCache.has(key)) wordResultCache.delete(key)
  wordResultCache.set(key, val)
  if (wordResultCache.size > WORD_CACHE_MAX) {
    const oldest = wordResultCache.keys().next().value
    if (oldest) wordResultCache.delete(oldest)
  }
}

function preloadWordImage(word: string): string | null {
  const url = getWordImage(word)
  if (url && typeof window !== "undefined" && !preloadedImages.has(url)) {
    preloadedImages.add(url)
    const img = new window.Image()
    img.decoding = "async"
    img.src = url
  }
  return url
}

function loadWordFromApi(w: string): Promise<DictResult | null> {
  const key = w.trim().toLowerCase()
  if (!key) return Promise.resolve(null)
  const hit = wordResultCache.get(key)
  if (hit) return Promise.resolve(hit)
  const pending = inflightWordFetches.get(key)
  if (pending) return pending

  preloadWordImage(key)
  const req = fetch(`/api/dict/word?word=${encodeURIComponent(key)}`)
    .then(async (res) => {
      const j = (await res.json().catch(() => ({}))) as DictResult & { error?: string; inWordbook?: boolean }
      if (!res.ok) {
        return { word: key, inWordbook: !!j.inWordbook, imageUrl: getWordImage(key) } as DictResult
      }
      putWordCache(key, j)
      return j
    })
    .catch(() => null)
    .finally(() => {
      inflightWordFetches.delete(key)
    })
  inflightWordFetches.set(key, req)
  return req
}

function extractContextPhonetic(
  words: ContextWord[] | null | undefined,
  surfaces: string[],
): { us: string | null; uk: string | null } {
  if (!Array.isArray(words)) return { us: null, uk: null }
  for (const s of surfaces) {
    const k = normWord(s ?? "")
    if (!k) continue
    const hit = words.find((w) => normWord(w.english ?? "") === k)
    if (!hit || !hit.phonetic) continue
    if (typeof hit.phonetic === "string") {
      return { us: hit.phonetic.trim() || null, uk: null }
    }
    return {
      us: hit.phonetic.us?.trim() || null,
      uk: hit.phonetic.uk?.trim() || null,
    }
  }
  return { us: null, uk: null }
}

/** 归一化：撇号/引号统一、去首尾标点、小写。 */
function normWord(raw: string): string {
  return raw
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .trim()
    .toLowerCase()
}

/**
 * 在句子的词表里找这个词的中文。
 *
 * `surfaces` 依次尝试：点击元素上显示的原样文本（可能是 `stopped`）、
 * `data-word` 的查词键（可能是 `stop`）。取消约定越简单越好 ——
 * 只做归一化后的精确匹配，匹配不到就返回 null，由词典那一路兜底。
 */
export function findContextZh(
  words: ContextWord[] | null | undefined,
  surfaces: string[],
): { zh: string; word: string } | null {
  if (!Array.isArray(words) || words.length === 0) return null
  for (const surface of surfaces) {
    const key = normWord(surface ?? "")
    if (!key) continue
    const hit = words.find((w) => normWord(w.english ?? "") === key)
    if (!hit) continue
    const zh = (hit.definition || hit.chinese || "").trim()
    if (!zh) continue
    return { zh, word: (hit.english ?? surface).trim() }
  }
  return null
}

/**
 * 词形标签的中文化。上游给的是 wiktionary 的英文标签（plural / past / …），
 * 直接露出来对"在练中译英的人"没有帮助。没登记的原样返回，
 * 是如实标注而不是假装翻出来了。
 */
const FORM_TAG_LABELS: Record<string, string> = {
  plural: "复数",
  singular: "单数",
  "third-person singular": "第三人称单数",
  "first-person": "第一人称",
  "second-person": "第二人称",
  "third-person": "第三人称",
  present: "现在",
  past: "过去",
  participle: "分词",
  "present participle": "现在分词",
  "past participle": "过去分词",
  comparative: "比较级",
  superlative: "最高级",
  alternative: "异体",
  "alternative form": "异体",
  "alternative spelling": "异拼",
  "pronunciation-spelling": "按音拼写",
  contraction: "缩写形",
  abbreviation: "略写",
  misspelling: "常见错拼",
  obsolete: "废弃",
  archaic: "古旧",
  dated: "旧式",
  nonstandard: "非标准",
  rare: "罕用",
  dialectal: "方言",
  informal: "口语",
  slang: "俚语",
  childish: "儿语",
  poetic: "诗歌体",
  imperative: "祈使",
  gerund: "动名词",
  attributive: "定语",
  predicative: "表语",
  transitive: "及物",
  intransitive: "不及物",
}

/**
 * 词形标签 → 中文。分词的标签在上游是拆开的
 * （`["participle","present"]` / `["participle","past"]`），
 * 逐个翻会得到「分词 / 现在」这种别扭组合，所以先合并再翻。
 */
function formTags(tags: string[]): string {
  const lower = tags.map((t) => t.toLowerCase())
  const has = (t: string) => lower.includes(t)
  if (has("participle")) {
    const tense = has("present") ? "现在" : has("past") ? "过去" : ""
    const rest = lower.filter((t) => t !== "participle" && t !== "present" && t !== "past")
    return [`${tense}分词`, ...rest.map((t) => FORM_TAG_LABELS[t] ?? t)].join(" / ")
  }
  if (has("first-person") || has("second-person") || has("third-person")) {
    // 人称放最前：「第二人称·单数·现在·古旧」比「古旧·现在·第二人称·单数」好读
    const person = lower.find((t) => t.includes("person")) ?? ""
    const rest = lower.filter((t) => t !== person)
    return [FORM_TAG_LABELS[person] ?? person, ...rest.map((t) => FORM_TAG_LABELS[t] ?? t)]
      .filter(Boolean)
      .join("·")
  }
  return lower.map((t) => FORM_TAG_LABELS[t] ?? t).join(" / ")
}

/**
 * 弹窗里「释义」每个词性最多列几条。
 *
 * 从 20 降到 4：上游一个词常有 3–5 个词性、每个词性十几条义项，列 20 条的结果是
 * 弹窗要滚三四屏才到头，而真正有用的往往是头两三条。详情页的价值在"看清这个词
 * 有哪几种意思"，不在"把词条全文搬过来"。
 */
const DEFINITIONS_PER_POS = 4

/** 小卡片「本句」下面那行补充释义最多列几条：小卡片宽度只有 320px，再多就换行难看 */
const CARD_TRANSLATIONS = 3

/** 锚点（被点的 `.clickable-word`）在**点击当帧**的视口坐标。 */
interface AnchorRect {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

/**
 * 卡片定位量不到真实尺寸时用的两个估算值。
 *
 * 注意 CSS 里 `.word-detail-card` 的 `width` 是 **320px**，比常量 300 宽
 * 20px —— 用过窄的常量夹取，贴右边缘时会露出去。所以优先用渲染后的真实尺寸量，
 * 量不到（首帧、还没提交）才回落到这两个值。
 */
const FALLBACK_CARD_WIDTH = 300
const FALLBACK_CARD_HEIGHT = 280
/** 夹取口径：`Math.max(10, …)` 与 `window.innerWidth - cardWidth - 10`。 */
const CARD_MARGIN = 10
/** 与锚点的垂直间距：`rect.bottom + 10`。 */
const ANCHOR_GAP = 10

export function WordDetailCard({
  sentenceId,
  words,
}: {
  sentenceId?: string
  /** 当前句子的词表（`sentence.words`）—— 提供"本句中的意思"这份中文 */
  words?: ContextWord[] | null
}) {
  /** portal 宿主。点击时解析一次（`.practice-shell` 是静态外壳，不会中途换人）。 */
  const [host, setHost] = useState<HTMLElement | null>(null)

  const [card, setCard] = useState<{
    word: string
    data: DictResult | null
    /** 本句中的中文（有的词词典里没中文，但句子里有） */
    contextZh: { zh: string; word: string } | null
    /** 是否仍在后台拉取完整词典补充信息（变位 / 考纲 / 更多释义） */
    enriching?: boolean
  } | null>(null)
  const [shown, setShown] = useState(false)
  const [anchor, setAnchor] = useState<AnchorRect | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 })
  const [modalOpen, setModalOpen] = useState(false)
  /**
   * 弹窗里的「英文释义」是否展开。默认**折叠**（2026-11 用户要求中文优先）：
   * 中文释义已经占了弹窗上半屏，再把十几条英文原释义铺开，用户第一眼又是满屏英文。
   * 想读原文的（考研/雅思）点标题展开。
   */
  const [modalEnglishOpen, setModalEnglishOpen] = useState(false)
  /**
   * 弹窗自己的数据槽。
   *
 * 为什么不能复用 `card.data`：打开弹窗时先关掉小卡片
 * （`openModal()` 里 `setCard(null)`），弹窗数据是**先取出来**再独立渲染的。
   * 于是 `card` 一空，任何从 `card` 派生的值都会跟着变 null —— 弹窗必须带一份
   * 自己的数据，否则刚打开就渲染不出来。
   */
  const [modalData, setModalData] = useState<DictResult | null>(null)
  /** 弹窗自己的"本句中的意思"。和 `modalData` 同理：开弹窗时小卡片会被清空。 */
  const [modalContextZh, setModalContextZh] = useState<{ zh: string; word: string } | null>(null)
  const [busyFavorite, setBusyFavorite] = useState(false)
  const [detailsBusy, setDetailsBusy] = useState(false)

  const cardRef = useRef<HTMLDivElement>(null)
  const fetchingRef = useRef(0)
 /** 关闭动画的定时器。摘 `.show` 后元素仍在，靠 CSS transition 淡出。 */
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const data = card?.data ?? null

  /**
 * 取词走 `/api/dict/word`（见文件头第 2 条）。
   *
 * `fetchingRef` 是「防快速切换」的守卫 —— 给每次请求编号，
   * 只有最后一次的结果能落地。
   */
  const fetchWord = useCallback(async (w: string) => {
    const seq = ++fetchingRef.current
    const j = await loadWordFromApi(w)
    if (fetchingRef.current !== seq) return
    if (!j) {
      setCard((c) => (c ? { ...c, enriching: false, data: c.data ?? { word: w, imageUrl: getWordImage(w) } } : c))
      return
    }
    setCard((c) => (c ? { ...c, data: j, enriching: false } : c))
    track("word_card_opened", {
      hasImage: !!j.imageUrl,
      hasZh:
        (Array.isArray(j.translations) && j.translations.length > 0) ||
        (Array.isArray(j.ecdict?.zh) && j.ecdict.zh.length > 0),
    })
  }, [])

  /**
   * 句子切换后的空闲预热：用户在输入本句的几秒内，后台提前把本句实词的 CDN 词图
   * 与词典数据拉进缓存 —— 答完进入复习屏点词时直接 0ms 命中缓存，无需转圈等待。
   */
  useEffect(() => {
    if (!Array.isArray(words) || words.length === 0) return
    const candidates = Array.from(
      new Set(
        words
          .map((item) => item.english.replace(/[^a-zA-Z' -]/g, "").trim().toLowerCase())
          .filter((w) => w.length >= 2 && /^[a-z][a-z'\- ]*$/i.test(w)),
      ),
    ).slice(0, 10)
    if (candidates.length === 0) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      // 1) 所有词图立刻走浏览器静态预加载（CDN WebP 30~50KB，零接口开销）
      for (const w of candidates) preloadWordImage(w)
      // 2) 未进内存缓存的前 8 个词按最大 2 路并发静默预取词典
      const queue = candidates.filter((w) => !wordResultCache.has(w)).slice(0, 8)
      const worker = async () => {
        while (!cancelled && queue.length > 0) {
          const next = queue.shift()
          if (!next) break
          await loadWordFromApi(next)
        }
      }
      void worker()
      void worker()
    }, 320)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [words])

  /**
   * 打开卡片：优先使用预热缓存；即使尚未预热完，只要本句自带中文/音标或静态词图命中，
   * 也立即第 0 帧渲染出完整词头 + 配图 + 本句释义，后台无感补齐变位与考纲。
   */
  const openCard = useCallback(
    (w: string, el: Element) => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
      const r = el.getBoundingClientRect()
      setHost(document.querySelector<HTMLElement>(".practice-shell"))
      setAnchor({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height })
      const surface = el.textContent ?? ""
      const contextZh = findContextZh(words, [surface, w])
      const cached = wordResultCache.get(w) ?? null
      const imageUrl = preloadWordImage(w)
      const ctxPhonetic = extractContextPhonetic(words, [surface, w])
      const optimistic: DictResult | null =
        cached ??
        (contextZh || imageUrl || ctxPhonetic.us || ctxPhonetic.uk
          ? {
              word: w,
              phonetic: ctxPhonetic.us,
              phoneticUk: ctxPhonetic.uk,
              translations: contextZh ? [contextZh.zh] : [],
              imageUrl,
            }
          : null)

      setCard({ word: w, data: optimistic, contextZh, enriching: !cached })
      setShown(false)
      setModalOpen(false)
      setPos({ top: Math.max(CARD_MARGIN, r.bottom + ANCHOR_GAP), left: CARD_MARGIN })
      requestAnimationFrame(() => setShown(true))
      if (!cached) {
        void fetchWord(w)
      } else {
        track("word_card_opened", {
          hasImage: !!cached.imageUrl,
          hasZh:
            (Array.isArray(cached.translations) && cached.translations.length > 0) ||
            (Array.isArray(cached.ecdict?.zh) && cached.ecdict.zh.length > 0),
        })
      }
    },
    [fetchWord, words],
  )

  /** 关闭：只摘 `.show`，短过渡结束后卸载。 */
  const closeCard = useCallback(() => {
    setShown(false)
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    closeTimerRef.current = setTimeout(() => {
      setCard(null)
      setAnchor(null)
    }, 180)
  }, [])

  const closeModal = useCallback(() => setModalOpen(false), [])

  /**
   * 全局悬停/按下预热 + 点击开卡：鼠标移入或手指按下 `.clickable-word` 时抢跑 100~200ms 预加载。
   */
  useEffect(() => {
    const prewarmFromTarget = (target: EventTarget | null) => {
      const t = target as HTMLElement | null
      const wordEl = t?.closest?.(".clickable-word") as HTMLElement | null
      if (!wordEl) return
      const raw = wordEl.dataset.word || wordEl.textContent?.trim() || ""
      const clean = raw.replace(/[^a-zA-Z' -]/g, "").trim().toLowerCase()
      if (clean) void loadWordFromApi(clean)
    }
    const onPointerOver = (e: PointerEvent) => prewarmFromTarget(e.target)
    const onPointerDown = (e: PointerEvent) => prewarmFromTarget(e.target)
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null
      if (!t) return
      const wordEl = t.closest(".clickable-word")
      if (wordEl) {
        const w = (wordEl as HTMLElement).dataset.word || wordEl.textContent?.trim() || ""
        if (w) openCard(w.replace(/[^a-zA-Z' -]/g, "").trim().toLowerCase(), wordEl)
        return
      }
      if (t.closest(".word-detail-card") || t.closest(".word-detail-modal")) return
      closeCard()
    }
    document.addEventListener("pointerover", onPointerOver, { passive: true })
    document.addEventListener("pointerdown", onPointerDown, { passive: true })
    document.addEventListener("click", onClick)
    return () => {
      document.removeEventListener("pointerover", onPointerOver)
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("click", onClick)
    }
  }, [openCard, closeCard])

  /**
 * ESC：先关详情弹窗，否则关卡片。
   *
 * 注意这里是**独立**的一个 document keydown，和关闭答案提示浮层的
   * 那个并存 —— ESC 同时命中两者时，卡片与提示浮层会一起关。
   * 这是刻意行为（`DictationPractice` 里那个 ESC effect 不动）。
   */
  useEffect(() => {
    if (!card && !modalOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      if (modalOpen) {
        closeModal()
      } else {
        closeCard()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [card, modalOpen, closeCard, closeModal])

  /** 卸载时清掉未跑完的淡出定时器，避免对已卸载组件 setState。 */
  useEffect(
    () => () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    },
    [],
  )

  /**
 * 定位：
   *   水平 —— 以锚点居中，再夹进 `[10, innerWidth - cardWidth - 10]`；
   *   垂直 —— 优先放锚点下方 `bottom + 10`，若放不下则放上方 `top - cardHeight - 10`，
   *          最后 `Math.max(10, top)`。
   * 区别只在 cardWidth/cardHeight 取真实测量值（见常量处说明）。
   *
   * 用 `useLayoutEffect`：它在绘制前跑，所以「先隐藏、量完再落位」不会被看到；
   * 依赖里带 `shown`/`data` 是因为内容从「查询中…」长成完整词条后盒子尺寸变了，
   * 必须按最终尺寸重算，否则高度按加载态算出来的 top 会偏。
   */
  useLayoutEffect(() => {
    if (!anchor || !card) return
    const box = cardRef.current
    const w = box?.offsetWidth || FALLBACK_CARD_WIDTH
    const h = box?.offsetHeight || FALLBACK_CARD_HEIGHT
    const vw = window.innerWidth
    const vh = window.innerHeight

    let left = anchor.left + anchor.width / 2 - w / 2
    left = Math.max(CARD_MARGIN, Math.min(left, vw - w - CARD_MARGIN))

    let top = anchor.bottom + ANCHOR_GAP
    if (top + h > vh - 20) top = anchor.top - h - ANCHOR_GAP
    top = Math.max(CARD_MARGIN, top)

    setPos({ top, left })
  }, [anchor, card, shown, data])

 /** 朗读单词：统一走全局 TTS
   *  （同 `WordDetailPopover` 的处置：它带用户的音色设置）。 */
  const speak = useCallback((w: string) => {
    if (!w) return
    void globalSpeak(w)
  }, [])

  /**
 * 收藏/取消收藏走 `/api/wordbook`（POST/DELETE，见 `src/app/api/wordbook/route.ts`），
   * 传 `word` + `sourceSentenceId`。
   */
  /**
   * 按需生成详解。走 `?details=1`（接口里唯一会打模型的开关），
   * 单独发一次请求，不影响主查询的响应速度。
   */
  const loadDetails = useCallback(async () => {
    if (!modalData || detailsBusy) return
    const w = modalData.word
    setDetailsBusy(true)
    try {
      const res = await fetch(`/api/dict/word?word=${encodeURIComponent(w)}&details=1`)
      const j = (await res.json().catch(() => ({}))) as DictResult
      if (j.details) {
        putWordCache(w.trim().toLowerCase(), j)
        setModalData((prev) => (prev ? { ...prev, details: j.details } : prev))
      }
      else toast.error("生成失败，稍后再试")
    } catch {
      toast.error("生成失败，稍后再试")
    } finally {
      setDetailsBusy(false)
    }
  }, [modalData, detailsBusy])

  const toggleFavorite = useCallback(async () => {
    if (!data || busyFavorite) return
    setBusyFavorite(true)
    try {
      if (data.inWordbook) {
        const res = await fetch(`/api/wordbook?word=${encodeURIComponent(data.word)}`, { method: "DELETE" })
        if (!res.ok) throw new Error("delete failed")
        const nextData = { ...data, inWordbook: false }
        putWordCache(data.word.trim().toLowerCase(), nextData)
        setCard((c) => (c ? { ...c, data: nextData } : c))
        toast.success("已移出单词本", { duration: 2000 })
      } else {
        const res = await fetch("/api/wordbook", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ word: data.word, sourceSentenceId: sentenceId }),
        })
        if (!res.ok) throw new Error("add failed")
        const nextData = { ...data, inWordbook: true }
        putWordCache(data.word.trim().toLowerCase(), nextData)
        setCard((c) => (c ? { ...c, data: nextData } : c))
        toast.success(`已收藏单词: ${data.word}`, { duration: 2000 })
      }
    } catch {
      toast.error("操作失败，请稍后重试", { duration: 2000 })
    } finally {
      setBusyFavorite(false)
    }
  }, [data, busyFavorite, sentenceId])

 /** 打开详情弹窗。先关小卡片，再开弹窗。 */
  const openModal = useCallback(() => {
    if (!data) return
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current)
    // 先把数据搬到弹窗自己的槽里，再关小卡片 —— 顺序反了数据就没了
    // （`setCard(null)` 会让 `data` 变 null）。
    setModalData(data)
    setModalContextZh(card?.contextZh ?? null)
    setShown(false)
    setCard(null)
    setAnchor(null)
    setModalOpen(true)
  }, [data, card?.contextZh])

  // portal 宿主还没解析出来时不渲染（首帧），点击后才会有。
  if (!host) return null

  const posLabels = distinctPosTexts((data?.pos ?? []) as DictSense[])
  const translations = data?.translations ?? []
  /**
   * 小卡片「本句」下面那行补充释义。
   *
   * 为什么要多这一行：小卡片原来只显示「本句」那一条中文（`card.contextZh.zh`），
   * 用户点开一个词只能看到它在这句话里的意思。但学习者常想知道"这个词还有别的
   * 什么意思"，而跳弹窗成本又太高。于是在本句下面补两三条词典释义。
   *
   * 过滤掉和本句中文完全相同的那条 —— 否则会出现「本句：负责」紧接着
   * 「词典：负责」，看着像 bug。
   */
  const contextGloss = (card?.contextZh?.zh ?? "").trim()
  /**
   * 词典侧的中文：**AI 那份在前**（自带词性、按义项写），词典直译补后面。
   *
   * 口径与悬浮卡/词典页统一走 `mergeChineseGlosses` —— 同一份数据在三个入口
   * 显示成三种顺序，用户会以为是三个功能。
   */
  /**
   * ECDICT 的中文是按词性分组的一整行（`n. 手臂, 袖子`），比上游那堆零散直译
   * 完整得多，也比 AI 现补的更稳定。有它就整组替换，不去做"两边拼一拼"——
   * 同一屏里混两个来源的释义，读起来会像两个人各说一半。
   */
  const ecdictZh = data?.ecdict?.zh ?? []
  const dictGlosses = ecdictZh.length > 0
    ? ecdictZh
    : mergeChineseGlosses(translations, data?.aiTranslations, 5)
  /** 卡片正文那一行：本句中文优先，其次词典/ai 的第一条。 */
  const mainGloss = contextGloss || dictGlosses[0] || ""
  /**
   * 「词典」补充行：去掉正文已经占用的那条，剩下的逐条列出。
   *
   * 比较前剥掉 `det.` / `n.` 这类词性前缀 —— 本句里写「她的」、词典里写
   * 「det. 她的」，不剥就会在卡片上连着显示两遍，看着像重复 bug。
   */
  const stripPosPrefix = (g: string) => g.replace(/^[a-z]+\.[\s]*/i, "").trim()
  const mainKey = stripPosPrefix(mainGloss)
  const extraGlosses = dictGlosses
    .filter((t) => !!t && stripPosPrefix(t) !== mainKey)
    .slice(0, CARD_TRANSLATIONS)
  /**
   * 卡片分层（2026-11 定）：卡片只回答「这个词是什么」——
   * 音标、中文释义、变位、考纲/词频。「这个词怎么用」的内容（例句、近义反义、
   * 英文原释义、其他读音）一律下沉到详情弹窗。
   *
   * 这么分的原因：卡片是 300px 的浮层，塞进例句之后高度会盖住它指向的那个词，
   * 而例句用户在有上下文的练习页里本来就看得见。
   */
  const cardForms = (data?.ecdict?.forms ?? []).slice(0, 3)
  const cardBadges = (() => {
    const ec = data?.ecdict
    if (!ec) return null
    const tags = ec.tagLabels ?? []
    const stars = ec.collins && ec.collins > 0 ? "★".repeat(Math.min(5, ec.collins)) : ""
    if (tags.length === 0 && !stars && !ec.oxford && !ec.rank) return null
    return { tags, stars, oxford: ec.oxford, rank: ec.rank }
  })()
  // 「查到了」的判据要带上"本句中文"：有些词词典里既没中文也没有 pos 数据，
  // 但本句词表里有中文，这时不该显示「未找到该单词」。
  const found =
    !!data &&
    !!(
      data.word &&
      (!!card?.contextZh ||
        !!data.imageUrl ||
        translations.length > 0 ||
        (data.ecdict?.zh?.length ?? 0) > 0 ||
        (data.aiTranslations?.length ?? 0) > 0 ||
        (data.pos?.length ?? 0) > 0)
    )

  // 弹窗的数据与派生值都要从 `modalData` 取 —— 它和 `card` 是两条独立的命
  // （见 `modalData` 声明处的说明）。
  const modalPosLabels = distinctPosTexts((modalData?.pos ?? []) as DictSense[])
  const modalTranslations = modalData?.translations ?? []
  const modalExamples = modalData?.examples ?? []
  // 「尽可能详细」的那几块：英文原释义（按词性分组）、词形变化、同/反义词、地区读音
  const modalPosGroups = groupSensesByPos((modalData?.pos ?? []) as DictSense[], DEFINITIONS_PER_POS)
  const modalForms = modalData?.forms ?? []
  const modalVariants = modalData?.variants ?? []
  const modalSynonyms = modalData?.synonyms ?? []
  const modalAiZh = modalData?.aiTranslations ?? []
  const modalAntonyms = modalData?.antonyms ?? []

  return createPortal(
    <>
      {card && (
        <div
          id="wordDetailCard"
          ref={cardRef}
          className={`word-detail-card${shown ? " show" : ""}`}
          style={{ top: pos.top, left: pos.left }}
 /* 阻止冒泡，免得点卡片里的按钮顺带触发上面的「点别处关卡片」。 */
          onClick={(e) => e.stopPropagation()}
        >
          {!data ? (
 /* 查询未返回前的加载态。 */
            <div className="word-card-loading">
              <div className="spinner" />
              <div style={{ marginTop: 10 }}>查询中...</div>
            </div>
          ) : !found ? (
            <div className="word-card-not-found">
              <SearchX size={32} strokeWidth={1.6} style={{ display: "block", margin: "0 auto 8px", color: "rgba(255,255,255,0.3)" }} />
              <div>未找到该单词</div>
            </div>
          ) : (
            <>
              {/*
                小卡顶部的词图。用 practice.css 里现成的 .word-card-image
                （100% 宽、16:9、object-fit: cover）—— 这套样式本来就是给
                卡片顶部配图写的，之前没有图源所以一直空着。
                练习页里点单词开的是**这张小卡**（不是详情弹窗），所以这里
                才是用户最常看到图的位置；详情弹窗那张 200px 缩略图是第二处。
              */}
              {data.imageUrl ? (
                <div className="word-card-image">
                  {/* 直连 CDN WebP 命中空闲预加载缓存，避免 /_next/image 二次代理缩放带来的出图延迟 */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={data.imageUrl} alt={data.word} decoding="async" />
                </div>
              ) : null}
              <div className="word-card-info">
                <div className="word-card-header">
                  <div className="word-card-title-group">
                    <span className="word-card-word">{data.word}</span>
                    <span className="word-card-phonetic">
                      {(() => {
                        const p = wrapPhonetic(data.phonetic || data.phoneticUk, "slash")
                        return p ? (
                          <PhoneticSymbols
                            text={p}
                            size="card"
                            accent={data.phonetic ? "us" : "uk"}
                            readOnly
                          />
                        ) : ""
                      })()}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="word-card-play-btn"
                    title="播放发音"
                    aria-label={`播放 ${data.word} 发音`}
                    onClick={() => speak(data.word)}
                  >
                    <Volume2 size={17} />
                  </button>
                </div>
                <div className="word-card-translation">
                  {/*
                    本句中文优先。词典的中文来自 Wiktionary 的 translation 段，
                    常用词经常是空的（the / needs / were 都查不到一条中文），
                    而句子词表里本来就有 —— 用户反馈的正是"点开没有中文翻译"。
                  */}
                  {mainGloss ? (
                    <>
                      <span className="word-card-pos">
                        {card?.contextZh ? "本句" : posLabels[0] || "释义"}
                      </span>
                      {mainGloss}
                    </>
                  ) : null}
                </div>
                {/*
                  本句中文下面补**其余词典释义**（最多 CARD_TRANSLATIONS 条，逐条一行）。
                  条件放在这里而不是合并进上面那块，是因为"本句"和"词典"是两种
                  来源，混在同一行会让人分不清哪个是这句话里的意思。
                */}
                {extraGlosses.length > 0 && (
                  <div className="word-card-extra-gloss">
                    <span className="word-card-pos">词典</span>
                    <span className="word-card-gloss-list">
                      {extraGlosses.map((g) => (
                        <span className="word-card-gloss-item" key={g}>{g}</span>
                      ))}
                    </span>
                  </div>
                )}

                {/* 变位：ECDICT 的 exchange。放卡片是因为它直接服务
                    「换个形式还认不认得」——比例句更贴"这个词是什么"。 */}
                {cardForms.length > 0 && (
                  <div className="word-card-forms">
                    <span className="word-card-pos">变位</span>
                    <span className="word-card-chip-list">
                      {cardForms.map((f) => (
                        <span className="word-card-chip" key={`${f.label}-${f.word}`} title={f.label}>
                          {f.word}
                        </span>
                      ))}
                    </span>
                  </div>
                )}

                {/* 考纲 / 词频。家长最先问的就是「这个词考不考」，所以给到卡片上。 */}
                {cardBadges && (
                  <div className="word-card-badges">
                    {cardBadges.tags.map((t) => (
                      <span className="word-card-badge is-exam" key={t}>
                        {t}
                      </span>
                    ))}
                    {cardBadges.stars ? (
                      <span className="word-card-badge is-stars" title="柯林斯星级">
                        {cardBadges.stars}
                      </span>
                    ) : null}
                    {cardBadges.oxford ? (
                      <span className="word-card-badge">牛津3000</span>
                    ) : null}
                    {cardBadges.rank ? (
                      <span className="word-card-badge is-rank" title="词频序号">
                        #{cardBadges.rank}
                      </span>
                    ) : null}
                  </div>
                )}
                {card.enriching ? (
                  <div className="word-card-enriching" aria-live="polite">
                    正在补充词典释义…
                  </div>
                ) : null}
                <div className="word-card-actions">
                  <button
                    type="button"
                    className={`word-card-favorite-btn${data.inWordbook ? " favorited" : ""}`}
                    title="收藏单词"
                    disabled={busyFavorite}
                    onClick={(e) => {
                      e.stopPropagation()
                      void toggleFavorite()
                    }}
                  >
                    <Star
                      size={13}
                      fill={data.inWordbook ? "currentColor" : "none"}
                      style={data.inWordbook ? { color: "#f59e0b" } : undefined}
                    />
                    {data.inWordbook ? "已收藏" : "收藏"}
                  </button>
                  <button
                    type="button"
                    className="word-card-more-btn"
                    onClick={(e) => {
                      e.stopPropagation()
                      openModal()
                    }}
                  >
                    更多 <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {modalOpen && modalData && (
        <div
          id="wordDetailModalOverlay"
          className="word-detail-modal-overlay show"
 /* 只有点在遮罩**自身**（不是弹窗内部）才关。 */
          onClick={(e) => {
            if (e.target === e.currentTarget) closeModal()
          }}
        >
          <div className="word-detail-modal" style={{ position: "relative" }}>
            <button type="button" className="word-modal-close" onClick={closeModal}>
              ×
            </button>
            <div className="word-modal-header">
              {/*
                词图走回 practice.css 里现成的 .word-modal-image（200px 宽、16:9、
                左侧缩略图）。没有这个词的图就整块不渲染 —— 空占位比没图更难看。
              */}
              {modalData.imageUrl ? (
                <div className="word-modal-image">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={modalData.imageUrl} alt={modalData.word} decoding="async" />
                </div>
              ) : null}
              <div className="word-modal-info">
                <div className="word-modal-title-row">
                  <div className="word-modal-word">{modalData.word}</div>
                  <button
                    type="button"
                    className="word-card-play-btn"
                    title="播放发音"
                    aria-label={`播放 ${modalData.word} 发音`}
                    onClick={() => speak(modalData.word)}
                  >
                    <Volume2 size={17} />
                  </button>
                </div>
                <div className="word-modal-phonetic">
                  {modalData.phonetic ? (
                    <span className="inline-flex items-start gap-1">
                      🇺🇸 <PhoneticSymbols text={wrapPhonetic(modalData.phonetic, "slash")} size="sm" accent="us" showLabels readOnly />
                    </span>
                  ) : null}
                  {modalData.phoneticUk && modalData.phoneticUk !== modalData.phonetic ? (
                    <span className="inline-flex items-start gap-1">
                      🇬🇧 <PhoneticSymbols text={wrapPhonetic(modalData.phoneticUk, "slash")} size="sm" accent="uk" showLabels readOnly />
                    </span>
                  ) : null}
                </div>
                <div className="word-modal-translations">
                  {(modalData.ecdict?.zh?.length ?? 0) > 0
                    ? modalData.ecdict!.zh.map((t, i) => (
                        <div className="word-modal-trans-item" key={`ec${i}`}>
                          {t}
                        </div>
                      ))
                    : modalTranslations.length > 0
                      ? modalTranslations.map((t, i) => (
                          <div className="word-modal-trans-item" key={i}>
                            {modalPosLabels[i] ?? modalPosLabels[0] ? (
                              <span
                                className="pos"
                                style={{ marginRight: 6, fontWeight: 600, opacity: 0.85 }}
                              >
                                {modalPosLabels[i] ?? modalPosLabels[0]}
                              </span>
                            ) : null}
                            {t}
                          </div>
                        ))
                      : modalAiZh.map((t, i) => (
                          <div className="word-modal-trans-item" key={`ai${i}`}>
                            {t}
                          </div>
                        ))}
                  {(modalData.ecdict?.zh?.length ?? 0) === 0 && modalTranslations.length === 0 && modalAiZh.length > 0 ? (
                    <div style={{ fontSize: 11, opacity: 0.45, marginTop: 2 }}>
                      词典源无该词中文，此处为 AI 生成的补充释义
                    </div>
                  ) : null}
                </div>
                {/* 考纲 / 柯林斯 / 词频：与卡片同一套样式（同属 .practice-shell 作用域）。
                    详情里也放一份，是因为从"查词页"直接进详情的用户没经过卡片。 */}
                {modalData.ecdict && (
                  <div className="word-card-badges">
                    {(modalData.ecdict.tagLabels ?? []).map((t) => (
                      <span className="word-modal-badge is-exam" key={t}>
                        {t}
                      </span>
                    ))}
                    {modalData.ecdict.collins ? (
                      <span className="word-modal-badge is-stars" title="柯林斯星级">
                        {"★".repeat(Math.min(5, modalData.ecdict.collins))}
                      </span>
                    ) : null}
                    {modalData.ecdict.oxford ? <span className="word-modal-badge">牛津3000</span> : null}
                    {modalData.ecdict.rank ? (
                      <span className="word-modal-badge is-rank" title="词频序号">
                        #{modalData.ecdict.rank}
                      </span>
                    ) : null}
                  </div>
                )}

                {/* 词形变化：上游 forms 有（复数/过去式/过去分词…），以前整块被丢掉 */}
                {modalForms.length > 0 && (
                  <div className="word-modal-forms">
                    {modalForms.map((f) => (
                      <span className="form-item" key={f.word}>
                        {formTags(f.tags) ? <span className="form-label">{formTags(f.tags)}</span> : null}
                        <span className="form-value">{f.word}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="word-modal-body">
              {/* 本句中的意思：句子词表里的中文，最贴近用户刚才读的这句 */}
              {modalContextZh && (
                <div className="word-modal-section">
                  <div className="word-modal-section-title">
                    <Quote size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    本句中的意思
                  </div>
                  <div className="word-modal-translations">
                    <div className="word-modal-trans-item">{modalContextZh.zh}</div>
                  </div>
                  {modalData.word && modalContextZh.word.toLowerCase() !== modalData.word.toLowerCase() ? (
                    <div style={{ fontSize: 12, opacity: 0.5, marginTop: 4 }}>
                      词形：{modalData.word} → {modalContextZh.word}
                    </div>
                  ) : null}
                </div>
              )}

              {/* 英文释义：按词性分组，每个词性只出现一次。
                  2026-11 起**默认折叠** —— 用户要的是中文释义，十几条英文原释义
                  铺开会把弹窗第一屏又变回「满屏英文」。点标题展开。 */}
              {modalPosGroups.length > 0 && (
                <div className="word-modal-section">
                  <button
                    type="button"
                    className="word-modal-section-title"
                    onClick={() => setModalEnglishOpen((v) => !v)}
                    aria-expanded={modalEnglishOpen}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      width: "100%",
                      background: "none",
                      border: "none",
                      padding: 0,
                      cursor: "pointer",
                      color: "inherit",
                      font: "inherit",
                      textAlign: "left",
                    }}
                  >
                    <ListTree size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    英文释义（{modalPosGroups.reduce((n, g) => n + g.meanings.length, 0)} 条）
                  </button>
                  {modalEnglishOpen &&
                    modalPosGroups.map((g) => (
                      <div key={g.pos || "none"} style={{ marginBottom: 14 }}>
                        <span className="word-modal-phrase">{g.label}</span>
                        <div className="word-modal-translations" style={{ marginTop: 6 }}>
                          {g.meanings.map((m, i) => (
                            <div className="word-modal-trans-item" key={i}>
                              {i + 1}. {m}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {/* 其他读音：上游 pronunciations 里带地区标签的那几条
                  （苏格兰 / 加拿大 / 波士顿 / 香港…）。放在 header 里会把
                  音标挤成三行，所以单独一块。 */}
              {modalVariants.length > 0 && (
                <div className="word-modal-section">
                  <div className="word-modal-section-title">
                    <Repeat2 size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    其他读音
                  </div>
                  <div>
                    {modalVariants.map((v) => (
                      <span
                        className="word-modal-phrase"
                        key={v.text}
                        title={`点击朗读 · ${v.tags.join(" / ")}`}
                        onClick={() => speak(modalData.word)}
                        style={{ cursor: "pointer" }}
                      >
                        {wrapPhonetic(v.text, "slash")}
                        <span style={{ marginLeft: 6, fontSize: "0.85em", opacity: 0.75 }}>
                          {v.tags.join(" / ")}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {modalExamples.length > 0 && (
                <div className="word-modal-section">
                  <div className="word-modal-section-title">
                    <FileText size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    例句
                  </div>
                  {modalExamples.map((s, i) => (
                    <div className="word-modal-sentence" key={i}>
                      <div className="en">{s.en}</div>
                      {s.zh ? <div className="cn">{s.zh}</div> : null}
                    </div>
                  ))}
                </div>
              )}

              {modalData.details ? (
                <WordDetailsSections details={modalData.details} compact />
              ) : (
                <div className="word-modal-section">
                  <div className="word-modal-section-title">
                    <Sparkles size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    详解
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ fontSize: 12, opacity: 0.55, lineHeight: 1.5 }}>
                      用法讲解、搭配、辨析与分级例句，由系统生成，供参考。
                    </div>
                    <button
                      type="button"
                      className="word-modal-phrase"
                      onClick={() => void loadDetails()}
                      disabled={detailsBusy}
                      style={{ cursor: detailsBusy ? "default" : "pointer", opacity: detailsBusy ? 0.6 : 1 }}
                    >
                      {detailsBusy ? "生成中…" : "生成 AI 详解"}
                    </button>
                  </div>
                </div>
              )}

              {modalSynonyms.length > 0 && (
                <div className="word-modal-section">
                  <div className="word-modal-section-title">
                    <Layers size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    同义词
                  </div>
                  <div>
                    {modalSynonyms.map((w) => (
                      <span className="word-modal-phrase" key={w}>
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {modalAntonyms.length > 0 && (
                <div className="word-modal-section">
                  <div className="word-modal-section-title">
                    <Repeat2 size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    反义词
                  </div>
                  <div>
                    {modalAntonyms.map((w) => (
                      <span className="word-modal-phrase" key={w}>
                        {w}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/*
                出处 / 署名。

                这不是可选的装饰：上游是 freedictionaryapi（Wiktionary 派生），
                内容是 **CC BY-SA** —— 给出原词条链接既是溯源也是署名义务。
                2026-11 的 `4fd1bf8`（一次与词典无关的音标改动）把这块连着删了，
                测试 `word-detail-detail` 立刻变红。别为了「界面干净」再删一次。
              */}
              {modalData.sourceUrl && (
                <div className="word-modal-section">
                  <a
                    className="word-modal-section-title"
                    href={modalData.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: "none" }}
                  >
                    <Link2 size={18} strokeWidth={2} style={{ marginRight: 8, opacity: 0.8 }} />
                    查看 Wiktionary 原词条
                  </a>
                  {modalData.ecdict ? (
                    <div style={{ fontSize: 11, opacity: 0.45, marginTop: 4, paddingLeft: 26 }}>
                      中文释义 / 考纲 / 词频 / 变位：ECDICT（MIT）
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>,
    host,
  )
}
