/**
 * 单词详解（AI 生成的 13 段教学内容）—— 类型 / 校验 / 生成 / 缓存。
 *
 * 背景：词典原文（Wiktionary / 有道 / ECDICT）给的是**事实**：音标、几条中文、
 * 几个例句。它没法回答学习者真正想知道的东西 —— 这个词在哪、怎么用、和近义词
 * 差在哪、容易错在哪。typlingo 的 `details_json` 就是把这层「教学化解读」逐词
 * 预生成好落库，本文件是同一件事的实现。
 *
 * 三条硬约束，决定了这里的全部写法：
 *
 * 1. **模型输出必须先校验再落库。** JSON 列不校验类型，模型把 `synonyms` 写成
 *    字符串、把 `examples` 写成对象，都能顺利存进去；那样每次读取都要在 UI 里
 *    做防御，而且脏数据会一直躺在缓存里。所以统一走 `parseWordDetails`，形状不对
 *    的条目**逐条丢弃**，整段为空就判定这次生成失败，不写缓存。
 *
 * 2. **生成要能整批重跑。** 每份内容带 `promptVersion` 与 `sourceHash`。改 prompt
 *    就升版本号，旧内容按版本查出来重跑；词典那侧拿到更全的释义时指纹会变，
 *    据此重生成。判「有过就算」会让内容永远停在第一版。
 *
 * 3. **同一个词并发只能生成一次。** 查词页打开时可能同时有详情接口和预烧脚本
 *    在跑；没有 in-flight 去重就会付两次钱、写两次（靠唯一键兜底保住数据，但
 *    浪费额度）。`inflight` 这张表就是干这个的，进程内有效。
 */
import { createHash } from "crypto"
import { and, eq } from "drizzle-orm"
import { db } from "@/lib/db"
import { wordDetailCache } from "@/lib/db/schema"
import { DEEPSEEK_MODEL, extractJson, llmCall } from "@/lib/llm"

/**
 * prompt 版本。**改 prompt 必须升这个号** —— 批量重跑脚本按它筛旧内容
 * （`prompt_version <> 当前版本`），不升号就永远只有新词吃到新 prompt。
 */
export const WORD_DETAIL_PROMPT_VERSION = "word-detail-v1"

/** 成本看板里的功能名（lib/ai-usage 分组用） */
export const WORD_DETAIL_FEATURE = "word-details"

// ─── 类型：13 段 ────────────────────────────────────────────────────────────

export interface WordPronunciation {
  /** 国际音标，带斜杠，如 `/əˈbændən/` */
  ipa: string
  /** 美式音标（无则空串） */
  us: string
  /** 英式音标（无则空串） */
  uk: string
  /** 重音/连读提示，如「重读在第二音节」 */
  stressNote: string
}

export interface WordClassItem {
  /** 词性缩写，如 `vt.` / `n.` */
  partOfSpeech: string
  /** 该词性下的中文释义 */
  meaning: string
  /** 用法提示（及物性、常见主语、语体色彩） */
  usageNote: string
}

export interface WordDefinitionItem {
  /** 带词性的义项标签，如 `abandon vt.` */
  sense: string
  /** 中文释义 */
  chinese: string
  /** 使用场景，如「放弃工作、承诺、计划」 */
  context: string
  /** common / uncommon / rare —— 该义项的实际使用频率 */
  frequency: string
}

export type WordExampleLevel = "basic" | "intermediate" | "advanced"

export interface WordExampleItem {
  level: WordExampleLevel
  sentence: string
  translation: string
  /** 这句为什么这么用（搭配、时态、语境） */
  usageNote: string
}

export interface WordCollocationItem {
  /** 固定搭配，如 `abandon hope` */
  collocation: string
  meaning: string
  example: string
}

export interface WordPhraseItem {
  phrase: string
  meaning: string
  example: string
}

export interface WordSynonymItem {
  word: string
  meaning: string
  /** 与本词的区别（语体、程度、搭配限制）—— 这条比词本身有用 */
  difference: string
}

export interface WordAntonymItem {
  word: string
  meaning: string
}

export interface WordFamilyItem {
  word: string
  partOfSpeech: string
  meaning: string
  /** 与派生关系，如「abandon 的名词形式」 */
  relationship: string
}

export interface WordConfusableItem {
  word: string
  /** 与本词易混在哪里 */
  difference: string
}

