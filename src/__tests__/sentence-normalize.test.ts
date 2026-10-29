import { describe, it, expect } from "vitest"

import { detectDirty, normalizeSentenceText } from "@/lib/sentence-normalize"

describe("normalizeSentenceText", () => {
  it("抹掉逗号、句号、问号前的空格（token 拼接残留的主形态）", () => {
    expect(normalizeSentenceText("boy , and he went home .")).toBe("boy, and he went home.")
    expect(normalizeSentenceText("Are you ready ?")).toBe("Are you ready?")
    expect(normalizeSentenceText("Wow ! Really ; yes : ok")).toBe("Wow! Really; yes: ok")
  })

  it("不碰句中的正常空格与单词内部的连字符", () => {
    expect(normalizeSentenceText("I am a well-known teacher.")).toBe("I am a well-known teacher.")
  })

  it("清掉括号内侧多余空格", () => {
    expect(normalizeSentenceText("hay or grain ( fodder , used )")).toBe("hay or grain (fodder, used)")
  })

  it("剥掉 Markdown 粗体标记", () => {
    expect(normalizeSentenceText("An **overdraft** occurs .")).toBe("An overdraft occurs.")
    expect(normalizeSentenceText("An __overdraft__ occurs.")).toBe("An overdraft occurs.")
  })

  it("剥掉行首标题井号与列表符", () => {
    expect(normalizeSentenceText("## Unit 1\nThis is a book.")).toBe("Unit 1\nThis is a book.")
    expect(normalizeSentenceText("- first item")).toBe("first item")
  })

  it("清掉不成对的孤立星号", () => {
    expect(normalizeSentenceText("text ** here")).toBe("text here")
  })

  it("合并多余空格并去掉首尾空白", () => {
    expect(normalizeSentenceText("  a  b   c  ")).toBe("a b c")
  })

  it("幂等：跑两遍结果一致", () => {
    const once = normalizeSentenceText("boy , and **bold** .")
    expect(normalizeSentenceText(once)).toBe(once)
  })

  it("干净的句子原样返回", () => {
    const clean = "The quick brown fox jumps over the lazy dog."
    expect(normalizeSentenceText(clean)).toBe(clean)
    expect(detectDirty(clean)).toEqual([])
  })
})

describe("detectDirty", () => {
  it("分别识别两种脏", () => {
    expect(detectDirty("boy , and")).toEqual(["punctSpace"])
    expect(detectDirty("a **b** c")).toEqual(["markdown"])
    expect(detectDirty("boy , **and**")).toEqual(["punctSpace", "markdown"])
  })
})

describe("不换行空格 U+00A0", () => {
  it("NBSP 也要当成空格处理（PDF 复制来的文本常见）", () => {
    expect(normalizeSentenceText("of\u00A0, it is")).toBe("of, it is")
    expect(detectDirty("of\u00A0, it is")).toEqual(["punctSpace"])
  })
})
