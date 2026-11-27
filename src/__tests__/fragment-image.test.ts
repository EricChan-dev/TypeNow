import { describe, it, expect } from "vitest"
import { fragmentImagePick, fragmentImageWord, getFragmentImage } from "@/lib/fragment-image"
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
    expect(fragmentImageWord("a new book")).toBe("book")
    expect(fragmentImageWord("in the morning")).toBe("morning")
    expect(fragmentImageWord("very good paper")).toBe("paper")
  })

  it("虚词、代词、助动词、常见副词一律跳过", () => {
    expect(fragmentImageWord("the of and")).toBeNull()
    expect(fragmentImageWord("is not very")).toBeNull()
    expect(fragmentImageWord("always then here")).toBeNull()
  })

  it("复数走一步回退（词图清单只收原形）", () => {
    expect(fragmentImageWord("two apples")).toBe("apple")
    // 清单里既没有 butterflies 也没有 apples，只能靠 ies→y / 去 s 回退命中
    expect(fragmentImageWord("many butterflies")).toBe("butterfly")
    expect(fragmentImageWord("three apples")).toBe("apple")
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
    expect(getFragmentImage("Mum's bag")).toBe(getWordImage("bag"))
    expect(getFragmentImage("a red apple")).toBe(getWordImage("apple"))
  })

  it("CDN 词图走 cdn.typenow.cn/words-v2", () => {
    expect(getFragmentImage("in the morning")).toMatch(/\/words-v2\/morning\.webp$/)
  })

  it("没有对应词图时返回 null（调用方整块不渲染，不留占位灰块）", () => {
    expect(getFragmentImage("the of and")).toBeNull()
    expect(getFragmentImage("")).toBeNull()
  })
})

/**
 * 名词优先（2026-11 用户反馈：「他妹妹两岁了。」配了张老头图）。
 *
 * 有词性时先找名词，没有词性时行为与原来一字不差 —— 第二组用例就是拿老数据
 * （没有 words）来钉住这个兼容性。
 */
describe("fragmentImagePick：有词性时名词优先", () => {
  /** 生产库 `sentences.words[].pos` 的中文标签，照抄这一句的真实数据。 */
  const hisSister = [
    { english: "His", pos: "限定词" },
    { english: "sister", pos: "名词" },
    { english: "is", pos: "动词" },
    { english: "two", pos: "数词" },
    { english: "years", pos: "名词" },
    { english: "old", pos: "形容词" },
    { english: ".", pos: "标点" },
  ]

  it("整句里最靠右的是形容词 old：左起取名词是 sister，右起取名词是 years", () => {
    // 整句阶段（练习页）用 leftmost —— 主语 sister 才是画面主体
    expect(fragmentImagePick("His sister is two years old.", hisSister, { nounOrder: "leftmost" })).toEqual({
      word: "sister",
      pos: "noun",
      via: "noun",
    })
    // 短语阶段（默认 rightmost）会挑到 years：短语的语义中心靠后
    expect(fragmentImagePick("His sister is two years old.", hisSister)?.word).toBe("years")
  })

  it("没有词性信息时退回老规则（挑 old，行为不变）", () => {
    expect(fragmentImageWord("His sister is two years old.")).toBe("old")
    expect(fragmentImagePick("His sister is two years old.")).toEqual({
      word: "old",
      pos: null,
      via: "fallback",
    })
  })

  it("一句里有多个名词时仍然从右往左取（语义中心靠后）", () => {
    const words = [
      { english: "Two", pos: "数词" },
      { english: "dogs", pos: "名词" },
      { english: "are", pos: "动词" },
      { english: "running", pos: "动词" },
    ]
    // dogs 是唯一名词 → 命中（词图清单里本来就有复数 dogs，精确命中优先于回退成 dog）；
    // running 虽然是动词且有图，不抢
    expect(fragmentImagePick("Two dogs are running.", words)?.word).toBe("dogs")
  })

  it("一个名词都没有时退回原规则，并且标成 fallback（整句阶段靠它决定不出图）", () => {
    const words = [
      { english: "Three", pos: "数词" },
      { english: "plus", pos: "介词" },
      { english: "two", pos: "数词" },
      { english: "is", pos: "动词" },
      { english: "five", pos: "数词" },
    ]
    const pick = fragmentImagePick("Three plus two is five.", words)
    expect(pick?.via).toBe("fallback")
    expect(pick?.pos).not.toBe("noun")
  })

  it("片段的窄词性表也能用（短语阶段的 words 是整句的子集）", () => {
    const pick = fragmentImagePick("in the morning", [
      { english: "in", pos: "介词" },
      { english: "morning", pos: "名词" },
    ])
    expect(pick).toEqual({ word: "morning", pos: "noun", via: "noun" })
  })
})
