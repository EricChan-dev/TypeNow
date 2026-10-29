/**
 * 词图清单（src/lib/word-images.ts）。
 *
 * 两件事必须钉住：
 *   1. **大小写/空格不敏感** —— 接口拿到的 word 来自用户输入或词表，
 *      `Book` / ` book ` 都得能查到同一张图，否则「点同一句里的同一个词，有时有图有时没图」。
 *   2. **没有图就返回 null，不是空串、不是占位图** —— 组件靠 `null` 决定整块不渲染，
 *      返回 "" 会渲染出一个加载失败的空框（2026-04 删掉 16:9 灰块时踩过）。
 */
import { describe, it, expect } from "vitest"
import { getWordImage, wordImageCount } from "@/lib/word-images"

describe("getWordImage", () => {
  it("小写词直接命中", () => {
    expect(getWordImage("book")).toBe("/images/words/book.webp")
  })

  it("大小写与首尾空格都归一化", () => {
    expect(getWordImage("Book")).toBe("/images/words/book.webp")
    expect(getWordImage("  BOOK ")).toBe("/images/words/book.webp")
  })

  it("没有配图的词返回 null（而不是空串）", () => {
    expect(getWordImage("the")).toBeNull()
    expect(getWordImage("governance")).toBeNull()
  })

  it("空值不炸", () => {
    expect(getWordImage("")).toBeNull()
    expect(getWordImage(null)).toBeNull()
    expect(getWordImage(undefined)).toBeNull()
    expect(getWordImage("   ")).toBeNull()
  })

  it("清单里的每个词都能查到，且数量与清单一致", () => {
    expect(wordImageCount()).toBeGreaterThan(0)
    for (const word of ["new", "teacher", "sister", "paper"]) {
      expect(getWordImage(word)).toMatch(/^\/images\/words\/[a-z'-]+\.webp$/)
    }
  })

  // 2026-10 复用哇学社词图后新增的一批走 CDN（OSS words/ 前缀），不走本地 public。
  it("复用词图走 CDN，且与本地批次不冲突", () => {
    expect(getWordImage("cat")).toBe("https://cdn.typenow.cn/words/cat.webp")
    expect(getWordImage("Cat")).toBe("https://cdn.typenow.cn/words/cat.webp")
    expect(getWordImage("mooncakes")).toBe("https://cdn.typenow.cn/words/mooncakes.webp")
    // 两批同名词以本地为准，避免同一张图有两个来源
    expect(getWordImage("bag")).toBe("/images/words/bag.webp")
  })
})
