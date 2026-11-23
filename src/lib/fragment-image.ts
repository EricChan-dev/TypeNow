/**
 * 拆句重组（短语）阶段的配图：从片段文本里挑一个「画得出来」的词，交给词图。
 *
 * ── 为什么短语用词图，而不是句图 ──────────────────────────────────────────────
 *
 * 2026-11 用户定的产品逻辑：**图属于短语，不属于整句**。
 *
 *   · 拆句重组阶段，屏幕上是「in the morning」这样一个短语 —— 这时候该给图，
 *     因为图就是在解释这个短语说的是什么；
 *   · 整句阶段，屏幕上是整句话，句子语义由上下文决定，一张图既画不全也容易
 *     误导（`He is going to school tomorrow` 画什么都是半对）；
 *   · 还有一层现实原因：句图素材（OSS 上两万多张）是按**整句文本哈希**命名的，
 *     整句一不显示，那批图就全废了；而词图是**按词**命名、一图一义，全站共用，
 *     正好能覆盖短语里最核心的那个词。
 *
 * 所以这里不查句图，只查 `getWordImage()` —— 词图清单见 `lib/word-images`
 * （本地 50 + CDN 一万多个词）。
 *
 * ── 怎么挑那个词 ──────────────────────────────────────────────────────────────
 *
 * **从右往左**挑第一个有图的实词。理由是英语短语的语义中心通常靠后：
 *
 *   · `a red apple`      → apple（不是 red，不是 a）
 *   · `go to school`     → school
 *   · `in the morning`   → morning
 *   · `at the zoo`       → zoo
 *
 * 反过来「从句首挑」会挑到冠词、介词、动词原形（`go`），图就跑了。虚词、
 * 代词、助动词、常见副词（`very` / `always` / `then`）一律跳过 —— 哇学社给
 * `the` 配一碗苹果那种「有图但不对应释义」的装饰，我们不学。
 *
 * 复数走一步回退（`apples` → `apple`、`stories` → `story`）：词图清单只收原形，
 * 而短语里出现复数太常见了。不做 -ing / -ed 回退 —— 形态变化后词性通常也变了，
 * 猜错比不配图更糟。
 */
import { dictationTokens } from "./dictation-tokens"
import { getWordImage, hasWordImage } from "./word-images"

/**
 * 不参与配图的词：冠词、代词、介词、连词、助动词、常见副词。
 *
 * 判据只有一条 —— **这个词单独画出来能不能代表短语的意思**。`the`、`of`、
 * `is` 画什么都只能画成装饰；`very`、`always`、`then` 虽然词图清单里有图，
 * 但它们在短语里几乎从来不是语义中心，挑中它们等于挑错。
 */
const SKIP = new Set([
  // 冠词 / 限定词
  "a", "an", "the", "this", "that", "these", "those", "some", "any", "all", "both",
  "each", "every", "either", "neither", "another", "other", "such", "own", "same",
  // 代词
  "i", "you", "he", "she", "it", "we", "they", "me", "him", "her", "us", "them",
  "my", "your", "his", "its", "our", "their", "mine", "yours", "hers", "ours",
  "theirs", "myself", "yourself", "himself", "herself", "itself", "ourselves",
  "themselves", "who", "whom", "whose", "which", "what", "someone", "something",
  "anyone", "anything", "everyone", "everything", "nobody", "nothing",
  // 介词
  "of", "to", "in", "on", "at", "by", "for", "from", "with", "without", "about",
  "around", "across", "through", "during", "between", "behind", "beside", "near",
  "off", "up", "down", "out", "into", "onto", "over", "under", "after", "before",
  "above", "below", "against", "among", "along", "toward", "towards", "upon",
  // 连词 / 疑问词
  "and", "or", "but", "so", "if", "then", "than", "because", "while", "when",
  "where", "why", "how", "though", "although", "unless", "until", "whether",
  // 助动词 / be
  "am", "is", "are", "was", "were", "be", "been", "being", "do", "does", "did",
  "done", "have", "has", "had", "will", "would", "shall", "should", "can", "could",
  "may", "might", "must", "ought",
  // 否定 / 应答
  "not", "no", "yes", "yeah", "ok", "okay",
  // 高频副词（有图但不是语义中心）
  "very", "too", "also", "just", "only", "even", "still", "again", "ever", "never",
  "always", "often", "sometimes", "usually", "now", "here", "there", "quite",
  "rather", "almost", "already", "yet", "soon", "later", "maybe", "perhaps",
  // 2026-11 覆盖率审计补漏：这些词仍在句子里高频出现、又不该画成配图，
  // 之前漏在集合外，统计时被当成「缺图实词」（`as` 一档就占 0.5% 词次）。
  "as", "since", "past", "inside", "outside", "within", "till", "per", "via",
  "despite", "throughout", "beyond", "beneath", "except", "plus", "versus",
  "besides", "instead", "however", "therefore", "otherwise", "meanwhile",
  "anyway", "else", "oh",
])

/** 复数回退的候选顺序：原形 → 去 es → 去 s → ies 换 y。 */
function variants(word: string): string[] {
  const out = [word]
  if (word.length > 3 && word.endsWith("ies")) out.push(`${word.slice(0, -3)}y`)
  if (word.length > 3 && word.endsWith("es")) out.push(word.slice(0, -2))
  if (word.length > 2 && word.endsWith("s")) out.push(word.slice(0, -1))
  return out
}

/**
 * 片段里真正用来配图的那个词（小写原形）；挑不到就返回 null。
 *
 * 拆出来单独导出是为了两件事：单测能直接断言「挑的是哪个词」（只断言 URL 的话，
 * 换 CDN 前缀就要改一堆用例），以及将来做覆盖率统计时能按词聚合。
 */
export function fragmentImageWord(text: string | null | undefined): string | null {
  const tokens = dictationTokens(String(text ?? ""))
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    // 所有格 `Mum's` 剥成 `mum` —— 词图清单里有 mum，没有 mum's。
    const token = tokens[i].replace(/['’]s$/, "")
    if (token.length < 2) continue
    // 只要纯字母（可带连字符）：数字、符号、中英混排一律跳过。
    if (!/^[a-z][a-z-]*$/.test(token)) continue
    if (SKIP.has(token)) continue
    for (const candidate of variants(token)) {
      // 用 hasWordImage（精确命中）而不是 getWordImage（带回退）：回退在挑词阶段
      // 会把 `apples` 也判成「有图」，于是返回 `apples` 而不是清单里的原形 `apple`。
      if (hasWordImage(candidate)) return candidate
    }
  }
  return null
}

/**
 * 片段的配图地址；没有就返回 null。
 *
 * 与 `getWordImage` 同样是「null 就整块不渲染」—— 不留占位灰块。
 */
export function getFragmentImage(text: string | null | undefined): string | null {
  const word = fragmentImageWord(text)
  return word ? getWordImage(word) : null
}
