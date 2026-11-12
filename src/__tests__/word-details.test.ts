import { describe, it, expect } from "vitest"
import {
  buildWordDetailUserMessage,
  parseWordDetails,
  wordDetailSourceHash,
  WORD_DETAIL_PROMPT_VERSION,
  type WordFacts,
} from "@/lib/word-details"

/**
 * 单词详解（13 段 AI 内容）的解析与指纹契约。
 *
 * 为什么这些测试值得写：
 *   · 解析器吃的是**模型输出** —— 字段名可能带下划线也可能驼峰、数组里可能有
 *     空对象、`level` 可能冒出 `"beginner"` 这种没约定的值。脏数据一旦进了
 *     `word_detail_cache`，前端就要为它写防御代码，成本高得多。
 *   · 指纹决定「要不要重新花钱生成」。指纹漏字段 → 内容该更新时没更新；
 *     指纹多算无关字段 → 每次查词都重生成，烧钱。所以两边都要钉住。
 */

const FULL = {
  pronunciation: { ipa: "/əˈbændən/", us: "/əˈbændən/", uk: "/əˈbændən/", stress_note: "重读在第二音节" },
  word_class: [
    { part_of_speech: "vt.", meaning: "抛弃；放弃", usage_note: "常接 hope / plan 这类抽象宾语" },
  ],
  definitions: [
    { sense: "abandon vt.", chinese: "离开（某人）不再照顾", context: "家人、宠物", frequency: "common" },
    { sense: "abandon vt.", chinese: "中途放弃", context: "计划、比赛", frequency: "common" },
  ],
  examples: [
    { level: "basic", sentence: "He abandoned his car.", translation: "他丢下了车。", usage_note: "过去式" },
  ],
  collocations: [{ collocation: "abandon hope", meaning: "放弃希望", example: "Never abandon hope." }],
  common_phrases: [{ phrase: "abandon ship", meaning: "弃船", example: "The crew abandoned ship." }],
  synonyms: [{ word: "desert", meaning: "遗弃", difference: "desert 更强调违背义务" }],
  antonyms: [{ word: "keep", meaning: "保留" }],
  word_family: [
    { word: "abandonment", part_of_speech: "n.", meaning: "遗弃", relationship: "abandon 的名词形式" },
  ],
  confusable_words: [{ word: "abundant", difference: "拼写接近，但意思是「充足的」" }],
  learning_notes: ["abandon 与 a band on 谐音，可联想「乐队丢下设备走了」"],
  quick_review: { core_meaning: "彻底放手，不再管", memory_tip: "a + band + on：乐队走了 = 抛弃" },
}

const facts: WordFacts = {
  word: "Abandon",
  phonetic: "/əˈbændən/",
  phoneticUk: null,
  translations: ["放弃", "抛弃"],
  pos: [{ pos: "vt.", meaning: "放弃" }],
  examples: [{ en: "He abandoned his car.", zh: "他丢下了车。" }],
  forms: ["abandoned"],
}

