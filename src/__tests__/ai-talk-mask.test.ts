import { describe, expect, it } from "vitest"
import { maskEnglishForListening } from "@/lib/ai-talk/mask"

describe("maskEnglishForListening", () => {
  it("把英文和数字换成等长星号，保留空格与标点", () => {
    expect(maskEnglishForListening("Hello, I'm Mia.")).toBe("*****, *'* ***.")
    expect(maskEnglishForListening("Room 204?")).toBe("**** ***?")
  })

  it("中文和 emoji 不受影响", () => {
    expect(maskEnglishForListening("好的，Let's go 🚀")).toBe("好的，***'* ** 🚀")
  })

  it("空字符串保持空", () => {
    expect(maskEnglishForListening("")).toBe("")
  })
})
