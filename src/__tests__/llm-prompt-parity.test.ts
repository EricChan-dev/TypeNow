/**
 * 讲解 system prompt 的单一事实源守卫。
 *
 * 讲解数据（sentence_knowledge.data）有三条生产路径 ——
 *   1. 用户首访解析  /api/knowledge/analyze（内联 SYSTEM_PROMPT 拷贝，既有约定不动）
 *   2. 管理端预烧    src/lib/knowledge-preburn.ts → analyzeSentence
 *   3. 存量回填      scripts/preburn-knowledge.ts → 导出常量
 * 三条路径必须产出同一种讲解；knowledge/analyze 的拷贝按既有约定不改动，
 * 所以这里用源码断言盯「导出常量 = 内联拷贝」逐字一致，两处漂移立刻红。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { SENTENCE_ANALYSIS_SYSTEM_PROMPT } from "@/lib/llm"

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

/** 从源码里摘出一段模板字符串（起始标记之后到下一个反引号）。prompt 内无反引号无 ${，安全。 */
function extractTemplate(src: string, marker: string): string {
  const at = src.indexOf(marker)
  expect(at).toBeGreaterThan(-1)
  const start = at + marker.length
  return src.slice(start, src.indexOf("`", start))
}

describe("SENTENCE_ANALYSIS_SYSTEM_PROMPT 单一事实源", () => {
  it("analyzeSentence 用的是导出常量，而不是再内联一份", () => {
    const src = read("src/lib/llm.ts")
    expect(src).toContain("export const SENTENCE_ANALYSIS_SYSTEM_PROMPT")
    expect(src).toContain("systemPrompt: SENTENCE_ANALYSIS_SYSTEM_PROMPT,")
    // 防回退：llm.ts 里不允许再出现内联讲解 prompt
    expect(src).not.toContain("systemPrompt: `你是一个专业的英语教学助手")
  })

  it("knowledge/analyze 的既有拷贝与事实源逐字一致（防漂移）", () => {
    const exported = extractTemplate(
      read("src/lib/llm.ts"),
      "export const SENTENCE_ANALYSIS_SYSTEM_PROMPT = `"
    )
    const copied = extractTemplate(
      read("src/app/api/knowledge/analyze/route.ts"),
      "const SYSTEM_PROMPT = `"
    )
    expect(copied).toBe(exported)
  })

  it("导出常量在运行时确实装着完整 7 字段模板（防常量被掏空测试仍绿）", () => {
    for (const field of [
      "chineseExplanation",
      "englishExplanation",
      "wordAnnotations",
      "grammarAnalysis",
      "cultureNotes",
      "usageScenarios",
      "relatedExamples",
    ]) {
      expect(SENTENCE_ANALYSIS_SYSTEM_PROMPT).toContain(`"${field}"`)
    }
    expect(SENTENCE_ANALYSIS_SYSTEM_PROMPT).toContain("只返回JSON，不要任何其他内容")
  })
})
