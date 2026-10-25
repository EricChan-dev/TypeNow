import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * 单词本必须显示 AI 回填的中文释义。
 *
 * 背景：上游 Free Dictionary 的中文覆盖很差，常用词经常一条都没有（实测 `you`
 * 的 `translations` 是 `[]`），所以查词时会用 LLM 补一份到
 * `word_dictionary_cache.web_translations`。词典卡读了两份合并，但单词本
 * 只读 `translations` —— 于是「词典卡上有 pron. 你，收藏到单词本里显示
 * 『暂无中文释义』」。
 *
 * 这是装配性缺陷（两处读同一份数据、口径不同），不是逻辑错，单测只能锁住
 * 「接口确实同时读了这两份」这一事实。
 */
const SRC = readFileSync(
  join(process.cwd(), "src/app/api/wordbook/route.ts"),
  "utf8",
)

describe("单词本的中文释义来源", () => {
  it("GET 同时取上游 translations 与 AI 回填 webTranslations", () => {
    expect(SRC).toContain("wordDictionaryCache.translations")
    expect(SRC).toContain("wordDictionaryCache.webTranslations")
  })

  it("合并走共享的 readAiChinese + mergeChineseGlosses，不自己解析结构", () => {
    expect(SRC).toContain('from "@/lib/dict-chinese"')
    expect(SRC).toContain('from "@/lib/dict-display"')
    expect(SRC).toMatch(/readAiChinese\(/)
    expect(SRC).toMatch(/mergeChineseGlosses\(/)
  })

  it("不把 webTranslations 泄漏给客户端（内部结构，前端只认 translations）", () => {
    expect(SRC).toMatch(/webTranslations:\s*_drop/)
  })
})
