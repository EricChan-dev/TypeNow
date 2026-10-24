import { describe, it, expect } from "vitest"
import {
  normalizeQuotes,
  dictationTokens,
  normalizeDictationInput,
  isDictationMatch,
  isAutoFilledToken,
  cleanWordForNameLookup,
} from "@/lib/dictation-tokens"

// 听写分词/判题的对齐测试。
//
// 依据是既定的听写判题行为。
// 这些用例的作用是**锁住既定的听写体验**：任何一条挂了，都说明听写判题
// 出现了可见差异（多要求用户敲一个符号，或少判一个错）。

describe("normalizeQuotes", () => {
  it("弯撇号族归一到 ASCII 撇号", () => {
    expect(normalizeQuotes("don\u2019t")).toBe("don't")
    expect(normalizeQuotes("don\u2018t")).toBe("don't")
    expect(normalizeQuotes("don\u201Bt")).toBe("don't")
    expect(normalizeQuotes("don\u2032t")).toBe("don't")
  })

  it("弯双引号族归一到 ASCII 双引号", () => {
    expect(normalizeQuotes("\u201Chello\u201D")).toBe('"hello"')
    expect(normalizeQuotes("\u201Ehello\u2033")).toBe('"hello"')
  })

  it("连字符变体归一；en dash / minus 仍原样（由 dictationTokens 当标点抹掉）", () => {
    expect(normalizeQuotes("well\u2010known")).toBe("well-known")
    expect(normalizeQuotes("well\u2011known")).toBe("well-known")
    expect(normalizeQuotes("well\uFE63known")).toBe("well-known")
    expect(normalizeQuotes("well\uFF0Dknown")).toBe("well-known")
    // en dash / minus 不在 normalizeQuotes 里折成 `-`：它们不是连字符。
    // 抹掉它们的是 dictationTokens（见下一条用例）。
    expect(normalizeQuotes("a\u2013b")).toBe("a\u2013b")
    expect(normalizeQuotes("a\u2212b")).toBe("a\u2212b")
    // 省略号统一成三个点（2026-10-24）。键盘上没有 `…`，留着它等于要求用户
    // 敲一个打不出来的字符；统一成 "..." 之后会被当标点抹掉。
    expect(normalizeQuotes("wait\u2026")).toBe("wait...")
  })
})

describe("dictationTokens", () => {
  it("抹掉标点，且小写化", () => {
    expect(dictationTokens("I am writing, to tell you.")).toEqual([
      "i",
      "am",
      "writing",
      "to",
      "tell",
      "you",
    ])
  })

  it("撇号与连字符保留在词内，必须自己敲", () => {
    expect(dictationTokens("I don't like well-known books.")).toEqual([
      "i",
      "don't",
      "like",
      "well-known",
      "books",
    ])
  })

  it("em dash 被当标点抹掉，会把两侧单词分开", () => {
    expect(dictationTokens("He left\u2014and never returned.")).toEqual([
      "he",
      "left",
      "and",
      "never",
      "returned",
    ])
  })

  it("en dash / em dash 当标点抹掉（键盘打不出来）", () => {
    // 2026-10-24 改口径。原先这里断言 en dash **留在词里**，理由是"它不算标点"；
    // 但那样一来 `10–20` 会变成一个必须原样输入的槽，而 U+2013 在普通键盘上
    // 根本打不出来 —— 用户看到 `10–20`、敲 `10-20`，永远判错且看不出原因。
    // 现在一律当分隔符：词被拆成两个槽，至少是"能打对"的。
    expect(dictationTokens("pages 10\u201320 are torn")).toEqual([
      "pages",
      "10",
      "20",
      "are",
      "torn",
    ])
    expect(dictationTokens("he left\u2013and never came back")).toEqual([
      "he",
      "left",
      "and",
      "never",
      "came",
      "back",
    ])
  })

  it("弯引号句子先归一再切分", () => {
    expect(dictationTokens("\u201CI don\u2019t know,\u201D she said.")).toEqual([
      "i",
      "don't",
      "know",
      "she",
      "said",
    ])
  })

  it("连续空白折叠，空串得到空数组", () => {
    expect(dictationTokens("  hello   world  ")).toEqual(["hello", "world"])
    expect(dictationTokens("")).toEqual([])
    expect(dictationTokens("   ")).toEqual([])
    expect(dictationTokens("...")).toEqual([])
  })
})

describe("isDictationMatch", () => {
  it("大小写无关、两侧空白无关", () => {
    expect(isDictationMatch("Hello", "hello")).toBe(true)
    expect(isDictationMatch("  hello  ", "hello")).toBe(true)
  })

  it("用户敲 ASCII 撇号、库里是弯撇号 —— 判对", () => {
    expect(isDictationMatch("don't", "don\u2019t")).toBe(true)
    expect(isDictationMatch("company's", "company\u2019s")).toBe(true)
  })

  it("真的拼错要判错，不能放宽到放过拼写差异", () => {
    expect(isDictationMatch("dont", "don't")).toBe(false)
    expect(isDictationMatch("helo", "hello")).toBe(false)
    expect(isDictationMatch("wellknown", "well-known")).toBe(false)
  })

  it("空输入一律不匹配（否则空框会被判对）", () => {
    expect(isDictationMatch("", "hello")).toBe(false)
    expect(isDictationMatch("   ", "hello")).toBe(false)
  })

  it("没有编辑距离：一个字符之差就是错", () => {
    expect(isDictationMatch("hellp", "hello")).toBe(false)
    expect(isDictationMatch("helo", "hello")).toBe(false)
  })
})

describe("isAutoFilledToken", () => {
  it("含数字的词自动填入", () => {
    expect(isAutoFilledToken("2024")).toBe(true)
    expect(isAutoFilledToken("10\u201320")).toBe(true)
    expect(isAutoFilledToken("3rd")).toBe(true)
  })

  it("纯字母词（含撇号连字符）不自动填入", () => {
    expect(isAutoFilledToken("hello")).toBe(false)
    expect(isAutoFilledToken("don't")).toBe(false)
    expect(isAutoFilledToken("well-known")).toBe(false)
  })
})

describe("cleanWordForNameLookup", () => {
  it("去标点含连字符，但不含撇号", () => {
    expect(cleanWordForNameLookup("Mary-Jane")).toBe("maryjane")
    expect(cleanWordForNameLookup("O'Brien")).toBe("o'brien")
    expect(cleanWordForNameLookup("  Tom,  ")).toBe("tom")
  })
})
