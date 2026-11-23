import { describe, it, expect } from "vitest"
import { resolvePracticeImage } from "@/lib/practice-image"
import { sentenceImageStem } from "@/lib/sentence-images"
import { getWordImage } from "@/lib/word-images"

/**
 * 配图两层回退（2026-11 用户定的规则）：
 * 有句图显示句图 → 没有就用词图 → 都没有就不显示。
 *
 * 句图清单是运行时从 `/api/sentence-images` 拉的，测试里用 `sentenceImageStem`
 * 现算一个假文件名塞进集合，就能模拟「这句有句图」而不依赖任何素材。
 */
const empty: ReadonlySet<string> = new Set()

function withSentenceImage(sentence: string): ReadonlySet<string> {
  const stem = sentenceImageStem(sentence)
  if (!stem) throw new Error("句子归一化后为空，换一句测")
  return new Set([`${stem}.jpg`])
}

describe("resolvePracticeImage：先句图，后词图，最后不显示", () => {
  it("句图命中时用句图，哪怕词图也有", () => {
    const sentence = "I like apples very much."
    const got = resolvePracticeImage(sentence, null, withSentenceImage(sentence))
    expect(got?.kind).toBe("sentence")
    expect(got?.url).toMatch(/\/sentences-v2\/[0-9a-f]{12}\.jpg$/)
  })

  it("没有句图就退到整句挑的词图", () => {
    const got = resolvePracticeImage("a red apple", null, empty)
    expect(got).toEqual({ url: getWordImage("apple"), kind: "word" })
  })

  it("拆句重组阶段优先用当前短语挑词（词更贴正在敲的内容）", () => {
    const got = resolvePracticeImage("a red apple", "in the morning", empty)
    expect(got).toEqual({ url: getWordImage("morning"), kind: "word" })
  })

  it("句图永远压过短语词图 —— 句图画的就是这句话的场景", () => {
    const sentence = "I like apples very much."
    const got = resolvePracticeImage(sentence, "in the morning", withSentenceImage(sentence))
    expect(got?.kind).toBe("sentence")
  })

  it("两层都没有就返回 null（调用方整块不渲染，不留占位框）", () => {
    expect(resolvePracticeImage("zzzz qqqq", null, empty)).toBeNull()
    expect(resolvePracticeImage("zzzz qqqq", "wwww vvvv", empty)).toBeNull()
    expect(resolvePracticeImage(null, null, empty)).toBeNull()
    expect(resolvePracticeImage("", "", empty)).toBeNull()
  })

  it("句图清单为空集合时不会白算哈希（等价于没有句图）", () => {
    const sentence = "I like apples very much."
    expect(resolvePracticeImage(sentence, null, empty)?.kind).toBe("word")
  })
})
