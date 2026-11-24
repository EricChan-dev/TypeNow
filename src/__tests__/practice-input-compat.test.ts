import { describe, expect, it } from "vitest"
import {
  acceptCommittedPracticeText,
  containsDisallowedEnglishInput,
  createPracticeCompositionState,
  finishPracticeComposition,
  startPracticeComposition,
} from "@/lib/practice-input-compat"

describe("practice input compatibility", () => {
  it("does not accept committed text while composition is active", () => {
    const started = startPracticeComposition(createPracticeCompositionState())

    expect(acceptCommittedPracticeText(started, "hel")).toEqual({
      state: started,
      text: null,
    })
  })

  it("accepts trimmed committed English text after composition finishes", () => {
    const started = startPracticeComposition(createPracticeCompositionState())
    const composing = acceptCommittedPracticeText(started, "hello")
    const finished = finishPracticeComposition(composing.state)

    expect(acceptCommittedPracticeText(finished, "  hello world  ")).toEqual({
      state: finished,
      text: "hello world",
    })
    expect(finished.isComposing).toBe(false)
  })

  it("rejects Chinese and CJK input", () => {
    expect(containsDisallowedEnglishInput("你好")).toBe(true)
  })

  it("allows English input", () => {
    expect(containsDisallowedEnglishInput("nihao")).toBe(false)
  })

  it("allows spaces in English input", () => {
    expect(containsDisallowedEnglishInput("hello world")).toBe(false)
  })
})
