import { describe, it, expect } from "vitest"
import { fragmentImageWord, getFragmentImage } from "@/lib/fragment-image"
import { getWordImage } from "@/lib/word-images"

/**
 * 短语配图（2026-11 用户定的产品逻辑：图属于短语，不属于整句）。
 *
 * 这个模块唯一的职责是「从短语里挑出该画的那个词」，所以用例几乎全是
 * 「断言挑中的是哪个词」而不是「断言 URL」—— 换 CDN 前缀不该让一堆用例变红。
 */
describe("fragmentImageWord：从右往左取第一个有图的实词", () => {
  it("语义中心靠后，冠词和形容词不抢", () => {
    expect(fragmentImageWord("a red apple")).toBe("apple")
    expect(fragmentImageWord("go to school")).toBe("school")
    expect(fragmentImageWord("in the morning")).toBe("morning")
    expect(fragmentImageWord("at the zoo")).toBe("zoo")
  })

  it("虚词、代词、助动词、常见副词一律跳过", () => {
    expect(fragmentImageWord("the of and")).toBeNull()
    expect(fragmentImageWord("is not very")).toBeNull()
    expect(fragmentImageWord("always then here")).toBeNull()
  })

  it("复数走一步回退（词图清单只收原形）", () => {
    expect(fragmentImageWord("two apples")).toBe("apple")
    // 清单里既没有 butterflies 也没有 families，只能靠 ies→y 回退命中
    expect(fragmentImageWord("many butterflies")).toBe("butterfly")
    expect(fragmentImageWord("two families")).toBe("family")
  })

  it("清单里本来就有复数形态时，精确命中优先，不做回退", () => {
    // stories 自己在清单里（哇学社收了复数），回退成 story 反而没必要
    expect(fragmentImageWord("many stories")).toBe("stories")
  })

  it("所有格剥 -'s 后再查", () => {
    expect(fragmentImageWord("Mum's bag")).toBe("bag")
  })

  it("挑不出就返回 null，不返回空串或占位", () => {
    expect(fragmentImageWord("")).toBeNull()
    expect(fragmentImageWord(null)).toBeNull()
    expect(fragmentImageWord("zzzz qqqq")).toBeNull()
    expect(fragmentImageWord("2024")).toBeNull()
  })
})

describe("getFragmentImage：有词图就给 URL，没有就 null", () => {
  it("本地词图与 CDN 词图都能取到", () => {
    // bag 是本地那 50 张之一
    expect(getFragmentImage("Mum's bag")).toBe(getWordImage("bag"))
    expect(getFragmentImage("a red apple")).toBe(getWordImage("apple"))
  })

  it("CDN 词图走 cdn.typenow.cn/words", () => {
    expect(getFragmentImage("at the zoo")).toMatch(/\/words\/zoo\.webp$/)
  })

  it("没有对应词图时返回 null（调用方整块不渲染，不留占位灰块）", () => {
    expect(getFragmentImage("the of and")).toBeNull()
    expect(getFragmentImage("")).toBeNull()
  })
})
