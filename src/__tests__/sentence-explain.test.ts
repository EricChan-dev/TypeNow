import { describe, expect, it } from "vitest"
import { EXPLAIN_FIELDS, LOADING_COPY } from "@/lib/sentence-explain"
import type { SentenceKnowledge } from "@/types/course"

describe("sentence-explain 字段清单", () => {
  it("恰好 7 段，key 与 SentenceKnowledge 字段一一对应，顺序固定", () => {
    expect(EXPLAIN_FIELDS.map((f) => f.key)).toEqual([
      "chineseExplanation",
      "englishExplanation",
      "wordAnnotations",
      "grammarAnalysis",
      "cultureNotes",
      "usageScenarios",
      "relatedExamples",
    ])
  })

  it("标签与管理端 Drawer 同源并补「英文解释」", () => {
    expect(EXPLAIN_FIELDS.map((f) => f.label)).toEqual([
      "中文解释",
      "英文解释",
      "单词注解",
      "语法分析",
      "文化背景",
      "使用场景",
      "相关例句",
    ])
  })

  it("key 类型收窄为 SentenceKnowledge 的字段（编译期保证 string 取值）", () => {
    const keys: Array<keyof SentenceKnowledge> = EXPLAIN_FIELDS.map((f) => f.key)
    expect(keys).toHaveLength(7)
  })
})

describe("sentence-explain 文案", () => {
  it("首次生成 loading 文案预告 5–15 秒", () => {
    expect(LOADING_COPY).toBe("首次生成讲解中，约 5–15 秒…")
  })
})
