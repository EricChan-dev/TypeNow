import { describe, it, expect } from "vitest"
import {
  applyMerge,
  applySplit,
  isFragment,
  isLongSentence,
  MERGE_MAX_WORDS,
  planMerges,
  planSplits,
  SPLIT_LONGER_THAN,
  SPLIT_MIN_PART_WORDS,
  splitEnglish,
} from "@/lib/studio-split"
import type { RepairSentence } from "@/lib/studio-repair"

/**
 * 拆句 / 合并句的规则。
 *
 * 这组用例守三条底线，任一条破了用户就会看到"改坏的课"：
 *   1. 拆出来的每一段都得能独立练（≥3 词、有句末标点、首字母大写）；
 *   2. 只合并**没有句末标点的碎片**（`Yes, I do.` 是完整答句，不许合）；
 *   3. 中文与词表跟着句子走 —— 拆开后中文留在第一段、词表按顺序对齐，
 *      不许把词挂到错的句子上。
 */

const s = (english: string, chinese = "中文", words: RepairSentence["words"] = []): RepairSentence => ({
  english,
  chinese,
  difficulty: 1,
  words,
})

const long = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ")

describe("isLongSentence", () => {
  it("以发布关卡的上限（25 词）为界", () => {
    expect(isLongSentence(s(long(SPLIT_LONGER_THAN)))).toBe(false)
    expect(isLongSentence(s(long(SPLIT_LONGER_THAN + 1)))).toBe(true)
  })
})

describe("splitEnglish", () => {
  it("分号处拆开，前半换成句号、后半首字母大写", () => {
    const parts = splitEnglish(
      "The library closes at nine on weekdays; students must leave the reading room before then because the lights are turned off automatically at closing time every single evening.",
    )
    expect(parts).not.toBeNull()
    expect(parts!.length).toBe(2)
    expect(parts![0].endsWith(".")).toBe(true)
    expect(parts![0]).not.toContain(";")
    expect(parts![1][0]).toBe(parts![1][0].toUpperCase())
  })

  it("逗号 + 并列连词处拆开（最自然的断点）", () => {
    const parts = splitEnglish(
      "I went to the supermarket near my house yesterday afternoon, and I bought some milk, bread, eggs and a lot of fresh vegetables for the whole week.",
    )
    expect(parts).not.toBeNull()
    expect(parts!.length).toBeGreaterThanOrEqual(2)
    expect(parts![1].toLowerCase().startsWith("and ")).toBe(true)
  })

  it("没有可切位置时返回 null（宁可留着，也不切出病句）", () => {
    expect(splitEnglish(long(40))).toBeNull()
    // 只有普通逗号（后面不是并列连词）且没有从句分隔符 → 不切
    expect(
      splitEnglish(
        "This is a very long sentence with many many words inside it, unfortunately the comma here is followed by an adverb instead of a conjunction so we keep the whole thing together and leave the decision to the editor.",
      ),
    ).toBeNull()
  })

  it("每段都不少于 3 词（切出碎片比不切更糟）", () => {
    const parts = splitEnglish(
      "Although it was raining very hard all afternoon and the roads were extremely slippery, and we still decided to walk to the station together with our umbrellas and boots.",
    )
    expect(parts).not.toBeNull()
    for (const p of parts!) {
      expect(p.trim().split(/\s+/).length).toBeGreaterThanOrEqual(SPLIT_MIN_PART_WORDS)
    }
  })

  it("短句不动（没有资格被拆）", () => {
    expect(splitEnglish("The library closes at nine.")).toBeNull()
  })
})

