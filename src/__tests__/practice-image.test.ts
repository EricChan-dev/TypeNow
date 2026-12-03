import { describe, it, expect } from "vitest"
import {
  PRACTICE_WORD_IMAGE_FALLBACK_ENABLED,
  resolvePracticeImage,
} from "@/lib/practice-image"
import { sentenceImageStem } from "@/lib/sentence-images"
import { getWordImage } from "@/lib/word-images"

/**
 * 配图两层回退（2026-11 用户定的规则；2026-11-30 P0 收紧）：
 * 有句图显示句图 → 没有句图**默认就不显示**。
 *
 * 词图兜底还留着代码路径（词形回退、名词闸门都还在），但默认 `allowWordImages`
 * 是关的：11-23 换源后的词图池其实是外部课程封面，用户 5 条反馈全部指向它。
 * 所以下面凡是要测词图挑词逻辑的用例，都显式传 `{ allowWordImages: true }`。
 *
 * 句图清单是运行时从 `/api/sentence-images` 拉的，测试里用 `sentenceImageStem`
 * 现算一个假文件名塞进集合，就能模拟「这句有句图」而不依赖任何素材。
 */
const empty: ReadonlySet<string> = new Set()

/** 显式打开词图兜底（等价于旧行为），用于测词图那条路径本身。 */
const withWords = { allowWordImages: true }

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

  it("没有句图就退到整句挑的词图（需显式打开兜底）", () => {
    const got = resolvePracticeImage("a red apple", null, empty, undefined, withWords)
    expect(got).toEqual({ url: getWordImage("apple"), kind: "word" })
  })

  it("拆句重组阶段优先用当前短语挑词（词更贴正在敲的内容）", () => {
    const got = resolvePracticeImage("a red apple", "in the morning", empty, undefined, withWords)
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
})

/**
 * 词图兜底开关（2026-11-30）。
 *
 * 曾经为了止血把兜底全关过，用户否决：兜底要留着，坏图靠人工逐词审核清理。
 * 所以默认必须是**开**的；关只作为按词灰度的能力存在（`allowWordImages: false`）。
 */
describe("resolvePracticeImage：词图兜底默认开启", () => {
  it("常量默认是开的 —— 别再悄悄关掉整层", () => {
    expect(PRACTICE_WORD_IMAGE_FALLBACK_ENABLED).toBe(true)
  })

  it("缺句图时整句阶段照旧退到词图", () => {
    expect(resolvePracticeImage("Let\u2019s buy some milk.", null, empty)?.kind).toBe("word")
    expect(resolvePracticeImage("The bear is fat.", null, empty)?.kind).toBe("word")
  })

  it("拆句重组阶段同样退到词图（按当前短语挑）", () => {
    expect(resolvePracticeImage("Let\u2019s buy some milk.", "buy some milk", empty)?.kind).toBe("word")
  })

  it("显式 allowWordImages: false 才屏蔽词图（按词灰度的落点）", () => {
    expect(
      resolvePracticeImage("a red apple", null, empty, undefined, { allowWordImages: false }),
    ).toBeNull()
  })

  it("屏蔽词图不影响句图", () => {
    const sentence = "I like apples very much."
    expect(
      resolvePracticeImage(sentence, null, withSentenceImage(sentence), undefined, {
        allowWordImages: false,
      })?.kind,
    ).toBe("sentence")
  })
})

/**
 * 整句阶段只认名词（2026-11 用户反馈「他妹妹两岁了。的配图不对呀，怎么是个老头呢」）。
 *
 * 抓的就是那个真实现场：`His sister is two years old.` 没有句图，词图回退按
 * 「最靠右的实词」会挑到 `old`（形容词，词图是拄拐杖的老人）。有词性之后应该
 * 挑名词 `sister`；连名词都没有的整句（`Three plus two is five.`）宁可不显示。
 *
 * 这条闸门在词图兜底里面，所以用例都显式打开兜底——闸门本身还要为「将来
 * 逐个放行词图」保留正确性。
 */
