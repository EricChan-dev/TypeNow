/**
 * 词图清单（src/lib/word-images.ts）。
 *
 * 三件事必须钉住：
 *   1. **大小写/空格不敏感** —— 接口拿到的 word 来自用户输入或词表，
 *      `Book` / ` book ` 都得能查到同一张图，否则「点同一句里的同一个词，有时有图有时没图」。
 *   2. **没有图就返回 null，不是空串、不是占位图** —— 组件靠 `null` 决定整块不渲染，
 *      返回 "" 会渲染出一个加载失败的空框（2026-04 删掉 16:9 灰块时踩过）。
 *   3. **清单里每个词都真的能查到** —— 清单和映射是同一份数据，错位就会
 *      出现「清单里有、查出来是 null」的静默空洞。
 */
import { describe, it, expect } from "vitest"
import { getWordImage, wordImageCount } from "@/lib/word-images"
import { CDN_WORD_KEYS } from "@/lib/word-image-keys"

/** 2026-11 换源：所有词图都走自家 OSS 的 `words-v2/` 前缀。 */
const CDN = "https://cdn.typenow.cn/words-v2"

describe("getWordImage", () => {
  it("小写词直接命中", () => {
    expect(getWordImage("book")).toBe(`${CDN}/book.webp`)
  })

  it("大小写与首尾空格都归一化", () => {
    expect(getWordImage("Book")).toBe(`${CDN}/book.webp`)
    expect(getWordImage("  BOOK ")).toBe(`${CDN}/book.webp`)
  })

  it("没有配图的词返回 null（而不是空串）", () => {
    // typlingo 的 by-text 池本身是随机的，governance 这类词就没有
    expect(getWordImage("governance")).toBeNull()
    expect(getWordImage("zzzz")).toBeNull()
  })

  it("空值不炸", () => {
    expect(getWordImage("")).toBeNull()
    expect(getWordImage(null)).toBeNull()
    expect(getWordImage(undefined)).toBeNull()
    expect(getWordImage("   ")).toBeNull()
  })

  it("清单里的每个词都能查到，且数量与清单一致", () => {
    expect(wordImageCount()).toBe(CDN_WORD_KEYS.length)
    for (const word of CDN_WORD_KEYS) {
      expect(getWordImage(word)).toBe(`${CDN}/${word}.webp`)
    }
  })

  // 2026-11 起本地 50 张（/images/words/）不再进映射，同名词也走 CDN。
  it("全部走 CDN，不再有本地 /images/words 批次", () => {
    expect(getWordImage("bag")).toBe(`${CDN}/bag.webp`)
    expect(getWordImage("mooncakes")).toBe(`${CDN}/mooncakes.webp`)
    for (const word of CDN_WORD_KEYS.slice(0, 200)) {
      expect(getWordImage(word)).not.toMatch(/^\/images\/words\//)
    }
  })
})
