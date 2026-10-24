import { describe, expect, it } from "vitest"

import {
  buildWordPhoneticMap,
  normalizePhoneticWord,
  phoneticForToken,
  phoneticText,
} from "@/lib/slot-phonetics"
import type { Word } from "@/types"

const word = (english: string, phonetic: Word["phonetic"]): Word =>
  ({ english, phonetic } as Word)

describe("normalizePhoneticWord", () => {
  it("小写 + 剥首尾标点，保留内部撇号与连字符", () => {
    expect(normalizePhoneticWord("Don't,")).toBe("don't")
    expect(normalizePhoneticWord("\"Well-known!\"")).toBe("well-known")
  })

  it("弯引号折成直撇号", () => {
    expect(normalizePhoneticWord("Don’t")).toBe("don't")
  })

  it("纯标点返回空串", () => {
    expect(normalizePhoneticWord("—")).toBe("")
    expect(normalizePhoneticWord("  ")).toBe("")
  })
})

describe("phoneticText", () => {
  it("字符串音标包斜杠（幂等）", () => {
    expect(phoneticText("/wɒt/")).toBe("/wɒt/")
    expect(phoneticText("wɒt")).toBe("/wɒt/")
    expect(phoneticText("[wɒt]")).toBe("/wɒt/")
  })

  it("对象音标优先英式，缺失时退回美式", () => {
    expect(phoneticText({ uk: "/wɒt/", us: "/wʌt/" })).toBe("/wɒt/")
    expect(phoneticText({ uk: "", us: "/wʌt/" })).toBe("/wʌt/")
  })

  it("空值返回空串", () => {
    expect(phoneticText(null)).toBe("")
    expect(phoneticText("")).toBe("")
    expect(phoneticText({ uk: "", us: "" })).toBe("")
  })
})

describe("buildWordPhoneticMap / phoneticForToken", () => {
  const map = buildWordPhoneticMap([
    word("What", { uk: "/wɒt/", us: "/wʌt/" }),
    word("what", "/wɒt/"),
    word("is", ""),
    word("up", null),
    word("don't", "/dəʊnt/"),
  ])

  it("按键归一后能查到，标点词尾不影响", () => {
    expect(phoneticForToken(map, "What")).toBe("/wɒt/")
    expect(phoneticForToken(map, "what?")).toBe("/wɒt/")
    expect(phoneticForToken(map, "Don’t")).toBe("/dəʊnt/")
  })

  it("同词重复只保留第一条", () => {
    expect(phoneticForToken(map, "what")).toBe("/wɒt/")
  })

  it("空音标的词不进映射，查不到返回空串", () => {
    expect(map.has("is")).toBe(false)
    expect(map.has("up")).toBe(false)
    expect(phoneticForToken(map, "is")).toBe("")
    expect(phoneticForToken(map, "missing")).toBe("")
  })

  it("空词表安全", () => {
    const empty = buildWordPhoneticMap(null)
    expect(empty.size).toBe(0)
    expect(phoneticForToken(empty, "what")).toBe("")
  })
})