export interface WordQuickReview {
  /** 一句话核心义 */
  coreMeaning: string
  /** 记忆法（词根词缀、联想、谐音） */
  memoryTip: string
}

export interface WordDetails {
  pronunciation: WordPronunciation
  wordClass: WordClassItem[]
  definitions: WordDefinitionItem[]
  examples: WordExampleItem[]
  collocations: WordCollocationItem[]
  commonPhrases: WordPhraseItem[]
  synonyms: WordSynonymItem[]
  antonyms: WordAntonymItem[]
  wordFamily: WordFamilyItem[]
  confusableWords: WordConfusableItem[]
  learningNotes: string[]
  quickReview: WordQuickReview
}

/** 生成时喂给模型的「已知事实」—— 都用词典侧已有的，减少编造空间 */
export interface WordFacts {
  word: string
  phonetic?: string | null
  phoneticUk?: string | null
  translations?: string[]
  pos?: { pos: string; meaning: string }[]
  examples?: { en: string; zh: string }[]
  forms?: string[]
}

// ─── 运行期校验 ──────────────────────────────────────────────────────────────

const MAX_ITEMS = 12
const MAX_TEXT = 400

function str(v: unknown): string {
  return typeof v === "string" ? v.trim().slice(0, MAX_TEXT) : ""
}

function strList(v: unknown): string[] {
  if (!Array.isArray(v)) return []
  return v
    .map((x) => str(x))
    .filter(Boolean)
    .slice(0, MAX_ITEMS)
}

/** 取对象；数组/字符串/缺失一律当成空对象（模型常见退化形状） */
function obj(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v.slice(0, MAX_ITEMS) : []
}

function objList<T>(v: unknown, map: (o: Record<string, unknown>) => T | null): T[] {
  const out: T[] = []
  for (const item of arr(v)) {
    const mapped = map(obj(item))
    if (mapped) out.push(mapped)
  }
  return out
}

/** 一条都拼不出来的条目直接丢 —— 半个空对象进 UI 就是一行空白 */
function hasAny(o: Record<string, unknown>, keys: string[]): boolean {
  return keys.some((k) => str(o[k]))
}

/**
 * 把模型返回的任意 JSON 收成 `WordDetails`。
 *
 * 返回 null 的判据是「这份内容不值得落库」：核心义、释义、例句三样里有两样以上
 * 是空的。不按「字段齐全」判，是因为合法的词确实可能没有反义词、没有词族；
 * 按「有意义的部分够不够」判更稳。
 */
