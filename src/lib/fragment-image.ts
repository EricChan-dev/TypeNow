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
import { getWordImage, hasWordImage, resolveWordImageKey } from "./word-images"
import { buildPosIndex, type PosTaggedWord, type WordPosCategory } from "./word-pos"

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

/** 一次挑词的结果：挑中谁、它的词性、以及走的是哪条规则。 */
export interface FragmentImagePick {
  /** 词图清单里的那个词（可能是复数回退后的原形）。 */
  word: string
  /** 词性归类；不知道就是 null（见 `lib/word-pos`）。 */
  pos: WordPosCategory | null
  /**
   * `noun` = 名词优先那轮命中；`fallback` = 退回「最靠右的有图实词」。
   * 整句阶段靠它决定要不要出图（见 `lib/practice-image`）。
   */
  via: "noun" | "fallback"
}

/** 名词优先那轮从哪头找，见 {@link FragmentImagePickOptions.nounOrder}。 */
export interface FragmentImagePickOptions {
  /**
   * 短语阶段用 `rightmost`（默认）：短语的语义中心靠后（`in the morning` →
   * morning、`a red apple` → apple）。
   *
   * 整句阶段用 `leftmost`：整句的主语几乎总是句子里第一个名词，而靠后的名词常常
   * 只是数词短语的一部分 —— `His sister is two years old.` 里 `sister` 是主语，
   * `years` 属于「两岁」这个量，画 `years`（一堆年份）同样是错图。
   */
  nounOrder?: "rightmost" | "leftmost"
  /** 是否在精确/复数未命中时启用 `resolveWordImageKey`（同指别名 + 词形还原）。默认 false。 */
  allowLemmaFallback?: boolean
}

/**
 * 片段/整句里真正用来配图的那个词；挑不到就返回 null。
 *
 * ── 为什么先找名词（2026-11）────────────────────────────────────────────────
 *
 * 只有「最靠右」一条规则时，整句 `His sister is two years old.` 会挑到 `old`
 * （形容词，词图是一张拄拐杖的老人图），用户看到的就是「他妹妹两岁了」配个老头。
 * 同课还有 `Her little cousin is three years old.`、`My little brother is one
 * year old.` 都是这个错。
 *
 * 名词是画面主体，所以第一轮只认词性为名词的候选，一个都没有时才退回原规则 ——
 * 短语阶段本来就以名词为中心（`in the morning` 的 morning、`go to school` 的
 * school），两轮结果基本一致，只有整句里会分开。
 *
 * `words` 传的是接口里的 `Sentence.words`（带词性）。**不传也能用**：那样只有
 * 原规则，行为与 2026-11 之前完全一致（老调用方、老测试不受影响）。
 */
export function fragmentImagePick(
  text: string | null | undefined,
  words?: readonly PosTaggedWord[] | null,
  options: FragmentImagePickOptions = {},
): FragmentImagePick | null {
  const tokens = dictationTokens(String(text ?? ""))
  const posIndex = buildPosIndex(words)
  // 从右往左扫，所以 picks 天然是「右 → 左」的顺序。
  const picks: FragmentImagePick[] = []

  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    // 所有格 `Mum's` 剥成 `mum` —— 词图清单里有 mum，没有 mum's。
    const token = tokens[i].replace(/['’]s$/, "")
    if (token.length < 2) continue
    // 只要纯字母（可带连字符）：数字、符号、中英混排一律跳过。
    if (!/^[a-z][a-z-]*$/.test(token)) continue
    if (SKIP.has(token)) continue
    let matched = false
    for (const candidate of variants(token)) {
      // 用 hasWordImage（精确命中）而不是 getWordImage（带回退）：回退在挑词阶段
      // 会把 `apples` 也判成「有图」，于是返回 `apples` 而不是清单里的原形 `apple`。
      if (hasWordImage(candidate)) {
        // 词性按**原词**查（`years` 在 words 里就是 years），回退成原形后再查
        // 只会查不到。
        picks.push({ word: candidate, pos: posIndex?.get(token) ?? null, via: "fallback" })
        matched = true
        break
      }
    }
    if (!matched && options.allowLemmaFallback) {
      const resolved = resolveWordImageKey(token)
      if (resolved) {
        picks.push({ word: resolved, pos: posIndex?.get(token) ?? null, via: "fallback" })
      }
    }
  }

  const nouns = picks.filter((p) => p.pos === "noun")
  if (nouns.length > 0) {
    const noun = options.nounOrder === "leftmost" ? nouns[nouns.length - 1] : nouns[0]
    return { ...noun, via: "noun" }
  }
  return picks[0] ?? null
}

/**
 * 片段里真正用来配图的那个词（小写原形）；挑不到就返回 null。
 *
 * 拆出来单独导出是为了两件事：单测能直接断言「挑的是哪个词」（只断言 URL 的话，
 * 换 CDN 前缀就要改一堆用例），以及将来做覆盖率统计时能按词聚合。
 */
export function fragmentImageWord(
  text: string | null | undefined,
  words?: readonly PosTaggedWord[] | null,
): string | null {
  return fragmentImagePick(text, words)?.word ?? null
}

/**
 * 片段的配图地址；没有就返回 null。
 *
 * 与 `getWordImage` 同样是「null 就整块不渲染」—— 不留占位灰块。
 */
export function getFragmentImage(
  text: string | null | undefined,
  words?: readonly PosTaggedWord[] | null,
): string | null {
  const pick = fragmentImagePick(text, words)
  return pick ? getWordImage(pick.word) : null
}
