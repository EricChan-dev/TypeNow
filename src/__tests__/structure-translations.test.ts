import { describe, expect, it } from "vitest"

import {
  buildStructuredAnswer,
  buildTranslationResolver,
  cleanGloss,
  GLOSS_MAX_WORDS,
  normalizeComponentKey,
} from "@/lib/structured-answer"
import type { Chunk, Sentence, SentenceComponent, Word } from "@/types"

/**
 * 语法结构视图（2026-11）：成分默认显示**中文翻译**，语法说明改到点/悬浮才看。
 *
 * 这里锁的是「成分中文从哪来」的优先级与兜底口径：
 *   LLM（`translation`）> chunks 短语 > 单词 words > 逐词拼装 > 空
 *
 * 三条必须有测试兜住的边界：
 *   · chunks 与成分常差一个结尾标点，匹配必须归一化；
 *   · 逐词拼装**限长**，否则会出现「去·采取·快速的·行动·反对·这个·寒冷」；
 *   · 区间内只要有一个词没中文就整体不给 —— 半句中文比空着更误导。
 */

const comp = (
  start: number,
  end: number,
  text: string,
  extra: Partial<SentenceComponent> = {},
): SentenceComponent => ({
  start,
  end,
  role: "主语",
  type: "subject",
  text,
  explanation: "语法说明",
  ...extra,
})

const word = (english: string, chinese: string): Word => ({
  english,
  chinese,
  phonetic: null,
  pos: "NOUN",
})

const chunk = (text: string, chinese: string): Chunk => ({ order: 0, text, chinese })

function sentence(parts: {
  english: string
  structure?: SentenceComponent[] | null
  chunks?: Chunk[] | null
  words?: Word[] | null
}): Sentence {
  return {
    id: "s1",
    chinese: "译文",
    english: parts.english,
    words_count: 0,
    category: "c",
    difficulty: 1,
    tags: [],
    sentenceStructure: parts.structure ?? null,
    chunks: parts.chunks ?? null,
    words: parts.words ?? null,
  } as unknown as Sentence
}

describe("normalizeComponentKey", () => {
  it("抹平大小写、标点与多余空白", () => {
    expect(normalizeComponentKey("Or that white one?")).toBe("or that white one")
    expect(normalizeComponentKey("  this   yellow dress. ")).toBe("this yellow dress")
    expect(normalizeComponentKey(null)).toBe("")
  })

  it("保留撇号（don't 不能和 dont 混为一谈）", () => {
    expect(normalizeComponentKey("Don't")).toBe("don't")
  })
})

describe("cleanGloss：清洗词典式短释义", () => {
  it("取冒号后的正文（词表里带英文注释的那种）", () => {
    expect(cleanGloss("pick up（短语动词）: 捡起")).toBe("捡起")
    expect(cleanGloss("apple（名词）：苹果")).toBe("苹果")
  })

  it("去掉括注", () => {
    expect(cleanGloss("迹象（复数）")).toBe("迹象")
    expect(cleanGloss("a kind of (informal)")).toBe("a kind of")
  })

  it("空值安全", () => {
    expect(cleanGloss(null)).toBe("")
    expect(cleanGloss("   ")).toBe("")
  })
})

