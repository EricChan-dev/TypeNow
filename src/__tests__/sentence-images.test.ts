import { describe, it, expect } from "vitest"
import {
  SENTENCE_IMAGE_BASE,
  SENTENCE_IMAGE_LESSON_MIN_COVERAGE,
  getSentenceImage,
  hashSentenceKey,
  lessonImageCoverage,
  lessonImagesEnabled,
  normalizeSentenceKey,
  sentenceImageStem,
} from "@/lib/sentence-images"

/**
 * 句图的命名约定与查找。
 *
 * 为什么这层值得单测：文件名是「句子 → 哈希」推出来的，**一旦归一化或哈希
 * 改了而生成脚本没跟着改，全网句图会静默全部失配** —— 页面只是不出图，
 * 没有任何报错。这类回归只能靠固定向量钉住。
 */
describe("normalizeSentenceKey", () => {
  it("小写、标点折空格、压空格、trim", () => {
    expect(normalizeSentenceKey("  Whose   toy-boat, is THIS?  ")).toBe("whose toy boat is this")
  })

  it("弯引号与破折号一并折掉", () => {
    expect(normalizeSentenceKey("It’s a “big” day—really.")).toBe("it's a big day really")
  })

  it("撇号保留（it's 与 its 是两句不同的话）", () => {
    expect(normalizeSentenceKey("it's")).not.toBe(normalizeSentenceKey("its"))
  })

  it("空值返回空串", () => {
    expect(normalizeSentenceKey(null)).toBe("")
    expect(normalizeSentenceKey(undefined)).toBe("")
    expect(normalizeSentenceKey("   ")).toBe("")
  })
})

describe("hashSentenceKey", () => {
  it("固定向量：改了归一化或哈希就会红", () => {
    // 这组值来自 `pnpm images:sentence-name`，生成脚本按同一函数命名。
    expect(hashSentenceKey("whose toy boat is this")).toBe("bbf449d76e0c")
    expect(hashSentenceKey("the bear is big and fat")).toBe("3159cc4a9fb1")
  })

  it("同输入同输出，且恒为 12 位十六进制", () => {
    const a = hashSentenceKey("nice to see you after school")
    expect(a).toBe(hashSentenceKey("nice to see you after school"))
    expect(a).toMatch(/^[0-9a-f]{12}$/)
  })

  it("不同句子不撞（抽一批常见句）", () => {
    const samples = [
      "i have a new book",
      "i have a new bag",
      "the duck has a fat body",
      "look at the book on your desk",
      "there is some rice in the bowl",
    ]
    const hashes = new Set(samples.map(hashSentenceKey))
    expect(hashes.size).toBe(samples.length)
  })
})

describe("getSentenceImage", () => {
  const available = new Set(["bbf449d76e0c.webp"])

  it("清单里有图就返回 CDN 路径（OSS 经 cdn.typenow.cn）", () => {
    expect(getSentenceImage("Whose toy boat is this?", available)).toBe(
      `${SENTENCE_IMAGE_BASE}/bbf449d76e0c.webp`,
    )
  })

  it("目录为空时不返回任何东西（不渲染占位块）", () => {
    expect(getSentenceImage("Whose toy boat is this?", new Set())).toBeNull()
  })

  it("没有对应文件时返回 null", () => {
    expect(getSentenceImage("A sentence nobody drew.", available)).toBeNull()
  })

  it("同名的多种格式按 webp > jpg > png 取第一个", () => {
    const multi = new Set(["bbf449d76e0c.jpg", "bbf449d76e0c.webp"])
    expect(getSentenceImage("Whose toy boat is this?", multi)).toBe(
      `${SENTENCE_IMAGE_BASE}/bbf449d76e0c.webp`,
    )
  })

  it("空句子返回 null", () => {
    expect(sentenceImageStem("   ")).toBeNull()
    expect(getSentenceImage("   ", available)).toBeNull()
  })
})

describe("lessonImagesEnabled（课时级门控）", () => {
  // bbf449d76e0c = "whose toy boat is this"
  const available = new Set(["bbf449d76e0c.webp"])
  const hit = "Whose toy boat is this?"
  const miss = "A sentence nobody drew."

  it("覆盖达到门槛整课开图（全有）", () => {
    const lesson = [hit, hit, miss] // 2/3 ≈ 0.67
    expect(lessonImagesEnabled(lesson, available)).toBe(true)
    expect(lessonImageCoverage(lesson, available)).toBeCloseTo(2 / 3)
  })

  it("门槛为 0 时一句有图就开图（2026-11 换源后「能用哪些就用哪些」）", () => {
    // 新图集只剩 1,426 张，0.6 的碎图保护会把全部课时挡掉，所以门槛临时归零
    expect(SENTENCE_IMAGE_LESSON_MIN_COVERAGE).toBe(0)
    expect(lessonImagesEnabled([hit, miss, miss], available)).toBe(true)
  })

  it("一句都没有不开图（0 覆盖不能因为门槛归零而放行）", () => {
    expect(lessonImagesEnabled([miss, miss], available)).toBe(false)
    expect(lessonImageCoverage([miss, miss], available)).toBe(0)
  })

  it("空清单/空课时不 开图", () => {
    expect(lessonImagesEnabled([hit], new Set())).toBe(false)
    expect(lessonImagesEnabled([], available)).toBe(false)
  })
})
