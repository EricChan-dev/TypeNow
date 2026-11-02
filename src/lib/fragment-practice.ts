/**
 * 拆句重组（fragment practice）的数据层 —— 把库里 `sentences.chunks` 裁成
 * 一串「可以按顺序逐段听写」的片段。
 *
 * ## 产品规则（2026-11 定稿）
 *
 * 去掉衔接词、虚词，只留要练的主要短语（主谓宾这种）。所以片段之间**允许留空**
 * —— 被跳过的是 `is`、`do you`、`or` 这类用户敲起来没意义的词，它们不单独成段。
 *
 * ## 为什么不能直接按数组顺序取片段
 *
 * 只有**线性互斥**的分段（数组里每一项都是句子的一截，按数组顺序拼起来正好等于
 * 原句）才吃得上数组顺序。我们的 `chunks` 是**层级累积**型：数组里同时含短片段、
 * 由短片段组合出的长片段、甚至整句本身，还常常不按顺序。实测 6000 条带 chunks
 * 的句子：**0%** 能按数组顺序拼回原句。照抄会让用户把整句听写七八遍
 * （样例：`Our relationships / with others / Our relationships with others /
 * the single most important factor / … / <整句>`）。
 *
 * ## 算法
 *
 * 把 chunks 当作**候选片段集合**，在原句词序列上跑一个允许跳词的加权 DP
 * （细节见 `linearizeChunks` 的注释）：
 * - 跳过虚词几乎免费 → 实现「去掉衔接词」；
 * - 跳过实词几乎不可能 → 实词一个不漏；
 * - 每多一段付费 → 少拆，用户少过几关；
 * - 纯虚词片段额外付费 → `[is]` 不单独成段。
 *
 * 改版前要求「恰好铺满」，实测 16.3% 的句子因为数据里漏标一两个虚词就整句退化；
 * 改版后这些句子照样能拆，同时纯虚词片段占比从 13.5% 降到接近 0。
 *
 * 纯净模块：无 React、无 DOM、无 DB，可直接单测。
 */

import type { Chunk, Sentence, Word } from "@/types"
import { normalizeSentenceForComparison } from "@/lib/structured-answer"
import {
  PROPER_NAME_POS,
  buildSlotHints,
  cleanWordForNameLookup,
  dictationTokens,
  isAutoFilledToken,
} from "@/lib/dictation-tokens"

/** 一个可以单独听写的片段。 */
export interface PracticeFragment {
  text: string
 /** 中文提示。库字段是 `chinese`，其余键是兼容回退。 */
  meaning: string
  /**
   * 硬编码 `'chunk'`：不读数据里的成分字段，成分名一律取这个常量。
   */
  component: string
  /** 在原句词序列里的起点下标（0 基，闭区间）。只有 `linearizeChunks` 会填。 */
  start?: number
  /** 终点下标（开区间）。`start`/`end` 用来判断两个片段在原句里是否相邻。 */
  end?: number
}

/** 纯数字/标点片段（如日期、编号）不构成可练内容，直接剔除。 */
const PURE_NUMBER_FRAGMENT = /^[\d\s.,!?;:()\-—]+$/

