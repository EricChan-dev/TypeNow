/**
 * 整课配图预取：只测纯函数那半（要拿哪些图、什么顺序、怎么去重）。
 *
 * 真正发请求的 `prefetchImageSequence` 依赖 `Image` / `requestIdleCallback`，
 * 在 node 环境里测它就是在测 mock，价值不大；这里只钉住「顺序 + 去重 + 两级回退」
 * 这三个会直接影响用户体验的点。
 */

import { describe, expect, it } from "vitest"
import { practiceImageUrls } from "@/lib/practice-image-prefetch"
import { sentenceImageStem } from "@/lib/sentence-images"

/** 造一个「这句有句图」的清单：用运行时自己的哈希，不手抄文件名。 */
function catalogOf(sentences: string[]): Set<string> {
  const set = new Set<string>()
  for (const s of sentences) {
    const stem = sentenceImageStem(s)
    if (stem) set.add(`${stem}.webp`)
  }
  return set
}

/**
 * 这些用例考的是「顺序 / 去重 / 起点」，与词图兜底的开关无关；2026-11-30 P0 之后
 * 兜底默认关，所以统一用这个显式打开的常量当参数，免得每条用例各自造字面量。
 */
const withWords = { allowWordImages: true }

describe("practiceImageUrls：整课预取清单", () => {
  it("按句子顺序输出，句图优先、没句图退词图", () => {
    const withImage = "Whose toy boat is this?"
    const available = catalogOf([withImage])
    const urls = practiceImageUrls([withImage, "Her hair is long and black."], available, withWords)
    expect(urls[0]).toBe(
      `https://cdn.typenow.cn/sentences-v2/${sentenceImageStem(withImage)}.webp`,
    )
    // 第二句没有句图 → 落到词图（black 在静态词表里）。
    expect(urls[1]).toMatch(/\/words-v2\/[a-z-]+\.webp$/)
  })

  it("同一个词图只出现一次（一课两百句里 book 会出现十几次）", () => {
    const available = new Set<string>()
    const urls = practiceImageUrls(
      ["Her hair is long and black.", "It is black.", "Her hair is long and black."],
      available,
      withWords,
    )
    expect(urls).toHaveLength(1)
    expect(urls[0]).toMatch(/\/words-v2\/black\.webp$/)
  })

  it("空句、null、没有可配词图时直接跳过，不产生空串", () => {
    const urls = practiceImageUrls(
      ["", null, undefined, "zzzz qqqq", "Her hair is long and black."],
      new Set<string>(),
      withWords,
    )
    expect(urls).toHaveLength(1)
    expect(urls.every((u) => u.length > 0)).toBe(true)
  })

  it("从 currentIndex 起排：恢复进度到第 3 句时，第 3 句的图排队首，前面的补到队尾", () => {
    const lesson = ["It is black.", "It is a paper.", "It is a book.", "It is a bag."]
    const urls = practiceImageUrls(lesson, new Set<string>(), { startIndex: 2, allowWordImages: true })
    expect(urls.map((u) => u.split("/").pop())).toEqual([
      "book.webp",
      "bag.webp",
      "black.webp",
      "paper.webp",
    ])
    // 不传 startIndex 就是老老实实从头排。
    const fromTop = practiceImageUrls(lesson, new Set<string>(), { allowWordImages: true })
    expect(fromTop.map((u) => u.split("/").pop())).toEqual([
      "black.webp",
      "paper.webp",
      "book.webp",
      "bag.webp",
    ])
  })

  it("startIndex 越界会被钳制，不会返回空数组", () => {
    const lesson = ["It is black.", "It is a paper."]
    expect(
      practiceImageUrls(lesson, new Set<string>(), { startIndex: 99, allowWordImages: true }),
    ).toHaveLength(2)
    expect(
      practiceImageUrls(lesson, new Set<string>(), { startIndex: -5, allowWordImages: true })[0],
    ).toMatch(/black/)
  })

  it("一行句子都没有时返回空数组（effect 据此完全不启动）", () => {
    expect(practiceImageUrls([], new Set<string>())).toEqual([])
  })

  /**
   * 预取与页面显示必须同源：整句阶段只认名词的闸门也要作用到预取上，
   * 否则会预取一张页面上根本不显示的 `old.webp`（还挤掉队列里该来的那张）。
   */
  it("带词性的输入：整句挑名词，没有名词的整句不预取", () => {
    const hisSister = {
      english: "His sister is two years old.",
      words: [
        { english: "His", pos: "限定词" },
        { english: "sister", pos: "名词" },
        { english: "is", pos: "动词" },
        { english: "two", pos: "数词" },
        { english: "years", pos: "名词" },
        { english: "old", pos: "形容词" },
      ],
    }
    const numeralsOnly = {
      english: "Three plus two is five.",
      words: [
        { english: "Three", pos: "数词" },
        { english: "plus", pos: "介词" },
        { english: "two", pos: "数词" },
        { english: "is", pos: "动词" },
        { english: "five", pos: "数词" },
      ],
    }
    const urls = practiceImageUrls([hisSister, numeralsOnly], new Set<string>(), withWords)
    expect(urls).toEqual(["https://cdn.typenow.cn/words-v2/sister.webp"])
  })
})