describe("buildTranslationResolver：优先级与兜底", () => {
  const base = sentence({
    english: "Do you want this yellow dress or that white one?",
    chunks: [
      chunk("Do you want", "你想要"),
      chunk("this yellow dress", "这条黄色的连衣裙"),
      chunk("or that white one?", "还是那条白色的？"),
    ],
    words: [
      word("Do", "做"),
      word("you", "你"),
      word("want", "想要"),
      word("this", "这个"),
      word("yellow", "黄色的"),
      word("dress", "连衣裙"),
      word("or", "还是"),
      word("that", "那个"),
      word("white", "白色的"),
      word("one", "一个"),
    ],
  })

  it("库里的 translation（LLM 写回）优先级最高", () => {
    const resolve = buildTranslationResolver(base)
    const r = resolve(comp(3, 5, "this yellow dress", { translation: "这条黄裙子" }))
    expect(r).toEqual({ translation: "这条黄裙子", source: "ai" })
  })

  it("刚落库前的 LLM 结果走第二个参数（键归一化后匹配）", () => {
    const resolve = buildTranslationResolver(base, { "This Yellow Dress.": "这条黄裙子" })
    expect(resolve(comp(3, 5, "this yellow dress"))).toEqual({
      translation: "这条黄裙子",
      source: "ai",
    })
  })

  it("命中 chunks 短语：结尾标点不影响匹配", () => {
    const resolve = buildTranslationResolver(base)
    expect(resolve(comp(6, 9, "or that white one"))).toEqual({
      translation: "还是那条白色的？",
      source: "chunk",
    })
    expect(resolve(comp(0, 2, "Do you want"))).toEqual({
      translation: "你想要",
      source: "chunk",
    })
  })

  it("接口下发的 words 含标点条目时，下标仍按「真词」对齐（不串词）", () => {
    // 接口用 alignWordsWithEnglish 以 tokenizeEnglish 为骨架重建 words，
    // 标点**单独占一条**（pos=标点），而成分的 start/end 是 dictationTokens
    // 口径（标点不占位）。不过滤就会把 "we will" 取成 ", will"。
    const punct = (english: string): Word => ({
      english,
      chinese: null,
      phonetic: null,
      pos: "标点",
    })
    const s = sentence({
      english: "Yes , we will",
      chunks: null,
      words: [word("Yes", "是的"), punct(","), word("we", "我们"), word("will", "将会")],
    })
    const resolve = buildTranslationResolver(s)
    expect(resolve(comp(1, 2, "we will"))).toEqual({
      translation: "我们·将会",
      source: "gloss",
    })
    expect(resolve(comp(1, 1, "we"))).toEqual({ translation: "我们", source: "word" })
  })

  it("单词成分取 words[start]（同形词不会串到别的下标）", () => {
    const s = sentence({
      english: "This dress is this",
      chunks: null,
      words: [word("This", "这个"), word("dress", "连衣裙"), word("is", "是"), word("this", "这")],
    })
    const resolve = buildTranslationResolver(s)
    expect(resolve(comp(3, 3, "this"))).toEqual({ translation: "这", source: "word" })
  })

  it("多词成分逐词拼装，用 · 分隔并标记来源", () => {
    const s = sentence({
      english: "a famous actress",
      chunks: null,
      words: [word("a", "一个"), word("famous", "著名的"), word("actress", "女演员")],
    })
    const resolve = buildTranslationResolver(s)
    expect(resolve(comp(0, 2, "a famous actress"))).toEqual({
      translation: "一个·著名的·女演员",
      source: "gloss",
    })
  })

  it("超过 GLOSS_MAX_WORDS 不拼装（否则语序会误导）", () => {
    const english = "one two three four five"
    const words = english.split(" ").map((w) => word(w, `词${w}`))
    const resolve = buildTranslationResolver(sentence({ english, chunks: null, words }))
    expect(resolve(comp(0, GLOSS_MAX_WORDS, "one two three four five"))).toEqual({
      translation: "",
      source: "",
    })
    // 边界内仍然拼
    expect(resolve(comp(0, GLOSS_MAX_WORDS - 1, "one two three four")).source).toBe("gloss")
  })

  it("区间里有一个词没中文就整体不给（半句中文更误导）", () => {
    const s = sentence({
      english: "some signs here",
      chunks: null,
      words: [word("some", "一些"), word("signs", ""), word("here", "这里")],
    })
    const resolve = buildTranslationResolver(s)
    expect(resolve(comp(0, 2, "some signs here"))).toEqual({ translation: "", source: "" })
  })

  it("空成分文本 / 没有任何数据源都不炸", () => {
    const resolve = buildTranslationResolver(null)
    expect(resolve(comp(0, 0, ""))).toEqual({ translation: "", source: "" })
    expect(resolve(comp(0, 0, "hello"))).toEqual({ translation: "", source: "" })
  })
})

describe("buildStructuredAnswer：成分带上翻译，语法说明保留", () => {
  const s = sentence({
    english: "The apple is red",
    chunks: [chunk("The apple", "这个苹果")],
    words: [word("The", "这个"), word("apple", "苹果"), word("is", "是"), word("red", "红色的")],
    structure: [
      comp(0, 1, "The apple", { role: "主语", explanation: "名词短语作主语" }),
      comp(2, 2, "is", { role: "谓语", explanation: "系动词作谓语" }),
      comp(3, 3, "red", { role: "表语", explanation: "形容词作表语" }),
    ],
  })

  const answer = buildStructuredAnswer(s, "us", false)

  it("每个成分都有中文，语法说明仍在 explanation / meaning 上", () => {
    expect(answer.structured).toBe(true)
    expect(answer.parts.map((p) => p.translation)).toEqual(["这个苹果", "是", "红色的"])
    expect(answer.parts.map((p) => p.translationSource)).toEqual(["chunk", "word", "word"])
    expect(answer.parts[0].explanation).toBe("名词短语作主语")
    expect(answer.parts[0].meaning).toBe("名词短语作主语")
  })

  it("传 aiTranslations 后优先用 LLM 的版本", () => {
    const withAi = buildStructuredAnswer(s, "us", false, { "the apple": "这个苹果（AI）" })
    expect(withAi.parts[0].translation).toBe("这个苹果（AI）")
    expect(withAi.parts[0].translationSource).toBe("ai")
  })

  it("没有结构数据时仍然是纯文本降级", () => {
    const plain = buildStructuredAnswer(sentence({ english: "No data" }), "us", false)
    expect(plain.structured).toBe(false)
  })
})
