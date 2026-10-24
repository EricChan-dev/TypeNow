import { WX_PREVIEW_IMAGES } from "@/lib/wx-preview-manifest"

/**
 * ⚠️ **本地预览专用，不得上线、不得提交。**
 *
 * 用途：把哇学社（竞品）的插画临时铺到我们的练习页上（词卡 + 整句配图），
 * 量一下「同一套版式换成他们的画风」是什么观感。图在 `public/_wx-preview/`，
 * 已 gitignore；清单在 `wx-preview-manifest.ts`。**两处都要删干净。**
 *
 * 三重保险：
 *   1. 图片目录 gitignore；
 *   2. 两个导出函数第一行判断 `NODE_ENV !== "development"` 就返回 null ——
 *      生产构建里连查表都不会发生（`process.env.NODE_ENV` 在构建期被替换成
 *      字面量，这段分支会被直接消除）；
 *   3. 查不到就返回 null，调用方回退到我们自己的词图 / 不渲染。
 *
 * 为什么清单做成 TS 常量而不是读 `manifest.json`：
 *   句子配图是在**客户端**组件里算的（`DictationPractice` 的 useMemo），
 *   客户端拿不到 `node:fs`。所以清单必须是可被打包的静态数据。
 */

/** 停用词：这些词即使有图也不该当「本句主词」，否则图与句意完全无关。 */
const STOPWORDS = new Set([
  "a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "at", "for", "with",
  "is", "am", "are", "was", "were", "be", "been", "being", "do", "does", "did", "done",
  "have", "has", "had", "will", "would", "can", "could", "may", "might", "must", "shall",
  "should", "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them",
  "my", "your", "his", "its", "our", "their", "this", "that", "these", "those",
  "yes", "no", "not", "please", "hello", "hi", "thank", "thanks", "oh", "wow",
])

function normalizeWord(raw: string): string {
  return raw.toLowerCase().replace(/^[^a-z]+|[^a-z'-]+$/g, "")
}

/** 某个词有没有预览图；没有返回 null。仅开发态生效。 */
export function getWxPreviewImage(word: string | null | undefined): string | null {
  if (process.env.NODE_ENV !== "development") return null
  const key = normalizeWord(String(word ?? ""))
  return key ? (WX_PREVIEW_IMAGES[key] ?? null) : null
}

/** `pos` 字段在库里有中文、英文缩写、大写三种写法，统一判一次。 */
function isContentPos(pos: string | null | undefined): "strong" | "weak" | "none" {
  const p = String(pos ?? "").toLowerCase()
  if (!p) return "none"
  // 名词/动词最容易被画成一张具体图；形容词次之；其余（代词/介词）不优先。
  if (/noun|名词|\bn\b/.test(p)) return "strong"
  if (/verb|动词|\bv\b/.test(p)) return "strong"
  if (/adj|形容词/.test(p)) return "weak"
  return "none"
}

/**
 * 从一句里挑一个「主词」，返回它的预览图。
 *
 * 挑选顺序（与 docs/content-data-backlog.md §4 的方案一致）：
 *   1. `sentence.words` 里带词性的词，名词/动词优先，形容词次之；
 *   2. 跳过停用词、跳过没有图的词、跳过长度 < 2 的碎片；
 *   3. 都没有就退回对 `english` 直接分词，按出现顺序取第一个有图的实词。
 *
 * 注意这是**近似**：图与句意只是相关，不是逐句插画。UI 文案不要写成
 * 「本句配图」，说「相关配图」更准确。
 */
export function pickSentencePreviewImage(
  english: string | null | undefined,
  words?: ReadonlyArray<{ english?: string; pos?: string }> | null,
): string | null {
  if (process.env.NODE_ENV !== "development") return null

  const candidates: Array<{ word: string; score: number }> = []

  for (const w of words ?? []) {
    const key = normalizeWord(String(w?.english ?? ""))
    if (key.length < 2 || STOPWORDS.has(key)) continue
    if (!WX_PREVIEW_IMAGES[key]) continue
    const rank = isContentPos(w?.pos)
    candidates.push({ word: key, score: rank === "strong" ? 2 : rank === "weak" ? 1 : 0 })
  }

  if (candidates.length === 0) {
    for (const token of String(english ?? "").split(/\s+/)) {
      const key = normalizeWord(token)
      if (key.length < 2 || STOPWORDS.has(key)) continue
      if (WX_PREVIEW_IMAGES[key]) candidates.push({ word: key, score: 0 })
    }
  }

  if (candidates.length === 0) return null
  // 分数高的优先；同分保持原顺序（稳定排序），即句子里先出现的词先选。
  candidates.sort((a, b) => b.score - a.score)
  return WX_PREVIEW_IMAGES[candidates[0].word] ?? null
}