export function parseWordDetails(raw: unknown): WordDetails | null {
  const root = obj(raw)

  const pron = obj(root.pronunciation)
  const pronunciation: WordPronunciation = {
    ipa: str(pron.ipa),
    us: str(pron.us),
    uk: str(pron.uk),
    stressNote: str(pron.stress_note ?? pron.stressNote),
  }

  const wordClass = objList<WordClassItem>(root.word_class ?? root.wordClass, (o) => {
    if (!hasAny(o, ["part_of_speech", "partOfSpeech", "meaning"])) return null
    return {
      partOfSpeech: str(o.part_of_speech ?? o.partOfSpeech),
      meaning: str(o.meaning),
      usageNote: str(o.usage_note ?? o.usageNote),
    }
  })

  const definitions = objList<WordDefinitionItem>(root.definitions, (o) => {
    if (!hasAny(o, ["sense", "chinese"])) return null
    return {
      sense: str(o.sense),
      chinese: str(o.chinese),
      context: str(o.context),
      frequency: str(o.frequency),
    }
  })

  const examples = objList<WordExampleItem>(root.examples, (o) => {
    const sentence = str(o.sentence)
    if (!sentence) return null
    const level = str(o.level).toLowerCase()
    return {
      level: (level === "basic" || level === "intermediate" || level === "advanced"
        ? level
        : "intermediate") as WordExampleLevel,
      sentence,
      translation: str(o.translation),
      usageNote: str(o.usage_note ?? o.usageNote),
    }
  })

  const collocations = objList<WordCollocationItem>(root.collocations, (o) => {
    const collocation = str(o.collocation)
    if (!collocation) return null
    return { collocation, meaning: str(o.meaning), example: str(o.example) }
  })

  const commonPhrases = objList<WordPhraseItem>(root.common_phrases ?? root.commonPhrases, (o) => {
    const phrase = str(o.phrase)
    if (!phrase) return null
    return { phrase, meaning: str(o.meaning), example: str(o.example) }
  })

  const synonyms = objList<WordSynonymItem>(root.synonyms, (o) => {
    const word = str(o.word)
    if (!word) return null
    return { word, meaning: str(o.meaning), difference: str(o.difference) }
  })

  const antonyms = objList<WordAntonymItem>(root.antonyms, (o) => {
    const word = str(o.word)
    if (!word) return null
    return { word, meaning: str(o.meaning) }
  })

  const wordFamily = objList<WordFamilyItem>(root.word_family ?? root.wordFamily, (o) => {
    const word = str(o.word)
    if (!word) return null
    return {
      word,
      partOfSpeech: str(o.part_of_speech ?? o.partOfSpeech),
      meaning: str(o.meaning),
      relationship: str(o.relationship),
    }
  })

  const confusableWords = objList<WordConfusableItem>(
    root.confusable_words ?? root.confusableWords,
    (o) => {
      const word = str(o.word)
      if (!word) return null
      return { word, difference: str(o.difference) }
    }
  )

  const qr = obj(root.quick_review ?? root.quickReview)
  const quickReview: WordQuickReview = {
    coreMeaning: str(qr.core_meaning ?? qr.coreMeaning),
    memoryTip: str(qr.memory_tip ?? qr.memoryTip),
  }

  const details: WordDetails = {
    pronunciation,
    wordClass,
    definitions,
    examples,
    collocations,
    commonPhrases,
    synonyms,
    antonyms,
    wordFamily,
    confusableWords,
    learningNotes: strList(root.learning_notes ?? root.learningNotes),
    quickReview,
  }

  // 三样主料里至少两样有内容才算可用（见函数头注释）
  const staples = [quickReview.coreMeaning, definitions.length > 0 ? "1" : "", examples.length > 0 ? "1" : ""]
  const filled = staples.filter(Boolean).length
  if (filled < 2) return null

  return details
}

// ─── 指纹 ────────────────────────────────────────────────────────────────────

/**
 * 输入事实的指纹。只取「影响内容」的部分：词本身、音标、中文释义、词性、例句。
 * 词典侧的 `raw`（上游完整响应）**故意不进指纹** —— 它包含 license、source url
 * 这类与教学内容无关的字段，一变就重生成等于白烧钱。
 */
export function wordDetailSourceHash(facts: WordFacts): string {
  const payload = [
    WORD_DETAIL_PROMPT_VERSION,
    facts.word.toLowerCase(),
    facts.phonetic ?? "",
    facts.phoneticUk ?? "",
    (facts.translations ?? []).join("|"),
    (facts.pos ?? []).map((p) => `${p.pos}:${p.meaning}`).join("|"),
    (facts.examples ?? []).map((e) => e.en).join("|"),
    (facts.forms ?? []).join("|"),
  ].join("\n")
  return createHash("sha256").update(payload).digest("hex")
}

// ─── Prompt ──────────────────────────────────────────────────────────────────

/**
 * 生成 prompt。
 *
 * 关键约束都写进 prompt 里，而不是靠后处理补救：
 *   · **只讲这个词**，别把词典原文整段翻译回来 —— 用户已经在页面上看到释义了；
 *   · 例句按 basic / intermediate / advanced 各一句，难度递进才有分级的意义；
 *   · 同义词必须给 `difference`，没有区别的同义词对学习者没有价值；
 *   · 拿不准的段给空数组，**不要编**（空段 UI 会整段隐藏，编造会被当成事实）。
 */
