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

describe("practiceImageUrls：整课预取清单", () => {
  it("按句子顺序输出，句图优先、没句图退词图", () => {
    const withImage = "Whose toy boat is this?"
    const available = catalogOf([withImage])
    const urls = practiceImageUrls([withImage, "Her hair is long and black."], available)
    expect(urls[0]).toBe(
      `https://cdn.typenow.cn/sentences/${sentenceImageStem(withImage)}.webp`,
    )
    // 第二句没有句图 → 落到词图（black 在静态词表里）。
    expect(urls[1]).toMatch(/\/words\/[a-z-]+\.webp$/)
  })

  it("同一个词图只出现一次（一课两百句里 book 会出现十几次）", () => {
    const available = new Set<string>()
    const urls = practiceImageUrls(
      ["Her hair is long and black.", "It is black.", "Her hair is long and black."],
      available,
    )
    expect(urls).toHaveLength(1)
    expect(urls[0]).toMatch(/\/words\/black\.webp$/)
  })

  it("空句、null、没有可配词图时直接跳过，不产生空串", () => {
    const urls = practiceImageUrls(
      ["", null, undefined, "zzzz qqqq", "Her hair is long and black."],
      new Set<string>(),
    )
    expect(urls).toHaveLength(1)
    expect(urls.every((u) => u.length > 0)).toBe(true)
  })

  it("一行句子都没有时返回空数组（effect 据此完全不启动）", () => {
    expect(practiceImageUrls([], new Set<string>())).toEqual([])
  })
})