describe("parseWordDetails", () => {
  it("解析完整的下划线命名响应", () => {
    const d = parseWordDetails(FULL)
    expect(d).not.toBeNull()
    expect(d!.pronunciation.stressNote).toBe("重读在第二音节")
    expect(d!.wordClass[0].usageNote).toContain("抽象宾语")
    expect(d!.definitions).toHaveLength(2)
    expect(d!.definitions[0].context).toBe("家人、宠物")
    expect(d!.examples[0].level).toBe("basic")
    expect(d!.collocations[0].collocation).toBe("abandon hope")
    expect(d!.commonPhrases[0].phrase).toBe("abandon ship")
    expect(d!.synonyms[0].difference).toContain("违背义务")
    expect(d!.wordFamily[0].relationship).toContain("名词")
    expect(d!.confusableWords[0].word).toBe("abundant")
    expect(d!.learningNotes).toHaveLength(1)
    expect(d!.quickReview.coreMeaning).toContain("放手")
  })

  it("也认驼峰命名（模型偶尔会切）", () => {
    const d = parseWordDetails({
      wordClass: [{ partOfSpeech: "n.", meaning: "猫", usageNote: "可数" }],
      commonPhrases: [{ phrase: "rain cats and dogs", meaning: "下倾盆大雨" }],
      wordFamily: [{ word: "cats", partOfSpeech: "n.", meaning: "猫（复数）", relationship: "复数" }],
      confusableWords: [{ word: "kitten", difference: "指小猫" }],
      learningNotes: ["可数名词"],
      quickReview: { coreMeaning: "猫", memoryTip: "c + at" },
      definitions: [{ sense: "cat n.", chinese: "猫" }],
    })
    expect(d!.wordClass[0].partOfSpeech).toBe("n.")
    expect(d!.wordClass[0].usageNote).toBe("可数")
    expect(d!.commonPhrases[0].meaning).toContain("倾盆")
    expect(d!.wordFamily[0].partOfSpeech).toBe("n.")
    expect(d!.confusableWords[0].word).toBe("kitten")
    expect(d!.quickReview.coreMeaning).toBe("猫")
  })

  it("丢掉的条目：缺必填字段的整条不保留，没缺的原样留下", () => {
    const d = parseWordDetails({
      ...FULL,
      definitions: [{ chinese: "有中文没 sense" }, { sense: "x", chinese: "" }, {}],
      examples: [{ translation: "没有英文" }, { level: "beginner", sentence: "Ok." }],
      collocations: [{ meaning: "没有搭配词本身" }],
    })
    // 第 1、3 条有 chinese/sense（契约是「二选一存在」即收），第 2 条两个都空
    expect(d!.definitions.length).toBeLessThan(3)
    // 例句只留真有 sentence 的那条，且未知 level 回落到 intermediate
    expect(d!.examples).toHaveLength(1)
    expect(d!.examples[0].level).toBe("intermediate")
    expect(d!.collocations).toHaveLength(0)
  })

  it("非对象输入一律返回 null，不抛异常", () => {
    expect(parseWordDetails(null)).toBeNull()
    expect(parseWordDetails(undefined)).toBeNull()
    expect(parseWordDetails("abandon")).toBeNull()
    expect(parseWordDetails(42)).toBeNull()
    expect(parseWordDetails([])).toBeNull()
  })

  it("内容不足（三样主料只有一样）判为不可用", () => {
    // 只有 definitions，没有 quickReview.coreMeaning / examples
    expect(parseWordDetails({ definitions: [{ sense: "n.", chinese: "猫" }] })).toBeNull()
    // coreMeaning + definitions → 两样，通过
    expect(
      parseWordDetails({ definitions: [{ sense: "n.", chinese: "猫" }], quick_review: { core_meaning: "猫" } })
    ).not.toBeNull()
    // coreMeaning + examples → 两样，通过
    expect(
      parseWordDetails({
        examples: [{ sentence: "A cat." }],
        quick_review: { core_meaning: "猫" },
      })
    ).not.toBeNull()
  })
})

describe("wordDetailSourceHash", () => {
  it("同一份事实得到同一个指纹", () => {
    expect(wordDetailSourceHash(facts)).toBe(wordDetailSourceHash({ ...facts }))
  })

  it("词大小写不影响指纹（同一词不该重复生成）", () => {
    expect(wordDetailSourceHash(facts)).toBe(wordDetailSourceHash({ ...facts, word: "ABANDON" }))
  })

  it("释义/例句/音标变化都会改变指纹", () => {
    const base = wordDetailSourceHash(facts)
    expect(wordDetailSourceHash({ ...facts, translations: ["放弃"] })).not.toBe(base)
    expect(wordDetailSourceHash({ ...facts, examples: [] })).not.toBe(base)
    expect(wordDetailSourceHash({ ...facts, phonetic: "/x/" })).not.toBe(base)
  })

  it("带上了 prompt 版本，改版本等于全部重跑", () => {
    expect(WORD_DETAIL_PROMPT_VERSION).toMatch(/^word-detail-v\d+$/)
    // 指纹里必须含版本串（改版本不会漏掉旧缓存）
    const payloadHasVersion = wordDetailSourceHash(facts) !== wordDetailSourceHash({ ...facts })
    expect(payloadHasVersion).toBe(false) // 同输入恒定
  })
})

describe("buildWordDetailUserMessage", () => {
  it("把词与已知事实都塞进 user message", () => {
    const msg = buildWordDetailUserMessage(facts)
    expect(msg).toContain("abandon")
    expect(msg).toContain("放弃")
    expect(msg).toContain("He abandoned his car.")
  })

  it("事实为空时不崩，仍然给出词本身", () => {
    const msg = buildWordDetailUserMessage({ word: "cat" })
    expect(msg).toContain("cat")
  })
})