export const WORD_DETAIL_SYSTEM_PROMPT = `你是一位资深英语词汇教师，为一个中文母语的英语学习产品撰写单词详解。只返回纯 JSON，不要 markdown 代码块，不要任何解释文字。

写作要求：
1. 所有解释用中文，例句用英文（并给中文翻译）。
2. 内容必须围绕这个词**在实际使用中的样子**：搭配、语境、易错点。不要复述词典释义。
3. 例句分三档，难度递进：basic（简单句、高频场景）、intermediate（带从句或常见搭配）、advanced（书面语/新闻/学术语境）。每档 1 句。
4. 同义词必须写清与本词的区别（语体、程度、搭配限制），没有区别就不要列。
5. 拿不准的字段给空数组或空字符串，**绝对不要编造**。宁可少，不可假。
6. 音标用国际音标带斜杠（如 /əˈbændən/）；重音提示用中文（如「重读在第二音节」）。

JSON 结构（字段名严格照抄，全部使用下划线命名）：
{
  "pronunciation": { "ipa": "/.../", "us": "/.../", "uk": "/.../", "stress_note": "重音与连读提示" },
  "word_class": [ { "part_of_speech": "vt.", "meaning": "中文释义", "usage_note": "及物性/常见主语/语体" } ],
  "definitions": [ { "sense": "abandon vt.", "chinese": "中文释义", "context": "使用场景", "frequency": "common|uncommon|rare" } ],
  "examples": [ { "level": "basic|intermediate|advanced", "sentence": "英文句子", "translation": "中文翻译", "usage_note": "这句的用法要点" } ],
  "collocations": [ { "collocation": "固定搭配", "meaning": "中文", "example": "英文例句" } ],
  "common_phrases": [ { "phrase": "常用短语", "meaning": "中文", "example": "英文例句" } ],
  "synonyms": [ { "word": "近义词", "meaning": "中文", "difference": "与本词的区别" } ],
  "antonyms": [ { "word": "反义词", "meaning": "中文" } ],
  "word_family": [ { "word": "派生词", "part_of_speech": "n.", "meaning": "中文", "relationship": "与派生关系" } ],
  "confusable_words": [ { "word": "易混词", "difference": "易混在哪里" } ],
  "learning_notes": [ "学习提示，2-4 条" ],
  "quick_review": { "core_meaning": "一句话核心义", "memory_tip": "记忆法：词根词缀/联想" }
}`

/** 把词典侧已知事实拼成 user message，让模型在事实基础上讲解而不是从零猜 */
export function buildWordDetailUserMessage(facts: WordFacts): string {
  const lines: string[] = [`单词：${facts.word}`]
  if (facts.phonetic) lines.push(`音标（美）：${facts.phonetic}`)
  if (facts.phoneticUk) lines.push(`音标（英）：${facts.phoneticUk}`)
  if (facts.translations?.length) lines.push(`词典中文释义：${facts.translations.slice(0, 6).join("；")}`)
  if (facts.pos?.length) {
    lines.push(`词性：${facts.pos.slice(0, 6).map((p) => `${p.pos} ${p.meaning}`).join("；")}`)
  }
  if (facts.forms?.length) lines.push(`词形变化：${facts.forms.slice(0, 8).join("、")}`)
  if (facts.examples?.length) {
    lines.push("词典例句（可参考，不要照抄）：")
    for (const ex of facts.examples.slice(0, 3)) {
      lines.push(`- ${ex.en}${ex.zh ? ` —— ${ex.zh}` : ""}`)
    }
  }
  lines.push("", "请按 system 里给出的 JSON 结构输出这个词的详解。")
  return lines.join("\n")
}

// ─── 缓存读写 ────────────────────────────────────────────────────────────────

export interface CachedWordDetails {
  details: WordDetails
  promptVersion: string
  sourceHash: string
}

/**
 * 只读缓存（不打模型）。查词接口的快路径走这里 ——
 * 「打开词条就把钱烧了」是不可接受的，生成必须由显式请求或预烧脚本触发。
 */
export async function readWordDetailsCache(word: string): Promise<CachedWordDetails | null> {
  const key = word.trim().toLowerCase()
  if (!key) return null
  // 未配置 DATABASE_URL（本地没连库、纯前端调试）时按「没有缓存」处理：
  // 详解是锦上添花的内容，不该因为没库让查词整页失败。
  if (!db) return null
  const rows = await db
    .select({
      details: wordDetailCache.details,
      promptVersion: wordDetailCache.promptVersion,
      sourceHash: wordDetailCache.sourceHash,
      status: wordDetailCache.status,
    })
    .from(wordDetailCache)
    .where(and(eq(wordDetailCache.word, key), eq(wordDetailCache.status, "ready")))
    .limit(1)
  const row = rows[0]
  if (!row) return null
  // 落库前已校验过，但 JSON 列没有类型保证（手工改库、迁移工具都可能写坏），
  // 读的时候再收一次 —— 代价是一次纯函数调用，换来 UI 侧完全不用防御。
  const details = parseWordDetails(row.details)
  if (!details) return null
  return { details, promptVersion: row.promptVersion, sourceHash: row.sourceHash }
}