/** 末尾所有格剥离（`'s` / `s'`）。 */
function stripTokenPossessive(token: string): string {
  return token.replace(/['`’]s$/i, "").replace(/s['`’]$/i, "s")
}

/** 归一化后切成词（用于铺满比对）。 */
function words(text: string): string[] {
  return normalizeSentenceForComparison(text).split(" ").filter(Boolean)
}

/**
 * 把 `chunks`（可能是数组，也可能是 JSON 字符串）解成候选片段。
 * 字符串则 `JSON.parse`，非数组或空 → 空数组，
 * 逐项取 text/meaning，text 为空则跳过。
 */
function parseCandidates(chunks: unknown): Array<PracticeFragment & { order: number }> {
  let raw: unknown = chunks
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw)
    } catch {
      return []
    }
  }
  if (!Array.isArray(raw) || raw.length === 0) return []

  return raw
    .map((item, index) => {
      const rec = (item ?? {}) as Record<string, unknown>
 // 优先读库字段 `text`，兼容 `en || Text`。
      const text = String(rec.text ?? rec.en ?? rec.Text ?? "").trim()
 // 优先读库字段 `chinese`，兼容 `zh || meaning || translation || Meaning`。
      const meaning = String(
        rec.chinese ?? rec.zh ?? rec.meaning ?? rec.translation ?? rec.Meaning ?? "",
      ).trim()
      const order = typeof rec.order === "number" ? rec.order : Number(rec.order)
      return {
        text,
        meaning,
        component: "chunk",
        order: Number.isFinite(order) ? order : index,
      }
    })
    .filter((f) => f.text.length > 0)
}

/**
 * 去掉「整个片段都是人名」的候选。
 *
 * 我们目前**没有** NER 标注 —— `words[].pos` 存的是中文词性（「代词」「名词」），
 * 不是 `person_name`。所以传入的 `personNameTokens` 通常是空集，这个过滤是
 * 惰性的；实现保留是为了口径一致，等日后接上 NER 就自动生效。
 */
export function filterPersonNameOnlyFragments(
  fragments: PracticeFragment[],
  personNameTokens: ReadonlySet<string>,
): PracticeFragment[] {
  if (fragments.length === 0 || personNameTokens.size === 0) return fragments
  return fragments.filter((frag) => {
    const tokens = frag.text
      .toLowerCase()
      .replace(/[.,!?;:"()—\-]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
    if (tokens.length === 0) return true
    return !tokens.every(
      (t) => personNameTokens.has(t) || personNameTokens.has(stripTokenPossessive(t)),
    )
  })
}

/**
 * 从 `sentence.words` 收集人名 token（当前数据下为空集，见上）。
 *
 * 收集算法：
 * 先剥末尾所有格（`Jeremy Short's` → `Jeremy Short`）；**剥完仍含空格**的
 * 视为多词人名，把**每个 part** 分别登记（`jeremy`、`short`）；否则整体登记。
 * part 的去标点口径含连字符、**不含撇号**，见
 * `cleanWordForNameLookup`。
 */
export function personNameTokensFromWords(wordsData: Word[] | null | undefined): Set<string> {
  const set = new Set<string>()
  if (!Array.isArray(wordsData)) return set
  for (const w of wordsData) {
    const pos = (w?.pos ?? "").trim().toLowerCase()
    if (!(PROPER_NAME_POS as readonly string[]).includes(pos)) continue
    const rawWord = (w.english ?? "").trim()
    if (!rawWord) continue
    const cleanedRaw = stripTokenPossessive(rawWord)
    if (/\s/.test(cleanedRaw)) {
      for (const part of cleanedRaw.split(/\s+/).filter(Boolean)) {
        const key = cleanWordForNameLookup(part)
        if (key) set.add(key)
      }
    } else {
      const key = cleanWordForNameLookup(cleanedRaw)
      if (key) set.add(key)
    }
  }
  return set
}

/**
 * 过滤 + 兜底：先做人名过滤、再剔纯数字片段，**过滤后为空则回退原始片段**，
 * 避免把有数据的句子清成没数据。
 */
function finalizeFragments(
  fragments: PracticeFragment[],
  personNameTokens: ReadonlySet<string>,
): PracticeFragment[] {
  const byName = filterPersonNameOnlyFragments(fragments, personNameTokens)
  const byNumber = byName.filter((f) => !PURE_NUMBER_FRAGMENT.test(f.text))
  return byNumber.length > 0 ? byNumber : fragments
}

/** 多一个片段就多过一关：片段数本身要付费，别把一句话拆得太碎。 */
const FRAGMENT_COST = 3
/** 跳过虚词的代价（几乎免费）—— 「去掉衔接词」就是靠这一项实现的。 */
const SKIP_FUNCTION_COST = 1
/** 跳过实词的代价：高到 DP 只在实在没候选覆盖时才跳过。 */
const SKIP_CONTENT_COST = 1000
/** 整段都是虚词的片段额外付费：这种片段用户敲起来没有意义。 */
const PURE_FUNCTION_FRAGMENT_COST = 5
/** 超过这个长度的片段开始按词加价，避免又把整句粘成一大坨。 */
const LONG_FRAGMENT_TOKENS = 8
const LONG_FRAGMENT_COST_PER_TOKEN = 0.5
/** 片段至少盖住原句这么多词，否则不值得拆（直接整句听写更干脆）。 */
const MIN_COVERAGE = 0.4

/**
 * 一个候选片段单独作为一关的代价。
 *
 * 三项：基础关卡成本、纯虚词惩罚、过长惩罚。实词多少**不**直接加分 ——
 * 否则 DP 会偏好「一大坨」，那是我们要避免的方向。
 */
function fragmentCost(segTokens: string[]): number {
  const content = segTokens.filter((t) => !FRAGMENT_STOP_WORDS.has(t)).length
  const pure = content === 0 ? PURE_FUNCTION_FRAGMENT_COST : 0
  const long =
    segTokens.length > LONG_FRAGMENT_TOKENS
      ? (segTokens.length - LONG_FRAGMENT_TOKENS) * LONG_FRAGMENT_COST_PER_TOKEN
      : 0
  return FRAGMENT_COST + pure + long
}

/**
 * 把 chunks 拆成可逐段听写的片段数组。
 *
 * ## 2026-11 改版：从「铺满式切分」改成「留空式挑重点」
 *
 * 旧实现要求片段**恰好铺满整句**（一个词都不能漏），于是大量句子（实测 16.3%）
 * 因为数据里某一两个虚词没有片段覆盖而整句退化成整句听写；而能铺满的那些，
 * 又是把层级累积的 chunks 拆到原子层，出来一堆 `[is]` `[do you]` `[or]`
 * 这种纯虚词片段（实测占 13.5%）。
 *
 * 现在的规则是产品口径：**去掉衔接词、虚词，只留要练的主要短语**。
 * 用一个允许「跳词」的加权 DP：
 * - 跳过虚词几乎免费（`SKIP_FUNCTION_COST`）—— 这正是「去掉衔接词」；
 * - 跳过实词几乎不可能（`SKIP_CONTENT_COST`）—— 实词一个都不能丢；
 * - 每多一个片段付 `FRAGMENT_COST` —— 少拆，用户少过几关；
 * - 纯虚词片段额外付费 —— `[is]`、`[do you]` 不单独成段。
 *
 * 名字（人名/地名）不靠这里剔除：它们在片段里是**预设只读槽**，用户不用敲，
 * 留着反而保留了完整语境。整段都是名字的片段由 `fragmentsForSentence` 剔掉。
 *
 * @param chunks  `sentences.chunks`（数组或 JSON 字符串）
 * @param sentence 原句（`sentences.english`），候选片段的比对目标
 * @param personNameTokens 人名 token 集（没有 NER 时传空集）
 * @returns 至少 2 段、实词全覆盖、覆盖率 ≥ `MIN_COVERAGE` 时返回片段数组；
 *          否则返回 null（该句不做拆句重组，直接整句听写）
 */
export function linearizeChunks(
  chunks: unknown,
  sentence: string,
  personNameTokens: ReadonlySet<string> = new Set(),
): PracticeFragment[] | null {
  const candidates = parseCandidates(chunks)
  if (candidates.length === 0) return null

  const target = words(sentence)
  if (target.length === 0) return null
  const n = target.length
  const targetKey = target.join(" ")

 // 这里**按 order 升序**遍历，让同长度的候选里「序号更小者」优先 ——
  // 因为我们的数组是层级累积的，低 order 更接近原子片段。
  // DP 只在「严格更优」时替换，所以先遍历到的那条胜出。
  const ordered = candidates
    .map((c, index) => ({ c, index }))
    .sort((a, b) => (a.c.order !== b.c.order ? a.c.order - b.c.order : a.index - b.index))
    .map((x) => x.c)

  interface Placement {
    start: number
    len: number
    seg: number
    cost: number
  }

  // 候选片段在原句上的所有落点（同一片段可能出现在句子的不同位置）
  const byStart = new Map<number, Placement[]>()
  ordered.forEach((c, seg) => {
    const segTokens = words(c.text)
    const len = segTokens.length
    if (len === 0 || len > n) return
    const key = segTokens.join(" ")
    // 整句本身不算「片段」：它就是紧随其后的整句听写，拆句重组取它下面的层级
    if (key === targetKey) return
    const cost = fragmentCost(segTokens)
    for (let start = 0; start + len <= n; start++) {
      if (target.slice(start, start + len).join(" ") !== key) continue
      const list = byStart.get(start)
      const p: Placement = { start, len, seg, cost }
      if (list) list.push(p)
      else byStart.set(start, [p])
    }
  })

  /**
   * `dp[pos][k]` = 处理完 `target[0..pos)` 的最优状态。
   *
   * `k` 是「已经放下的片段数」压缩成 0 / 1 / 2（2 表示 ≥2 段）。
   *
   * 为什么要带片段数：我们要求**至少 2 段**（1 段就等于整句听写，不算拆句），
   * 但纯按代价最小化，最优解常常是「把开头的 `Do you` 丢掉、只留一个短语」，
   * 拼出 1 段后被判 null，整句白白退化（实测 9.6% 的句子会这样丢）。
   * 带上 k 就能在「至少 2 段」的约束下重新求最优。
   *
   * ── 为什么状态里还要带 `maxChars`（2026-11 加）────────────────────────────
   * 只按 `cost` 比大小的话，很多句子会出现**代价完全相同的两种切法**，
   * 例如 `It is not important for me`：
   *     · `It is`(2 词) + `not important for me`(4 词)
   *     · `It is not important`(4 词) + `for me`(2 词)
   * 两边的片段数、虚词、超长惩罚全都一样，于是由遍历顺序（chunk 序号小的先）
   * 裁决 —— 而「序号小」恰好是**原子片段**，结果系统性地切成「小头 + 大尾」：
   *     `you don't like to do it` → `you` / `don't like to do it`
   *     `you have to help me`     → `you` / `have to help me`
   * 一个词单独成一关，用户看到的是「拆句重组怎么只让我打个 you」。
   *
   * 用户实际抱怨的就是这一类（原话：「打开拆句重组后……第二句变成
   * it is not important」）。所以代价相同时，再比**最长那一段的字符数**，
   * 越小越好 —— 打字负担是按字符算的，这样切出来的各段长度更接近，
   * 上面两个例子都会切成 `It is not important` / `for me`、
   * `you don't like` / `to do it` 这种更像「一口气」的分法。
   */
  interface DpState {
    cost: number
    /** 已选片段里最长那段的字符数（打字负担的均衡指标）。 */
    maxChars: number
  }
  const better = (a: DpState, b: DpState | null): boolean =>
    b === null || a.cost < b.cost || (a.cost === b.cost && a.maxChars < b.maxChars)

  const dp: Array<Array<DpState | null>> = Array.from({ length: n + 1 }, () => [null, null, null])
  const step: Array<Array<{ p: Placement | null; prevK: number } | null>> = Array.from(
    { length: n + 1 },
    () => [null, null, null],
  )
  dp[0][0] = { cost: 0, maxChars: 0 }

  /** 放一个片段后片段数加一，封顶在 2（「≥2」）。 */
  const bump = (k: number) => (k < 2 ? k + 1 : 2)

  /** 片段 `[from, to)` 的字符数（含词间空格，与实际要敲的长度同口径）。 */
  const charsOf = (from: number, to: number) => target.slice(from, to).join(" ").length

  for (let pos = 0; pos < n; pos++) {
    for (let k = 0; k < 3; k++) {
      const base = dp[pos][k]
      if (!base) continue
      // ① 跳过这个词（虚词几乎免费，实词几乎禁止）
      const skip =
        base.cost + (FRAGMENT_STOP_WORDS.has(target[pos]) ? SKIP_FUNCTION_COST : SKIP_CONTENT_COST)
      const skipped: DpState = { cost: skip, maxChars: base.maxChars }
      if (better(skipped, dp[pos + 1][k])) {
        dp[pos + 1][k] = skipped
        step[pos + 1][k] = { p: null, prevK: k }
      }
      // ② 在这里放一个候选片段
      for (const p of byStart.get(pos) ?? []) {
        const end = pos + p.len
        const nextK = bump(k)
        const placed: DpState = {
          cost: base.cost + p.cost,
          maxChars: Math.max(base.maxChars, charsOf(pos, end)),
        }
        if (better(placed, dp[end][nextK])) {
          dp[end][nextK] = placed
          step[end][nextK] = { p, prevK: k }
        }
      }
    }
  }

  if (!dp[n][2]) return null

  const picked: PracticeFragment[] = []
  let cur = n
  let k = 2
  while (cur > 0) {
    const st = step[cur][k]
    if (!st) return null
    if (st.p) {
      picked.unshift({ ...ordered[st.p.seg], start: st.p.start, end: cur })
      cur = st.p.start
    } else {
      cur -= 1
    }
    k = st.prevK
  }

  // 只剩一段就不叫「拆句」了：与整句练习重复，也没有分段的节奏
  if (picked.length <= 1) return null

  // 实词必须全被覆盖 —— 少一个实词都是漏练
  const covered = new Array<boolean>(n).fill(false)
  for (const frag of picked) {
    for (let i = frag.start ?? 0; i < (frag.end ?? 0); i++) covered[i] = true
  }
  const uncoveredContent = target.filter((t, i) => !covered[i] && !FRAGMENT_STOP_WORDS.has(t)).length
  if (uncoveredContent > 0) return null
  const coverage = covered.filter(Boolean).length / n
  if (coverage < MIN_COVERAGE) return null

  return finalizeFragments(picked, personNameTokens)
}

/**
 * 「相邻 3 段合并档」：把线性化后的片段每 3 段拼成一组（余数并入最后一组），
 * 作为单段练习与整句练习之间的过渡档。
 *
 * 练习阶梯：逐段听写全部通过 → 按合并档再听写一遍（更大的语块、更接近
 * 真实语流）→ 回整句。合并是纯计算（文本拼接），零 DB / 零 LLM。
 *
 * **只合并原句里相邻的片段**：改版后片段之间允许有被跳过的虚词（留空），
 * 把 `[in the morning]` 和 `[I go to school]` 直接拼成一句会造出原句里
 * 根本不存在的文本，听写和朗读都会对不上。遇到断口就另起一组。
 *
 * @returns 合并后的片段数组；凑不出**两**组时返回 null
 *          —— 只有一组时该组拼接恰好等于整句，会与紧随其后的整句练习重复。
 */
export function mergedFragmentGroups(
  fragments: PracticeFragment[],
  groupSize = 3,
): PracticeFragment[] | null {
  const n = fragments.length
  if (n < groupSize + 1) return null

  const groups: PracticeFragment[] = []
  let buf: PracticeFragment[] = []
  const flush = () => {
    if (buf.length === 0) return
    const text = buf.map((f) => f.text).join(" ")
    const meaning = buf
      .map((f) => f.meaning.trim())
      .filter(Boolean)
      .join("；")
    const head = buf[0]
    const tail = buf[buf.length - 1]
    groups.push({ text, meaning, component: "chunk", start: head.start, end: tail.end })
    buf = []
  }

  for (let i = 0; i < n; i++) {
    const cur = fragments[i]
    const prev = buf[buf.length - 1]
    // 相邻性：两个片段都有下标时要求首尾相接；缺下标（测试构造的数据）按相邻处理
    const adjacent =
      !prev ||
      prev.end === undefined ||
      cur.start === undefined ||
      prev.end === cur.start
    if (buf.length >= groupSize || !adjacent) flush()
    buf.push(cur)
  }
  flush()

  return groups.length >= 2 ? groups : null
}

/** `Sentence` 上的便捷封装：一次拿到候选片段（含人名 token 收集）。 */
/**
 * 这一段里有没有「用户需要动手输入」的词。
 *
 * 口径必须与练习页建槽**完全一致**，否则会出现「过滤时觉得能练、建槽时全是只读」
 * 的错位：`buildSlotHints` 判定人名（含跨句人名表与首字母大写兜底），
 * `isAutoFilledToken` 判定数字。两者任一成立，那个槽就是预设只读槽。
 *
 * `namePreset` 是「标点与人名」预设开关：关掉时人名要用户自己敲，那些
 * 「整段都是人名」的片段就重新变得可练，不能再滤掉。
 */
export function hasEditableToken(
  text: string,
  wordsData: Word[] | null | undefined,
  namePreset: boolean,
): boolean {
  const tokens = dictationTokens(text)
  if (tokens.length === 0) return false
  const hints = namePreset ? buildSlotHints(text, wordsData) : []
  return tokens.some((t, i) => !(hints[i]?.isName === true || isAutoFilledToken(t)))
}

/**
 * 当前句可以切出的听写片段（分层累积的 `chunks` 经 DP 线性化）。
 *
 * **整段都是预设只读槽的片段会被剔除**（线上实测 15,970 个片段里有 195 个：
 * `Li Wei.`、`, Lingling`、`Kangkang :` —— 用户既打不了字也提交不了，
 * 显示出来只会让他卡一下或以为坏了）。全部片段都被剔掉时返回 null，
 * 该句退化成整句练习。
 *
 * 剔除会打破「片段铺满全句」的性质，但只影响片段阶段：紧随其后的整句练习
 * 仍然覆盖全句，练习量没有减少。
 */
export function fragmentsForSentence(
  sentence: Sentence | null,
  options: { namePreset?: boolean } = {},
): PracticeFragment[] | null {
  if (!sentence) return null
  const namePreset = options.namePreset ?? true
  const all = linearizeChunks(
    sentence.chunks as Chunk[] | null | undefined,
    sentence.english ?? "",
    personNameTokensFromWords(sentence.words),
  )
  if (!all) return null
  const usable = all.filter((frag) => hasEditableToken(frag.text, sentence.words, namePreset))
  // 只剩一段就不叫「拆句」了：与整句练习重复，也没有分段的节奏。
  if (usable.length <= 1) return null
  return usable
}

/**
 * 从片段里挑「更适合配图」的核心词。
 *
 * 规则：去标点小写切词；**单个词直接返回**；实义词超过 4 个返回 null；
 * 用虚词表过滤后取实义词；去重后**倒序**返回（英语里名词多在后面，
 * 优先拿名词配图：`water the plants` → `['plants','water']`）。
 *
 * 注意：我们仓库没有 `GET /api/searchWord/image` 接口，所以这个函数的产物
 * 目前只用于决定「是否渲染配图位」——而因为没有图源，界面**不渲染**该容器。
 * 保留完整实现是为了口径一致，后续接上图源即可直接启用。
 */
export function extractCoreWords(text: string): string[] | null {
  if (!text) return null
  const clean = text.trim().replace(/[.,!?;:'"()—]/g, "").trim().toLowerCase()
  if (!clean) return null
  const list = clean.split(/\s+/).filter((w) => w.length > 0)
  if (list.length === 0) return null
  if (list.length === 1) return list

  const contentWords = list.filter((w) => !FRAGMENT_STOP_WORDS.has(w))
  if (contentWords.length === 0 || contentWords.length > 4) return null
  return [...new Set(contentWords)].reverse()
}

/** 配图核心词用的虚词表：这些词不作为核心词候选。 */
const FRAGMENT_STOP_WORDS = new Set([
  "a", "an", "the",
  "in", "on", "at", "to", "for", "of", "with", "by", "from", "up", "down",
  "into", "out", "about", "over", "under", "between", "through", "after",
  "before", "during", "without", "within", "along", "around", "across",
  "behind", "below", "above", "near", "off", "upon", "toward", "towards",
  "i", "me", "my", "mine", "you", "your", "yours",
  "he", "him", "his", "she", "her", "hers",
  "it", "its", "we", "us", "our", "ours",
  "they", "them", "their", "theirs",
  "this", "that", "these", "those",
  "myself", "yourself", "himself", "herself", "itself",
  "is", "am", "are", "was", "were", "be", "been", "being",
  "do", "does", "did", "will", "would", "shall", "should",
  "can", "could", "may", "might", "must",
  "have", "has", "had", "having",
  "and", "or", "but", "nor", "so", "yet",
  "not", "no", "very", "too", "also", "just", "then",
  "there", "here", "some", "any", "all", "each", "every",
])
