import { describe, expect, it } from "vitest"
import {
  DEFAULT_PRACTICE_SETTINGS,
  contrastRatio,
  customColorWarnings,
  normalizePracticeSettings,
  practiceStyleVars,
} from "@/lib/practice-settings"

describe("个性化设置：归一化", () => {
  it("新字段缺省时取默认值，答案模糊默认 9px 与改造前一致", () => {
    const s = normalizePracticeSettings({})
    expect(s.answerBlur).toBe(9)
    expect(s.syntaxColorScheme).toBe("vivid")
    expect(s.confettiStyle).toBe("classic")
    expect(s.completionConfetti).toBe(true)
    expect(s.recordVisualizerStyle).toBe("bars")
  })

  it("非法颜色与枚举值回落默认，答案模糊夹到合法区间", () => {
    const s = normalizePracticeSettings({
      customBgColor: "red",
      customTextColor: "#12345",
      customAnswerColor: "#ABCDEF",
      syntaxColorScheme: "neon",
      confettiStyle: "frog",
      answerBlur: 0,
    })
    expect(s.customBgColor).toBe("")
    expect(s.customTextColor).toBe("")
    expect(s.customAnswerColor).toBe("#ABCDEF")
    expect(s.syntaxColorScheme).toBe("vivid")
    expect(s.confettiStyle).toBe("classic")
    expect(s.answerBlur).toBe(3)
  })
})

describe("个性化设置：样式变量", () => {
  it("默认配色不覆盖 --brand，自定义颜色未设置时不下发变量", () => {
    const vars = practiceStyleVars(DEFAULT_PRACTICE_SETTINGS)
    expect(vars["--brand"]).toBeUndefined()
    expect(vars["--practice-bg-color"]).toBeUndefined()
    expect(vars["--answer-blur"]).toBe("9px")
    expect(vars["--syntax-saturate"]).toBe("1")
  })

  it("选择配色与单色词性后下发对应变量", () => {
    const vars = practiceStyleVars({ ...DEFAULT_PRACTICE_SETTINGS, accentColor: "violet", syntaxColorScheme: "mono", customBgColor: "#fef3c7" })
    expect(vars["--brand"]).toBe("#8b5cf6")
    expect(vars["--syntax-saturate"]).toBe("0")
    expect(vars["--practice-bg-color"]).toBe("#fef3c7")
  })
})

describe("个性化设置：颜色可读性提示", () => {
  it("对比度计算：黑白为 21，同色为 1", () => {
    expect(Math.round(contrastRatio("#000000", "#ffffff"))).toBe(21)
    expect(contrastRatio("#336699", "#336699")).toBe(1)
  })

  it("未自定义颜色时不提示", () => {
    expect(customColorWarnings(DEFAULT_PRACTICE_SETTINGS, "dark")).toEqual([])
  })

  it("字体色与背景色接近时提示", () => {
    const warnings = customColorWarnings({ ...DEFAULT_PRACTICE_SETTINGS, customBgColor: "#f8fafc", customTextColor: "#ffffff" }, "light")
    expect(warnings.some((w) => w.includes("字体颜色"))).toBe(true)
  })

  it("深色主题下选近黑的答题色时提示", () => {
    const warnings = customColorWarnings({ ...DEFAULT_PRACTICE_SETTINGS, customAnswerColor: "#0f172a" }, "dark")
    expect(warnings.some((w) => w.includes("答题输入颜色"))).toBe(true)
  })

  it("答案文字颜色与浮层底色接近时提示", () => {
    const warnings = customColorWarnings({ ...DEFAULT_PRACTICE_SETTINGS, answerRevealColor: "#f8fafc" }, "light")
    expect(warnings.some((w) => w.includes("答案文字颜色"))).toBe(true)
  })

  it("答案字号夹在 0.8–1.6 区间，非法颜色回落跟随主题", () => {
    const s = normalizePracticeSettings({ answerRevealScale: 3, answerRevealColor: "blue" })
    expect(s.answerRevealScale).toBe(1.6)
    expect(s.answerRevealColor).toBe("")
    expect(practiceStyleVars({ ...s, answerRevealColor: "#ff0000" })["--answer-reveal-color"]).toBe("#ff0000")
  })
})
