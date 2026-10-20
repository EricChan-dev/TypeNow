import { describe, expect, it } from "vitest"
import {
  assembleChunkDoc,
  buildFillPrompt,
  validateFillResult,
  type FillSentenceInput,
} from "@/lib/lesson-fill"

/**
 * 课节懒生成（words + chunks）校验层的单测。
 * 契约见 lib/lesson-fill.ts 头注释：words 对齐 expand-lessons，chunks 对齐
 * analyze-chunks 写库形态；校验失败整句放弃，绝不降级造假。
 */

const REQ: FillSentenceInput[] = [
  { id: "s1", english: "The little bird flies.", chinese: "小鸟飞。" },
]

describe("buildFillPrompt", () => {
  it("携带句子原文与 id，并声明 UD 词性白名单", () => {
    const { systemPrompt, userMessage } = buildFillPrompt(REQ)
    expect(userMessage).toContain("The little bird flies.")
    expect(userMessage).toContain('"id":"s1"')
    expect(systemPrompt).toContain("PUNCT")
    expect(systemPrompt).toContain("2-6")
  })
})

describe("validateFillResult", () => {
  it("合法输出：words 逐词校验 + chunks base/combos/整句拼装", () => {
    const raw = JSON.stringify({
      items: [
        {
          id: "s1",
          words: [
            { english: "The", chinese: null, phonetic: null, pos: "DET" },
            { english: "little", chinese: "小的", phonetic: { uk: "ˈlɪtl", us: "ˈlɪtəl" }, pos: "ADJ" },
            { english: "bird", chinese: "鸟", phonetic: null, pos: "NOUN" },
            { english: "flies", chinese: "飞", phonetic: null, pos: "VERB" },
            { english: ".", chinese: null, phonetic: null, pos: "punct" },
          ],
          chunks: {
            base: [
              { text: "The little bird", chinese: "那只小鸟" },
              { text: "flies.", chinese: "飞。" },
            ],
            combos: [{ text: "The little bird flies", chinese: "那只小鸟飞" }],
          },
        },
      ],
    })
    const map = validateFillResult(raw, REQ)
    expect(map.has("s1")).toBe(true)
    const r = map.get("s1")!
    // 小写 pos 被归一为大写白名单内
    expect(r.words.map((w) => w.pos)).toEqual(["DET", "ADJ", "NOUN", "VERB", "PUNCT"])
    // base 1..n，combos 续号，整句垫底
    expect(r.chunks.map((c) => c.order)).toEqual([1, 2, 3, 4])
    expect(r.chunks[3].text).toBe("The little bird flies.")
    expect(r.chunks[3].chinese).toBe("小鸟飞。")
  })

  it("markdown 代码块包裹的 JSON 也能解析", () => {
    const raw = "```json\n" + JSON.stringify({
      items: [
        {
          id: "s1",
          words: [{ english: "Hello", chinese: "你好", phonetic: null, pos: "INTJ" }],
          chunks: { base: [{ text: "Hello", chinese: "你好" }] },
        },
      ],
    }) + "\n```"
    expect(validateFillResult(raw, REQ).has("s1")).toBe(true)
  })

  it("base 铺不满原句 → 整句兜底文档", () => {
    const raw = JSON.stringify({
      items: [
        {
          id: "s1",
          words: [{ english: "Hello", chinese: "你好", phonetic: null, pos: "INTJ" }],
          chunks: { base: [{ text: "The little bird flies", chinese: "错位片段" }] },
        },
      ],
    })
    const r = validateFillResult(raw, REQ).get("s1")!
    expect(r.chunks).toEqual([{ text: "The little bird flies.", order: 1, chinese: "小鸟飞。" }])
  })

  it("words 缺失或非法的句子不在返回里（保持 NULL 待重试）", () => {
    const raw = JSON.stringify({
      items: [
        { id: "s1", words: [], chunks: { base: [] } },
        { id: "other", words: [{ english: "x", chinese: null, phonetic: null, pos: "NOUN" }] },
      ],
    })
    expect(validateFillResult(raw, REQ).size).toBe(0)
  })

  it("words 里混入非法条目：剔除后仍有有效词则整句保留；音标半缺归 null", () => {
    const raw = JSON.stringify({
      items: [
        {
          id: "s1",
          words: [
            { english: "  ", chinese: null, phonetic: null, pos: "NOUN" },
            { english: "bird", chinese: "鸟", phonetic: null, pos: "名词" },
            { english: "sky", chinese: "天空", phonetic: { uk: "skaɪ", us: null }, pos: "NOUN" },
            { foo: 1 },
          ],
        },
      ],
    })
    const r = validateFillResult(raw, REQ).get("s1")!
    expect(r.words).toHaveLength(2)
    // 词性不在白名单 → 归 "X"（UD 未归类；FUNCTION_POS 含 X，词汇面板保守排除）
    expect(r.words[0].pos).toBe("X")
    // 音标只有 uk 没有 us → 整体归 null（库里对象形态不带 null 字段）
    expect(r.words[1].phonetic).toBeNull()
    expect(r.words[1].pos).toBe("NOUN")
  })
})

describe("assembleChunkDoc", () => {
  it("base 超过 6 段 → 整句兜底", () => {
    const base = Array.from({ length: 7 }, (_, i) => ({ text: `w${i}`, chinese: "" }))
    expect(assembleChunkDoc("w0 w1 w2 w3 w4 w5 w6", null, base, [])).toHaveLength(1)
  })

  it("base 少于 2 段 → 整句兜底", () => {
    expect(assembleChunkDoc("Hello world.", null, [{ text: "Hello world.", chinese: "" }], [])).toHaveLength(1)
  })

  it("combos 越界/整句重复被挡，order 连续续号，整句档始终垫底", () => {
    const doc = assembleChunkDoc(
      "I like it.",
      "我喜欢它。",
      [
        { text: "I like", chinese: "我喜欢" },
        { text: "it.", chinese: "它。" },
      ],
      [
        { text: "I like it.", chinese: "整句重复（模型不该输出，挡掉）" },
        { text: "nonsense combo", chinese: "不来自原句" },
        { text: "I like", chinese: "与 base 重复但合法" },
      ],
    )
    // 整句 combo 被挡；最后的 "I like it." 是系统自动补的整句档
    expect(doc.map((c) => c.text)).toEqual(["I like", "it.", "I like", "I like it."])
    expect(doc.map((c) => c.order)).toEqual([1, 2, 3, 4])
  })
})
