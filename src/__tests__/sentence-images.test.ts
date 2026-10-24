/**
 * 句子配图清单（src/lib/sentence-images.ts）。
 *
 * 钉住三件事：
 *   1. **归一化必须容忍标点/大小写/多空格** —— 库里的句子和生成图片时的文本
 *      未必逐字一致（重新导入时标点可能变），按归一化 key 命中才稳。
 *   2. 没有图返回 `null`（不是空串）—— 组件靠 null 决定整块不渲染。
 *   3. 清单非空且地址形状正确。
 */
import { describe, it, expect } from "vitest"
import { getSentenceImage, normalizeSentenceKey, sentenceImageCount } from "@/lib/sentence-images"

describe("normalizeSentenceKey", () => {
  it("小写、标点折空格、压空格", () => {
    expect(normalizeSentenceKey("  Nice to see you after school!  ")).toBe(
      "nice to see you after school",
    )
    expect(normalizeSentenceKey("We  are   students.")).toBe("we are students")
  })

  it("保留词内撇号（don't 不能拆成 don t）", () => {
    expect(normalizeSentenceKey("I don't know.")).toBe("i don't know")
  })
})

describe("getSentenceImage", () => {
  it("原句直接命中", () => {
    expect(getSentenceImage("Whose toy boat is this?")).toMatch(/^\/images\/sentences\/[a-f0-9]{10}\.webp$/)
  })

  it("大小写/标点/空格不同也命中同一张", () => {
    const a = getSentenceImage("The bear is big and fat.")
    const b = getSentenceImage("  the BEAR is big and fat  ")
    expect(a).not.toBeNull()
    expect(b).toBe(a)
  })

  it("没有配图的句子返回 null", () => {
    expect(getSentenceImage("This sentence has no picture.")).toBeNull()
  })

  it("空值不炸", () => {
    expect(getSentenceImage("")).toBeNull()
    expect(getSentenceImage(null)).toBeNull()
    expect(getSentenceImage(undefined)).toBeNull()
  })

  it("清单有 10 句", () => {
    expect(sentenceImageCount()).toBe(10)
  })
})
