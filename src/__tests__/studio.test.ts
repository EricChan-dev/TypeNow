/**
 * 孵化间的纯逻辑：档位判定、文本指纹、质量关卡。
 *
 * 这三块都是"改坏了看不出来"的类型：
 *   · 档位口径写错 → 免费用户能进（要钱的漏洞）或会员进不去（投诉）；
 *   · 指纹写错 → 缓存永不命中（白烧钱）或者误命中（把别人的课当成自己的）；
 *   · 关卡阈值写错 → 质量差的课能上架。
 */
import { describe, it, expect } from "vitest"
import { canUseStudio } from "@/lib/studio-tier"
import {
  checkStudioDraft,
  chunkStudioText,
  dedupeSentences,
  extractStudioSentences,
  isStudioDraftReady,
  normalizeStudioText,
  studioTextHash,
  type StudioSentence,
} from "@/lib/studio"

function makeSentence(n: number, withWords = true): StudioSentence {
  return {
    english: `This is sentence number ${n} for testing the studio gate.`,
    chinese: `这是用来测试孵化间关卡的第 ${n} 句。`,
    difficulty: 1,
    words: withWords
      ? [
          { english: "This", chinese: "这", phonetic: "/ðɪs/", pos: "代词" },
          { english: "sentence", chinese: "句子", phonetic: "/ˈsentəns/", pos: "名词" },
        ]
      : [],
  }
}

describe("canUseStudio", () => {
  it("付费档位放行", () => {
    for (const tier of ["monthly", "quarterly", "yearly", "partner"]) {
      expect(canUseStudio(tier)).toBe(true)
    }
  })

  it("免费与体验档位不放行", () => {
    expect(canUseStudio("free")).toBe(false)
    expect(canUseStudio("trial")).toBe(false)
    expect(canUseStudio(null)).toBe(false)
    expect(canUseStudio(undefined)).toBe(false)
    expect(canUseStudio("")).toBe(false)
  })
})

describe("文本归一化与指纹", () => {
  it("换行与 BOM 不影响指纹", () => {
    const a = "\uFEFFHello world.\r\nSecond line."
    const b = "Hello world.\nSecond line."
    expect(studioTextHash(a)).toBe(studioTextHash(b))
  })

  it("内容不同则指纹不同", () => {
    expect(studioTextHash("hello")).not.toBe(studioTextHash("hello!"))
  })

  it("连续空行压成一个", () => {
    expect(normalizeStudioText("a\n\n\n\nb")).toBe("a\n\nb")
  })

  it("按段落切分且不丢内容", () => {
    const long = Array.from({ length: 40 }, (_, i) => `Line ${i} of the material.`).join("\n")
    const chunks = chunkStudioText(long, 200)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.join("\n").replace(/\s+/g, " ").trim()).toBe(
      long.replace(/\s+/g, " ").trim(),
    )
  })
})

describe("extractStudioSentences", () => {
  it("能剥掉 markdown 围栏", () => {
    const raw = '```json\n[{"english":"Hi there.","chinese":"你好。","difficulty":1,"words":[]}]\n```'
    const out = extractStudioSentences(raw)
    expect(out).toHaveLength(1)
    expect(out[0].english).toBe("Hi there.")
  })

  it("缺中英文的条目被丢掉", () => {
    const raw = '[{"english":"","chinese":"中文"},{"english":"Ok.","chinese":""},{"english":"Fine.","chinese":"好的。"}]'
    expect(extractStudioSentences(raw)).toHaveLength(1)
  })

  it("不是数组时报错", () => {
    expect(() => extractStudioSentences('{"english":"x"}')).toThrow()
  })
})

describe("dedupeSentences", () => {
  it("同句不同标点视为重复", () => {
    const list: StudioSentence[] = [
      { english: "Hello world", chinese: "a", difficulty: 1, words: [] },
      { english: "hello world.", chinese: "b", difficulty: 1, words: [] },
    ]
    expect(dedupeSentences(list)).toHaveLength(1)
  })
})

describe("质量关卡", () => {
  it("10 句齐全时全绿", () => {
    const list = Array.from({ length: 12 }, (_, i) => makeSentence(i + 1))
    expect(isStudioDraftReady(list)).toBe(true)
  })

  it("句子太少不通过", () => {
    const list = Array.from({ length: 3 }, (_, i) => makeSentence(i + 1))
    const count = checkStudioDraft(list).find((c) => c.id === "count")
    expect(count?.ok).toBe(false)
    expect(isStudioDraftReady(list)).toBe(false)
  })

  it("没有词表不通过（练习页逐词判题依赖它）", () => {
    const list = Array.from({ length: 12 }, (_, i) => makeSentence(i + 1, false))
    expect(checkStudioDraft(list).find((c) => c.id === "words")?.ok).toBe(false)
  })

  it("中文里混英文不通过（AI 漏译的典型症状）", () => {
    const list = Array.from({ length: 12 }, (_, i) => makeSentence(i + 1))
    list[0].chinese = "This is 没翻译的中文"
    expect(checkStudioDraft(list).find((c) => c.id === "leak")?.ok).toBe(false)
  })
})