describe("resolvePracticeImage：整句阶段只认名词", () => {
  /** 生产库里这一句的真实词性标注（`sentences.words`）。 */
  const hisSisterWords = [
    { english: "His", pos: "限定词" },
    { english: "sister", pos: "名词" },
    { english: "is", pos: "动词" },
    { english: "two", pos: "数词" },
    { english: "years", pos: "名词" },
    { english: "old", pos: "形容词" },
    { english: ".", pos: "标点" },
  ]

  it("挑到名词：sister，而不是老头图 old", () => {
    const got = resolvePracticeImage(
      "His sister is two years old.",
      null,
      empty,
      hisSisterWords,
      withWords,
    )
    expect(got).toEqual({ url: getWordImage("sister"), kind: "word" })
    expect(got?.url).not.toMatch(/\/old\.webp$/)
  })

  it("整句里一个名词都没有就不出图（数词/动词说了另一件事）", () => {
    const words = [
      { english: "Three", pos: "数词" },
      { english: "plus", pos: "介词" },
      { english: "two", pos: "数词" },
      { english: "is", pos: "动词" },
      { english: "five", pos: "数词" },
    ]
    expect(resolvePracticeImage("Three plus two is five.", null, empty, words, withWords)).toBeNull()
    expect(
      resolvePracticeImage("Look!", null, empty, [{ english: "Look", pos: "动词" }], withWords),
    ).toBeNull()
  })

  it("短语阶段不受这条闸门影响：仍然按当前短语挑（这里挑到 years）", () => {
    const got = resolvePracticeImage(
      "His sister is two years old.",
      "two years",
      empty,
      hisSisterWords,
      withWords,
    )
    expect(got).toEqual({ url: getWordImage("years"), kind: "word" })
  })

  it("老数据没有词性时维持宽松：不能因为缺 words 把图全删了", () => {
    const got = resolvePracticeImage("His sister is two years old.", null, empty, undefined, withWords)
    expect(got).toEqual({ url: getWordImage("old"), kind: "word" })
  })

  it("句图命中时词性闸门不参与（句图画的就是这句话）", () => {
    const sentence = "His sister is two years old."
    const got = resolvePracticeImage(sentence, null, withSentenceImage(sentence), hisSisterWords)
    expect(got?.kind).toBe("sentence")
  })
})

describe("resolvePracticeImage：整句阶段词图口径可放宽（热度课，2026-12-02）", () => {
  /** 「没有可画名词」的功能句型：noun-only 口径下不出图。 */
  const noNounWords = [
    { english: "She", pos: "代词" },
    { english: "is", pos: "动词" },
    { english: "very", pos: "副词" },
    { english: "old", pos: "形容词" },
    { english: ".", pos: "标点" },
  ]
  const sisterWords = [
    { english: "His", pos: "限定词" },
    { english: "sister", pos: "名词" },
    { english: "is", pos: "动词" },
    { english: "old", pos: "形容词" },
    { english: ".", pos: "标点" },
  ]

  it("默认 noun-only：整句挑不到名词就不出图（冷门课与老调用方行为不变）", () => {
    expect(resolvePracticeImage("She is very old.", null, empty, noNounWords, withWords)).toBeNull()
  })

  it("wordFallbackPos: any：退到右起第一个有图实词（热度课）", () => {
    const got = resolvePracticeImage("She is very old.", null, empty, noNounWords, {
      ...withWords,
      wordFallbackPos: "any",
    })
    expect(got).toEqual({ url: getWordImage("old"), kind: "word" })
  })

  it("any 口径下名词仍然优先：sister 压过 old", () => {
    const got = resolvePracticeImage("His sister is old.", null, empty, sisterWords, {
      ...withWords,
      wordFallbackPos: "any",
    })
    expect(got).toEqual({ url: getWordImage("sister"), kind: "word" })
  })

  it("any 口径下句图仍然最优先", () => {
    const sentence = "She is very old."
    const got = resolvePracticeImage(sentence, null, withSentenceImage(sentence), noNounWords, {
      ...withWords,
      wordFallbackPos: "any",
    })
    expect(got?.kind).toBe("sentence")
  })

  it("any 口径下支持词形还原与同指别名（hoped→hope、classmate→student）", () => {
    const hoped = resolvePracticeImage(
      "He hoped so.",
      null,
      empty,
      [
        { english: "He", pos: "代词" },
        { english: "hoped", pos: "动词" },
        { english: "so", pos: "副词" },
      ],
      { ...withWords, wordFallbackPos: "any" },
    )
    expect(hoped).toEqual({ url: getWordImage("hope"), kind: "word" })

    const classmate = resolvePracticeImage(
      "She is my classmate.",
      null,
      empty,
      [
        { english: "She", pos: "代词" },
        { english: "is", pos: "动词" },
        { english: "my", pos: "限定词" },
        { english: "classmate", pos: "名词" },
      ],
      { ...withWords, wordFallbackPos: "any" },
    )
    expect(classmate).toEqual({ url: getWordImage("student"), kind: "word" })
  })
})
