/**
 * 听写模式的分词与判题。
 *
 * 为什么不复用 `typing-compare.ts`：那个模块服务的是**旧版**练习页，
 * 它的归一化更宽（额外把 en dash `–`、minus `−` 折成 `-`，
 * 把省略号 `…` 折成 `...`）。而本模块的分词在抹标点时**只**抹
 * `[.,!?;:"()—]`（em dash），en dash 是被原样留在词里的。
 * 若拿旧模块判题，「用户敲的」与「期望的」会在一小撮含 en dash 的句子上
 * 出现不该有的宽松通过 —— 判题口径必须严格一致，
 * 所以这里另起一份。
 *
 * 纯净模块：无 React、无 DB、无 DOM，可直接单测。
 */

import type { Word } from "@/types"
import { isKnownPersonName } from "@/lib/person-names"

/**
 * 词性三态里的两个哨兵值（原文出处见 `word-align.ts`）。
 *
 * 定义放在这里，是因为**分词模块是词性字符串的最低层**：`word-align` 生成它们，
 * 展示层（`pos-labels` / `annotated-sentence`）与本文的槽位提示都要判定它们，
 * 各写一份字面量迟早会漂。`word-align` 仍然对外 re-export 同名常量，
 * 既有 import 路径不受影响。
 */
export const WORD_SENTINEL = "词"
export const PUNCT_SENTINEL = "标点"

/**
 * 引号/连字符归一。
 *
 * 注意它**不**处理 en dash（`–`）、minus（`−`）、省略号：这些句间标点
 * 不做转换。em dash `—` 会在分词阶段
 * 被当标点抹掉，en dash 则留在词里 —— 这是既定口径。
 */
export function normalizeQuotes(text: string): string {
  return (
    text
      .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
      .replace(/[\u2010\u2011\uFE63\uFF0D]/g, "-")
      // 省略号统一成三个点，随后当标点抹掉；不统一的话 `…` 会粘在词尾，
      // 用户得敲一个键盘上根本没有的字符。
      .replace(/\u2026/g, "...")
  )
}

/**
 * 把一个句子切成听写槽位。
 *
 * 分词流水线：
 *   normalizeQuotes(sentence).toLowerCase()
 *     .replace(/[.,!?;:"()—–]/g, ' ')
 *     .split(/\s+/).filter(w => w.length > 0)
 *
 * 抹掉标点意味着**用户永远不需要敲标点**；撇号与连字符保留，
 * 意味着 don't / well-known 里的 `'` 和 `-` 必须自己敲出来。
 *
 * 标点类里同时列了 em dash（U+2014）与 en dash（U+2013）。这不是随手加的：
 * 导出内容里 `well–known`（U+2013）与 `word—word`（U+2014）都有，而
 * normalizeQuotes 只处理弯引号与真正的连字符（U+2010/2011）。留着它们的话，
 * 用户照着屏幕敲 `-` 永远判错，而两个字符肉眼几乎一样、没人能看出差在哪。
 * 破折号一律当分隔符处理 —— 词会被拆成两个槽，至少是"能打对"的。
 */
