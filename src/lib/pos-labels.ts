/**
 * 词性（POS）标签的中文映射。
 *
 * 词性来自句子的 words[].pos，取值是 **Universal Dependencies 的英文标签**
 * （NOUN / VERB / PRON …）。生产库 3 万行样本的实际分布：
 *   NOUN 31636、VERB 22733、PRON 18880、DET 13747、ADP 13094、ADJ 10661、
 *   AUX 8832、ADV 7482、PART 3790、CCONJ 3588、PROPN_PERSON 2762、SCONJ 1710、
 *   NUM 1381、INTJ 1260、PROPN 921、SYM 65、X 43、CONJ 4
 *
 * 界面上直接显示这些英文对中文使用者没有意义（"VerB" 既不是英语单词该有的样子，
 * 也不是谁都认识的语法术语），所以统一在这里翻成中文。
 *
 * 刻意**不在**这里做数据清洗：库里存的是 UD 标准标签，标准标签有其价值
 * （将来接语法分析、做错题归类都靠它）。翻译只发生在展示层。
 */
import { WORD_SENTINEL } from "@/lib/word-align"

/**
 * UD 标签 → 中文。键统一大写，查表前把输入大写化 ——
 * 库里存的是标准大写形式，但历史/导入数据里出现过大小写混写。
 */
const POS_LABELS: Record<string, string> = {
  NOUN: "名词",
  VERB: "动词",
  ADJ: "形容词",
  ADV: "副词",
  PRON: "代词",
  DET: "限定词",
  ADP: "介词",
  // `PREP` 不是 UD 标准（标准只有 ADP），但生产库里真实存在 1 条导入数据用了它。
  // 只给缩写不给中文会让 `posText("PREP")` 拼出 `prep. PREP` 这种半截英文，
  // 正好是 POS_ABBR 注释里说要避免的情况。
  PREP: "介词",
  AUX: "助动词",
  PART: "小品词",
  CCONJ: "并列连词",
  SCONJ: "从属连词",
  CONJ: "连词",
  NUM: "数词",
  INTJ: "感叹词",
  PROPN: "专有名词",
  // 人名是 PROPN 的细分标签，单独给一个更贴切的说法
  PROPN_PERSON: "人名",
  PROPN_LOC: "地名",
  PROPN_ORG: "机构名",
  SYM: "符号",
  PUNCT: "标点",
  X: "其他",
  // 库里用中文"标点"标记不可输入的符号位（见 getInputWords），保持一致
  标点: "标点",

  // ── 词典接口（freedictionaryapi）用的**全称**形式 ──
  //
  // 注意这套取值与上面的 UD 缩写是**两套词汇**：
  //   UD 给的是 NOUN / VERB / PRON（缩写、全大写）
  //   词典给的是 noun / adverb / pronoun（全称、小写）
  // 悬浮单词卡里显示的 "pronoun" 就来自后者 —— 它确实是词性，
  // 只是因为没登记中文而原样露出了英文。
  PRONOUN: "代词",
  ADJECTIVE: "形容词",
  ADVERB: "副词",
  PREPOSITION: "介词",
  CONJUNCTION: "连词",
  INTERJECTION: "感叹词",
  DETERMINER: "限定词",
  NUMERAL: "数词",
  ARTICLE: "冠词",
  PARTICLE: "小品词",
  PHRASE: "短语",
  "PROPER NOUN": "专有名词",
  "AUXILIARY VERB": "助动词",
  "MODAL VERB": "情态动词",
  "PHRASAL VERB": "动词短语",
  "NOUN PHRASE": "名词短语",
  "VERB PHRASE": "动词短语",
  CONTRACTION: "缩略形式",
  ABBREVIATION: "缩写",
  EXCLAMATION: "感叹词",
  PREFIX: "前缀",
  SUFFIX: "后缀",
  AFFIX: "词缀",
  SYMBOL: "符号",
  WORD: "单词",
  LETTER: "字母",
  PUNCTUATION: "标点",
  ORDINAL: "序数词",
  CARDINAL: "基数词",
}

/**
 * 取词性的中文名。
 *
 * 未知标签**原样返回**而不是显示"未知"：UD 标签本身是标准化的、有信息量的，
 * 遇到没登记的新标签时露出原文比一律糊成"未知"更有助于发现问题。
 * 空值返回空串（调用方据此决定要不要渲染这块）。
 *
 * 例外是 `词`：它是 `word-align.ts` 给「是词但词性未知」打的**内部哨兵**，
 * 不是词性。`alignWordsWithEnglish` 用它把 token 分成「可输入的词」和
 * 「不可输入的标点」，而这份 words 会被原样交给 `CompletedSentence`
 * （`src/components/home/ReviewClient.tsx:413`），于是哨兵会渲染成一个
 * 孤零零的「词」字。生产库里只存过 `标点`（41,278 行），`词` 纯属我们的
 * 内部约定，必须消化掉。
 */