describe("isFragment / planMerges", () => {
  it("没有句末标点才算碎片", () => {
    expect(isFragment(s("I went to the"))).toBe(true)
    expect(isFragment(s("I went to the store."))).toBe(false)
    // 完整的口语答句：短但有句号，不算碎片
    expect(isFragment(s("Yes, I do."))).toBe(false)
  })

  it("碎片与下一句配对，同一句只参与一次", () => {
    const list = [
      s("I went to the", "我去了"),
      s("store yesterday.", "商店。"),
      s("It was closed.", "关门了。"),
    ]
    const plans = planMerges(list)
    expect(plans).toHaveLength(1)
    expect(plans[0].from).toBe(0)
    expect(plans[0].to).toBe(1)
    expect(plans[0].english).toBe("I went to the store yesterday.")
  })

  it("合并后不允许超过上限词数", () => {
    const list = [s("I went to the"), s(long(MERGE_MAX_WORDS))]
    expect(planMerges(list)).toHaveLength(0)
  })

  it("连续两句都是碎片时，第二轮才配对（不三句粘一起）", () => {
    const list = [s("And then"), s("we went"), s("home at last.")]
    const plans = planMerges(list)
    // 0+1 配对后跳过 1，2 单独保留（1 已经是完整句）
    expect(plans.map((p) => [p.from, p.to])).toEqual([[0, 1]])
  })
})

describe("applySplit", () => {
  const words = [
    { english: "The", chinese: "这", phonetic: "/ðə/", pos: "冠词" },
    { english: "library", chinese: "图书馆", phonetic: "/ˈlaɪbrəri/", pos: "名词" },
    { english: "closes", chinese: "关门", phonetic: "/ˈkləʊzɪz/", pos: "动词" },
    { english: "students", chinese: "学生", phonetic: "/ˈstjuːdnts/", pos: "名词" },
    { english: "must", chinese: "必须", phonetic: "/mʌst/", pos: "助动词" },
    { english: "leave", chinese: "离开", phonetic: "/liːv/", pos: "动词" },
  ]
  const list = [
    s(
      "The library closes at nine on weekdays; students must leave the reading room before the lights are turned off automatically at closing time every single day.",
      "图书馆工作日九点关门；学生必须在关灯前离开。",
      words,
    ),
  ]

  it("拆开后中文留在第一段，其余留空（交给 AI 补齐）", () => {
    const plans = planSplits(list)
    expect(plans).toHaveLength(1)
    const out = applySplit(list, plans)
    expect(out.sentences.length).toBeGreaterThan(1)
    expect(out.sentences[0].chinese).toBe(list[0].chinese)
    expect(out.sentences[1].chinese).toBe("")
    expect(out.emptyChinese).toBeGreaterThan(0)
  })

  it("词表按顺序跟随各自句子，不重复挂", () => {
    const out = applySplit(list, planSplits(list))
    const first = out.sentences[0].words.map((w) => w.english)
    const rest = out.sentences.slice(1).flatMap((x) => x.words.map((w) => w.english))
    expect(first).toContain("library")
    // 同一句的词不会被第一段和第二段同时持有
    const all = [...first, ...rest]
    expect(new Set(all).size).toBe(all.length)
  })

  it("没有计划时原样返回", () => {
    const out = applySplit(list, [])
    expect(out.changed).toBe(0)
    expect(out.sentences).toEqual(list)
  })
})

describe("applyMerge", () => {
  it("英文空一格相连、中文直接相连、词表拼接", () => {
    const wordsA = [{ english: "I", chinese: "我", phonetic: "/aɪ/", pos: "代词" }]
    const wordsB = [{ english: "store", chinese: "商店", phonetic: "/stɔː/", pos: "名词" }]
    const list = [s("I went to the", "我去了", wordsA), s("store.", "商店。", wordsB)]
    const out = applyMerge(list, planMerges(list))
    expect(out.changed).toBe(1)
    expect(out.sentences).toHaveLength(1)
    expect(out.sentences[0].english).toBe("I went to the store.")
    expect(out.sentences[0].chinese).toBe("我去了商店。")
    expect(out.sentences[0].words).toHaveLength(2)
  })

  it("难度取两者较高", () => {
    const list = [{ ...s("And then", "然后"), difficulty: 1 }, { ...s("we left.", "我们走了。"), difficulty: 3 }]
    const out = applyMerge(list, planMerges(list))
    expect(out.sentences[0].difficulty).toBe(3)
  })

  it("没有计划时原样返回", () => {
    const list = [s("Complete one."), s("Complete two.")]
    const out = applyMerge(list, [])
    expect(out.changed).toBe(0)
    expect(out.sentences).toEqual(list)
  })
})