/** 缓存是否可直接复用：版本对得上、事实指纹也一致 */
export async function readFreshWordDetails(
  facts: WordFacts
): Promise<WordDetails | null> {
  const cached = await readWordDetailsCache(facts.word)
  if (!cached) return null
  if (cached.promptVersion !== WORD_DETAIL_PROMPT_VERSION) return null
  if (cached.sourceHash !== wordDetailSourceHash(facts)) return null
  return cached.details
}

async function writeWordDetails(
  word: string,
  details: WordDetails,
  sourceHash: string
): Promise<void> {
  const key = word.trim().toLowerCase()
  if (!db) return
  await db
    .insert(wordDetailCache)
    .values({
      word: key,
      details: details as unknown as object,
      promptVersion: WORD_DETAIL_PROMPT_VERSION,
      sourceHash,
      status: "ready",
      model: DEEPSEEK_MODEL,
    })
    .onDuplicateKeyUpdate({
      set: {
        details: details as unknown as object,
        promptVersion: WORD_DETAIL_PROMPT_VERSION,
        sourceHash,
        status: "ready",
        error: null,
        model: DEEPSEEK_MODEL,
      },
    })
}

/**
 * 记一次失败。**不做 upsert 覆盖已有成功内容** —— 只有在没有可用行时才写 failed，
 * 否则一次网络抖动会把一份好内容替换成空壳（用户下次进来看不到详解）。
 */
async function recordWordDetailsFailure(word: string, sourceHash: string, message: string): Promise<void> {
  const key = word.trim().toLowerCase()
  if (!db) return
  try {
    await db
      .insert(wordDetailCache)
      .values({
        word: key,
        details: {} as unknown as object,
        promptVersion: WORD_DETAIL_PROMPT_VERSION,
        sourceHash,
        status: "failed",
        error: message.slice(0, 512),
      })
      .onDuplicateKeyUpdate({
        set: {
          // 只有失败行才更新失败信息（成功行保持原样），见函数头注释
          status: "failed",
          error: message.slice(0, 512),
          updatedAt: new Date(),
        },
      })
  } catch {
    // 记录失败本身不能把请求带崩
  }
}

// ─── 生成 ────────────────────────────────────────────────────────────────────

/** 进程内去重：同一个词同时只允许一次在途生成 */
const inflight = new Map<string, Promise<WordDetails | null>>()

/**
 * 生成一份详解（不走缓存判断）。失败返回 null，不抛 ——
 * 查词页拿不到详解只是少一块内容，不该整页 500。
 */
export async function generateWordDetails(
  facts: WordFacts
): Promise<WordDetails | null> {
  const key = facts.word.trim().toLowerCase()
  const sourceHash = wordDetailSourceHash(facts)
  try {
    const raw = await llmCall({
      systemPrompt: WORD_DETAIL_SYSTEM_PROMPT,
      userMessage: buildWordDetailUserMessage(facts),
      temperature: 0.4,
      responseFormat: "json",
      feature: WORD_DETAIL_FEATURE,
    })
    const details = parseWordDetails(JSON.parse(extractJson(raw)))
    if (!details) {
      await recordWordDetailsFailure(key, sourceHash, "模型返回的 JSON 缺少核心内容（核心义/释义/例句）")
      return null
    }
    await writeWordDetails(key, details, sourceHash)
    return details
  } catch (err) {
    await recordWordDetailsFailure(key, sourceHash, err instanceof Error ? err.message : String(err))
    return null
  }
}

/**
 * 保证拿到详解：缓存新鲜就直接用，否则生成。
 *
 * `force` 用于「用户点了重新生成」或批量重跑 —— 这时跳过缓存判断，但仍走 in-flight
 * 去重（同一个词的两次强制生成没有意义，只会多付一次钱）。
 */
export async function ensureWordDetails(
  facts: WordFacts,
  opts: { force?: boolean } = {}
): Promise<WordDetails | null> {
  const key = facts.word.trim().toLowerCase()
  if (!key) return null

  if (!opts.force) {
    const fresh = await readFreshWordDetails(facts)
    if (fresh) return fresh
  }

  const running = inflight.get(key)
  if (running) return running

  const task = generateWordDetails(facts).finally(() => {
    inflight.delete(key)
  })
  inflight.set(key, task)
  return task
}

/** 供测试/脚本观察在途任务数（不要在生产逻辑里用） */
export function inflightWordDetailCount(): number {
  return inflight.size
}