export function posLabel(pos: string | null | undefined): string {
  if (!pos) return ""
  const raw = String(pos).trim()
  if (!raw) return ""
  if (raw === WORD_SENTINEL) return ""
  return POS_LABELS[raw.toUpperCase()] ?? POS_LABELS[raw] ?? raw
}

/**
 * 词性的**词典体缩写**（`n.` / `adj.` / `adv.`）。
 *
 * 为什么要在中文前面再加一个缩写：释义列表里连续读下来，"形容词 形容词 副词"
 * 和词典里 `adj.` 的观感差别很大 —— 中文词性占的视觉宽度太长，把释义挤到
 * 第二眼才看见；而 `adj.` 是查词典的人最熟悉的记号，一眼就能扫过去。
 *
 * 和 `POS_LABELS` 一样收**三套**词汇（UD 缩写 / 中文 / 词典全称），因为
 * `sentences.words[].pos` 这三套都真实存在（见文件头注释）。
 *
 * 两个刻意的设计：
 *
 *   1. **未知标签返回空串**，与 `posLabel()` 的"原样返回"不同。缩写位只有
 *      `adj.` 这么宽，露出 `clitic 形容词` 这种半截英文比只写中文更糟。
 *   2. `词` 哨兵和标点都返回空串 —— 它们不是词性，不该出现在缩写位。
 */
const POS_ABBR: Record<string, string> = {
  // ── UD 缩写 ──
  NOUN: "n.",
  VERB: "v.",
  ADJ: "adj.",
  ADV: "adv.",
  PRON: "pron.",
  DET: "det.",
  ADP: "prep.",
  // `PREP` 不是 UD 标准（标准只有 ADP），但生产库里有 1 条导入数据用了它。
  // 只给缩写不给中文会让 `posText("PREP")` 拼出 `prep. PREP` 这种半截英文，
  // 所以下面 POS_LABELS 里也补了 `PREP: "介词"`。
  PREP: "prep.",
  AUX: "aux.",
  PART: "part.",
  CCONJ: "conj.",
  SCONJ: "conj.",
  CONJ: "conj.",
  NUM: "num.",
  INTJ: "int.",
  PROPN: "n.",
  PROPN_PERSON: "n.",
  PROPN_LOC: "n.",
  PROPN_ORG: "n.",
  SYM: "sym.",
  PUNCT: "punct.",
  X: "",
  // ── 中文（库里真实存在的中文词性）──
  名词: "n.",
  动词: "v.",
  形容词: "adj.",
  副词: "adv.",
  代词: "pron.",
  限定词: "det.",
  介词: "prep.",
  助动词: "aux.",
  小品词: "part.",
  并列连词: "conj.",
  从属连词: "conj.",
  连词: "conj.",
  数词: "num.",
  感叹词: "int.",
  专有名词: "n.",
  人名: "n.",
  地名: "n.",
  机构名: "n.",
  符号: "sym.",
  标点: "punct.",
  冠词: "art.",
  情态动词: "modal v.",
  不定式: "inf.",
  助词: "part.",
  其他: "",
  // ── 词典接口的全称形式 ──
  PRONOUN: "pron.",
  ADJECTIVE: "adj.",
  ADVERB: "adv.",
  PREPOSITION: "prep.",
  CONJUNCTION: "conj.",
  INTERJECTION: "int.",
  DETERMINER: "det.",
  NUMERAL: "num.",
  ARTICLE: "art.",
  PARTICLE: "part.",
  PHRASE: "phr.",
  "PROPER NOUN": "n.",
  "AUXILIARY VERB": "aux.",
  "MODAL VERB": "modal v.",
  "PHRASAL VERB": "phr. v.",
  "NOUN PHRASE": "n. phr.",
  "VERB PHRASE": "v. phr.",
  CONTRACTION: "contr.",
  ABBREVIATION: "abbr.",
  EXCLAMATION: "int.",
  PREFIX: "prefix",
  SUFFIX: "suffix",
  AFFIX: "affix",
  SYMBOL: "sym.",
  WORD: "word",
  LETTER: "letter",
  PUNCTUATION: "punct.",
  ORDINAL: "ord.",
  CARDINAL: "card.",
}

/**
 * 取词性的缩写（`n.` / `adj.`）。
 *
 * 未知标签返回**空串**（理由见 `POS_ABBR` 注释），调用方据此退回纯中文。
 */
export function posAbbr(pos: string | null | undefined): string {
  if (!pos) return ""
  const raw = String(pos).trim()
  if (!raw) return ""
  if (raw === WORD_SENTINEL) return ""
  return POS_ABBR[raw.toUpperCase()] ?? POS_ABBR[raw] ?? ""
}

/**
 * 缩写 + 中文的一体展示：`adj. 形容词`。
 *
 * 缩写和中文缺任意一边就只显示另一边（`X` 只有中文、未知标签只有原文），
 * 两边都没有则返回空串。
 */
export function posText(pos: string | null | undefined): string {
  const abbr = posAbbr(pos)
  const label = posLabel(pos)
  if (abbr && label && abbr !== label) return `${abbr} ${label}`
  return abbr || label
}