export function dictationTokens(sentence: string): string[] {
  return normalizeQuotes(sentence)
    .toLowerCase()
    .replace(/[.,!?;:"()—–，。？！；：（）【】]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0)
}

export function normalizeDictationInput(value: string): string {
  return normalizeQuotes(value.trim().toLowerCase())
}

/**
 * 单词判题：**精确相等**，没有模糊匹配、没有编辑距离。
 *
 * expected 侧也要过一遍 normalizeQuotes（因为槽位里显示的是原始大小写
 * 词形，用户敲的会被 lower），所以两侧都要归一后再比。
 */
export function isDictationMatch(userValue: string, expected: string): boolean {
  return normalizeDictationInput(userValue) === normalizeQuotes(expected.toLowerCase())
}

/**
 * 该槽位是否「自动填入且只读」（**只看数字**，人名判定见 `buildSlotHints`）。
 *
 * 含数字的词（日期、价格、数量）不要求用户听写：从语音里听出 `2024` 与从
 * 语音里听出 `well-known` 不是同一种难度，前者纯靠背数字串。
 *
 * 人名**不**并进这个函数：它需要 `sentences.words` 的词性数据（异步下发、
 * 且拆句重组的片段文本要和整句的词表求交集），塞进这个纯字符串判定里会
 * 让「什么时候读得到数据」变成隐式条件。
 */
export function isAutoFilledToken(token: string): boolean {
  // 含数字（日期、价格、数量）或不含任何英文字母的纯符号槽位（如 OCR 残留 | / ____ / & / + / = / ~）：
  // 键盘无法输入或无法通过听写得出，自动预填只读避免卡死。
  return /\d/.test(token) || !/[a-z]/i.test(token)
}

/**
 * 拆句重组过滤「整段都是人名」用的词性口径。
 *
 * ⚠️ 与 `PERSON_NAME_POS` **故意不是同一份**：这里控制的是「哪些片段根本不值得
 * 练」，判定偏保守（只认显式的 `person_name`/`name`）。改宽会让「整段只有一个人名」
 * 的片段被剔掉，而片段是**铺满原句**的 —— 剔掉一段，这一课的练习序列就不再覆盖
 * 全句了。要动它得连 `fragment-practice.ts` 的铺满口径一起想。
 */
export const PROPER_NAME_POS = ["person_name", "name"] as const

/**
 * 「这是个人名」的词性标签。
 *
 * 线上 `sentences.words[].pos` 是两套标注口径混在一起：UD 标签（`PROPN`/`NOUN`…）
 * 与中文标签（`人名`/`专有名词`…）。实测人名只落在这两类里的 **4 种**写法：
 * `PROPN_PERSON`、`人名`，以及（预留给 NER 的）`person_name`/`name`。
 *
 * **不能把 `PROPN` / `专有名词` 也算进来**：那两个标签里混着 China、English、
 * Saturday、National Day —— 把它们变成只读，等于替用户跳过了「地名/语言/节日」
 * 这些真该练的词。
 *
 * 但同一个名字在不同句子里会被标成不同类别（`Lily` 在 A 句是 `人名`、在 B 句
 * 是 `PROPN`，只认上面四个标签会漏掉后者 —— 用户看到的就是「人名没默认填好」）。
 * 这个洞由 `person-names.ts` 的跨句人名表补：那张表是「标注器更常把它当人名」
 * 投票出来的，能救回 Lily/Sam/Tom，同时挡掉 Beijing/China/English。
 */
export const PERSON_NAME_POS = ["PROPN_PERSON", "人名", "person_name", "name"] as const

/**
 * 「明确不可能是人名」的词性。
 *
 * 只挡住**非名词类**的词性：形容词 / 动词 / 副词 / 介词 / 限定词 / 代词 / 助动词 /
 * 连词 / 数词 / 感叹词。名词（`NOUN`/`名词`/`n.`）故意**不在**这张表里 ——
 * 名字被标注成「名词」是线上很常见的事（`George` 在人物列表里就是名词），
 * 挡掉它会把 george/emily/lucy 这些正经人名全部打回「要用户手打」。
 *
 * 为什么需要这道闸：`person-names.ts` 是**快照**，判定依据是生成那一刻
 * 「它在别的句子里被标成人名的次数」。语料一长，某个词的真实用法就可能翻盘
 * —— `big` 就是这么进来的：`Big Ben`、课文里一条叫 Big 的狗贡献了 9 次人名证据，
 * 而它作为形容词出现了 7000 多次。命中人名表但本句词性写着 `ADJ` 时必须一票否决，
 * 否则「形容词 big」会被当成名字直接填好（2026-11 用户报的就是这个）。
 */
const NON_NAME_POS = new Set([
  "ADJ",
  "形容词",
  "adj.",
  "adj",
  "ADV",
  "副词",
  "adv.",
  "adv",
  "VERB",
  "动词",
  "v.",
  "verb",
  "ADP",
  "介词",
  "prep.",
  "PREP",
  "DET",
  "限定词",
  "det.",
  "PRON",
  "代词",
  "pron.",
  "AUX",
  "助动词",
  "aux.",
  "modal",
  "CCONJ",
  "SCONJ",
  "连词",
  "并列连词",
  "从属连词",
  "conj.",
  "NUM",
  "数词",
  "num.",
  "PART",
  "助词",
  "INTJ",
  "感叹词",
  "interj.",
])

/**
 * 人名键的清洗规则：去标点（含连字符，**不含撇号**）。
 * 拆句重组的片段过滤用它做 token 匹配，`buildSlotHints` 的人名集也用它。
 */
export function cleanWordForNameLookup(word: string): string {
  return word
    .trim()
    .toLowerCase()
    .replace(/[.,!?;:"()—\-]/g, "")
}

/**
 * 一个「可输入的词」在界面上怎么摆 —— 与 `dictationTokens()` 的元素一一对应。
 */
export interface PracticeWordToken {
  /** 小写词形，与 `dictationTokens()` 的输出**逐字相同**（判题口径不变）。 */
  word: string
  /** 原句里的原始大小写，只用于「句中人名」的大小写启发式判定。 */
  surface: string
  /** 紧挨在这个词**左边**的标点（开引号、左括号…）。 */
  prefix: string
  /** 紧挨在这个词**右边**的标点（逗号、句号、引号…）。 */
  suffix: string
}

/** 一个槽位在界面上的附加提示。 */
export interface PracticeSlotHint {
  /** 槽位左侧标点，只展示，用户不敲。 */
  prefix: string
  /** 槽位右侧标点，只展示，用户不敲。 */
  suffix: string
  /** 人名：直接填好并只读，不要求用户听写。 */
  isName: boolean
}

/**
 * 把句子切成「词 + 两侧标点」。
 *
 * 关键约束：词序列必须与 `dictationTokens(sentence)` **完全一致**。
 * 判题是按下标逐位比 `expected` 的，这里多一个少一个词都会让整句答案错位。
 * 所以切分只做「按同一组标点字符分段」：标点字符集与 `dictationTokens` 里
 * `.replace(/[.,!?;:"()—]/g, " ")` 用的**同一个**字符类，非标点段内再按空白切词。
 * 两条路径因此天然同构，测试里用真实语料做等长+逐词断言。
 *
 * 标点归属：跟在前一个词后面（`work,` → `work` + `,`）；句首的标点
 * （开引号、左括号）没有前一个词，挂在后一个词的左边。
 */
export function splitPracticeWords(sentence: string): PracticeWordToken[] {
  // 与 dictationTokens 第一步同源：先把弯引号折成 ASCII，标点字符集才对得上。
  const normalized = normalizeQuotes(sentence)
  // 局部创建正则：模块级带 `g` 的正则会共享 lastIndex，重入时会错位。
  // 标点集必须与 dictationTokens 那份**逐字一致**（含 en dash）。
  // 两份写歪过一次：dictationTokens 抹了 en dash，这里没抹，于是
  // `well–known` 在槽位里是一整个词、在判题时是两个词，测试「同源」当场失败。
  const runs = /([.,!?;:"()—–，。？！；：（）【】]+)|([^.,!?;:"()—–，。？！；：（）【】]+)/g
  const nonSpace = /\S+/g
  const out: PracticeWordToken[] = []
  /** 还没归属的句首标点。 */
  let lead = ""
  let lastWord = -1

  let run: RegExpExecArray | null
  while ((run = runs.exec(normalized)) !== null) {
    if (run[1] !== undefined) {
      /*
        标点段归属：默认贴到**前一个词**右侧（`work,` → `work` + `,`）。
        两个例外走「后一个词的左侧」：
          · 还没出现过词（句首引号/括号）；
          · 段的**首个字符**是开括号 —— `dollars (maybe)` 里的 `(` 视觉上属于
            `maybe`，贴到 `dollars` 后面会渲染成 `dollars(` 挨着左框。
        只看首个字符：`("` 整段当前缀、`")` 整段当后缀，各自都读得通。
      */
      const opening = run[1][0] === "(" || run[1][0] === "["
      if (lastWord >= 0 && !opening) out[lastWord].suffix += run[1]
      else lead += run[1]
      continue
    }
    const text = run[2] ?? ""
    let first = true
    nonSpace.lastIndex = 0
    let piece: RegExpExecArray | null
    while ((piece = nonSpace.exec(text)) !== null) {
      out.push({
        word: piece[0].toLowerCase(),
        surface: piece[0],
        prefix: first ? lead : "",
        suffix: "",
      })
      if (first) lead = ""
      first = false
      lastWord = out.length - 1
    }
  }
  return out
}

/** 词性是否「标出来了」（空串与两个哨兵都算标不出来）。 */
function isKnownPos(pos: string): boolean {
  return pos !== "" && pos !== WORD_SENTINEL && pos !== PUNCT_SENTINEL
}

/**
 * 从 `sentences.words` 收集人名 token 与词性。
 *
 * 一个 `words[].english` 里可能塞着多词（`Jeremy Short's`），逐部分登记；
 * 同一个词在不同句子/不同标签下出现时，**已知词性优先于哨兵值**
 * （`词` 只是「没标出来」，不该盖掉别处的真实标签）。
 */
function nameAndPosFromWords(words?: Word[] | null): {
  names: Set<string>
  posByWord: Map<string, string>
} {
  const names = new Set<string>()
  const posByWord = new Map<string, string>()
  if (!Array.isArray(words)) return { names, posByWord }

  for (const item of words) {
    const pos = (item?.pos ?? "").trim()
    const english = (item?.english ?? "").trim()
    if (!english) continue
    for (const part of english.split(/\s+/)) {
      const key = cleanWordForNameLookup(part)
      if (!key) continue
      const known = posByWord.get(key)
      if (known === undefined || (!isKnownPos(known) && isKnownPos(pos))) {
        posByWord.set(key, pos)
      }
      if ((PERSON_NAME_POS as readonly string[]).includes(pos)) names.add(key)
    }
  }
  return { names, posByWord }
}

/**
 * 没有词性数据时的兜底：句中**首字母大写**的词。
 *
 * 为什么需要：线上约 20% 的句子 `words` 为空/没标词性（教材同步新课居多），
 * 只认 `PERSON_NAME_POS` 的话这些句子里的 Tom/Kim 仍然要用户敲，用户会觉得
 * 「开关没生效」。兜底只在**该词词性未知**时启用，所以有标注的句子里
 * 不会因为大写而误判。
 *
 * 三条排除：句首词（大写是句首规定动作，不是人名）、`I`/`I'm`（人称代词，
 * 该练）、不含字母的词（数字已经由 `isAutoFilledToken` 处理）。
 */
/**
 * 常见「首字母大写但不是人名」的专有名词与称呼（国家/城市/大洲/语言/星期/月份/节日/标题）。
 * 用于无 `words` 标注句子的 `looksLikeMidSentenceName` 兜底排除，避免 `Merry Christmas!`、
 * `in China`、`on Monday`、`speak English` 等被误当人名预填。
 */
const NON_PERSON_PROPER_NOUNS = new Set<string>([
  // 国家/地区/大洲/常见城市
  "china", "chinese", "america", "american", "usa", "uk", "britain", "british", "england", "english",
  "france", "french", "germany", "german", "japan", "japanese", "korea", "korean", "russia", "russian",
  "canada", "canadian", "australia", "australian", "india", "indian", "italy", "italian", "spain", "spanish",
  "brazil", "mexico", "egypt", "africa", "african", "asia", "asian", "europe", "european",
  "beijing", "shanghai", "guangzhou", "shenzhen", "hangzhou", "suzhou", "nanjing", "chengdu", "wuhan", "xian", "hong", "kong", "taiwan", "tibet",
  "london", "paris", "tokyo", "seoul", "rome", "milan", "berlin", "moscow", "sydney", "toronto", "boston", "chicago", "seattle", "new", "york",
  // 星期与月份
  "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
  "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december",
  // 节日与季节/天文
  "christmas", "easter", "halloween", "thanksgiving", "valentine", "spring", "summer", "autumn", "winter",
  "earth", "mars", "moon", "sun", "god", "internet",
  // 称呼与常见通用大纲词
  "mr", "mrs", "ms", "miss", "dr", "prof", "sir", "madam", "mom", "mum", "dad", "mother", "father",
  "unit", "lesson", "part", "page", "section", "chapter", "grade", "class",
  "park", "school", "street", "road", "river", "lake", "mountain", "museum", "library", "hospital", "zoo", "hotel", "bank", "university", "college",
])

function looksLikeMidSentenceName(
  word: string,
  surface: string,
  index: number,
  prefix = "",
): boolean {
  if (index === 0) return false
  // 单字母：`U.S.` 会被切成 U / S，`J.K.` 切成 J / K —— 大写是缩写的规定动作
  if (word.length < 2) return false
  // 缩写：`It's` / `Let's` / `I'll`，大写来自句首或引号后，不是人名
  if (word.includes("'")) return false
  // 全大写：`HO HO HO`、刷库时重复的 `LOVE LOVE` —— 大写是修辞，不是人名
  if (/^[A-Z]{2,}$/.test(surface)) return false
  // 引号/冒号后面的词是「新的一句话」的开头：`… said: "It's good to share"`
  if (/["“”'‘’:]/.test(prefix)) return false
  if (!/[a-z]/.test(word)) return false
  if (NON_PERSON_PROPER_NOUNS.has(word)) return false
  return /^[A-Z]/.test(surface)
}

/**
 * 给「这一句要敲的词」逐位生成界面提示（标点 + 人名）。
 *
 * 返回值与 `dictationTokens(text)` 等长且同序 —— 调用方直接按下标取用。
 *
 * `words` 传 `sentence.words`（接口已用 `alignWordsWithEnglish` 对齐过原句）。
 * 拆句重组传的是片段文本，此时用**整句**的 words 求人名集仍然成立：
 * 名字本来就是整句词表里的那一个 token。
 *
 * 人名判定三条来源，任一成立即「直接填好、不要求用户敲」：
 *   1. 本句词性就写着 `人名` / `PROPN_PERSON`（最可靠）；
 *   2. **跨句人名表**（`person-names.ts`）里查得到 —— 补的就是「同一个名字
 *      这一句被标成 `PROPN`」的情况（Lily/Sam/Tom 之前都漏在这儿：
 *      `Is this your pencil, Lily?` 里 Lily 的 pos 是 `PROPN`，于是用户还得手打）；
 *   3. 没有词性数据时的兜底：句中首字母大写（见 `looksLikeMidSentenceName`）。
 *
 * 第 2 条**不挂词性条件**：那张表已经用「标注器自己的多数票」滤过普通词
 * （may/will/mark/day）与地名（beijing/china/english），再挂词性反而会
 * 把需要修的 PROPN 名字又挡回去。
 */
export function buildSlotHints(text: string, words?: Word[] | null): PracticeSlotHint[] {
  const tokens = splitPracticeWords(text)
  if (tokens.length === 0) return []
  const { names, posByWord } = nameAndPosFromWords(words)

  return tokens.map((token, index) => {
    const key = cleanWordForNameLookup(token.word)
    const pos = posByWord.get(key) ?? ""
    // 英文人名必以大写字母开头：拦截同句大写姓氏（如 Zheng He / Sun Wukong）污染小写普通词（he / sun）
    const isCapitalized = /^[A-Z]/.test(token.surface)
    const isName =
      isCapitalized &&
      (names.has(key) ||
        // 词性明确是普通词（形容词/动词/副词…）时，人名表一票否决 —— 见 NON_NAME_POS
        (!NON_NAME_POS.has(pos) && isKnownPersonName(key)) ||
        (!isKnownPos(pos) && looksLikeMidSentenceName(token.word, token.surface, index, token.prefix)))
    return { prefix: token.prefix, suffix: token.suffix, isName }
  })
}
