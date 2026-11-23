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
import { getWordImage, lemmaCandidates, wordImageCount } from "@/lib/word-images"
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

/**
 * 词形回退（2026-11）。
 *
 * 池子里有 `watch` 没有 `watching`、有 `rate` 没有 `rates`，回退能让一张图覆盖整串变体。
 * 但**候选顺序**是这套逻辑唯一的风险点：顺序错了不会报错，只会静默显示另一张词的图，
 * 所以下面每个用例都写死了「必须命中哪个原形」，而不是「只要非 null 就算过」。
 */
describe("词形回退", () => {
  it("复数优先剥 s，不剥 es（rates→rate，不是 rat）", () => {
    // rat / rate 两个词池子里都有，剥错就是「老鼠」配在「比率」上。
    expect(getWordImage("rates")).toBe(`${CDN}/rate.webp`)
    expect(getWordImage("cares")).toBe(`${CDN}/care.webp`)
    expect(getWordImage("sites")).toBe(`${CDN}/site.webp`)
  })

  it("咝音词尾的复数剥 es（boxes→box）", () => {
    expect(getWordImage("boxes")).toBe(`${CDN}/box.webp`)
    expect(getWordImage("wishes")).toBe(`${CDN}/wish.webp`)
  })

  it("-ed 优先只剥 d（hoped→hope，不是 hop；sited→site，不是 sit）", () => {
    expect(getWordImage("hoped")).toBe(`${CDN}/hope.webp`)
    expect(getWordImage("sited")).toBe(`${CDN}/site.webp`)
    expect(getWordImage("ranged")).toBe(`${CDN}/range.webp`)
  })

  it("-ing 优先补 e，再试双写辅音（watching→watch，sunning→sun）", () => {
    expect(getWordImage("watching")).toBe(`${CDN}/watch.webp`)
    expect(getWordImage("sunning")).toBe(`${CDN}/sun.webp`)
    expect(getWordImage("claimed")).toBe(`${CDN}/claim.webp`)
  })

  it("原词有图时绝不回退（hoping 有自己的图，不能变成 hope）", () => {
    expect(getWordImage("hoping")).toBe(`${CDN}/hoping.webp`)
  })

  it("不做 -er/-est 回退（flower 不能拿到 flow 的图）", () => {
    // flow 在池子里、flower 不在；用 -er 规则会变成「流动」配在「花」上。
    expect(getWordImage("flower")).toBeNull()
    expect(lemmaCandidates("flower")).not.toContain("flow")
  })

  it("规则会切出别的真词时用黑名单挡住（daming 不能拿到 dam）", () => {
    expect(lemmaCandidates("daming")).toEqual([])
    expect(getWordImage("daming")).toBeNull()
  })

  it("候选不重复、不含自己、不产出过短的原形", () => {
    for (const word of ["studies", "ties", "running", "passes", "watches"]) {
      const c = lemmaCandidates(word)
      expect(new Set(c).size).toBe(c.length)
      expect(c).not.toContain(word)
      for (const cand of c) expect(cand.length).toBeGreaterThanOrEqual(2)
    }
  })
})
