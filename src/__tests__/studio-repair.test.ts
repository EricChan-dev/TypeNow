import { describe, it, expect } from "vitest"
import {
  applyDictionaryFill,
  hasRepairable,
  mergeRepairResults,
  normalizeSentenceKey,
  normalizeWordKey,
  pickRepairIndexes,
  repairStats,
  REPAIR_BATCH_SIZE,
  REPAIR_MAX_SENTENCES,
  type RepairSentence,
} from "@/lib/studio-repair"

/**
 * 批量修复的纯逻辑。
 *
 * 这组用例守的是「AI 批量改内容不许改坏」这条底线：
 *   · 只填空、不覆盖已有值（人工改过的东西不能被批量操作洗掉）；
 *   · 中文/词表只在模型返回非空时才替换（空串是漏了，不是"该清空"）；
 *   · 取样范围与上限写死，防止一次误点把整课送进 LLM。
 */

function s(english: string, chinese = "中文", words: Partial<RepairSentence["words"][number]>[] = []): RepairSentence {
  return {
    english,
    chinese,
    difficulty: 1,
    words: words.map((w, i) => ({
      english: w.english ?? `w${i}`,
      chinese: w.chinese ?? "词",
      phonetic: w.phonetic ?? "",
      pos: w.pos ?? "",
    })),
  }
}

describe("normalizeSentenceKey", () => {
  it("大小写/标点/多空格不影响匹配", () => {
    expect(normalizeSentenceKey("Hello, world!")).toBe("hello world")
    expect(normalizeSentenceKey("  hello   World  ")).toBe("hello world")
  })

  it("撇号统一（导入数据里 '' 与 ’ 混用）", () => {
    expect(normalizeSentenceKey("Don’t stop")).toBe(normalizeSentenceKey("Don't stop"))
  })

  it("去掉零宽水印（历史数据里混过 U+200B..U+2064）", () => {
    expect(normalizeSentenceKey("beginning\u200c \u2061of")).toBe("beginning of")
  })
})

describe("normalizeWordKey", () => {
  it("保留连字符与撇号，去掉其它标点", () => {
    expect(normalizeWordKey("well-known")).toBe("well-known")
    expect(normalizeWordKey("don't,")).toBe("don't")
    expect(normalizeWordKey("(Book)")).toBe("book")
  })
})

describe("repairStats", () => {
  it("统计缺音标/词性与中文为空的句子", () => {
    const list = [
      s("This is fine.", "这句没问题", [{ english: "This", phonetic: "/ðɪs/", pos: "代词" }]),
      s("Two words.", "两个词", [
        { english: "Two", phonetic: "", pos: "数词" },
        { english: "words", phonetic: "/wɜːdz/", pos: "" },
      ]),
      s("Blank chinese.", ""),
    ]
    const st = repairStats(list)
    expect(st.sentences).toBe(3)
    expect(st.words).toBe(3)
    expect(st.missingPhonetic).toBe(1)
    expect(st.missingPos).toBe(1)
    expect(st.emptyChinese).toBe(1)
    // 第 2、3 句有缺口
    expect(st.sentencesWithGaps).toBe(2)
    expect(hasRepairable(st)).toBe(true)
  })
})

describe("applyDictionaryFill", () => {
  it("只填空，不覆盖已有音标/词性", () => {
    const list = [
      s("Book it.", "订下来", [
        { english: "Book", phonetic: "/bʊk/", pos: "名词" }, // 已有，不许改
        { english: "it", phonetic: "", pos: "" },
      ]),
    ]
    const out = applyDictionaryFill(list, {
      book: { phonetic: "/WRONG/", pos: "动词" },
      it: { phonetic: "/ɪt/", pos: "代词" },
    })
    expect(out.sentences[0].words[0].phonetic).toBe("/bʊk/")
    expect(out.sentences[0].words[0].pos).toBe("名词")
    expect(out.sentences[0].words[1].phonetic).toBe("/ɪt/")
    expect(out.sentences[0].words[1].pos).toBe("代词")
    expect(out.filledPhonetic).toBe(1)
    expect(out.filledPos).toBe(1)
    // 原数组不被修改（纯函数）
    expect(list[0].words[1].phonetic).toBe("")
  })

  it("词库没有的词原样保留", () => {
    const list = [s("Zzz.", "无", [{ english: "zzz", phonetic: "", pos: "" }])]
    const out = applyDictionaryFill(list, {})
    expect(out.sentences[0].words[0].phonetic).toBe("")
    expect(out.filledPhonetic).toBe(0)
  })
})

describe("pickRepairIndexes", () => {
  const list = [
    s("Complete sentence here.", "完整"), // 0 无缺口
    s("Short.", "短", [{ english: "Short", phonetic: "", pos: "" }]), // 1 缺词表
    s("No chinese at all.", ""), // 2 中文空
    s("", "没英文"), // 3 没有英文：任何范围都不该选它
  ]

  it("gaps：只挑有缺口的句子，且跳过没有英文的", () => {
    const { indexes, remaining } = pickRepairIndexes(list, "gaps")
    expect(indexes).toEqual([1, 2])
    expect(remaining).toBe(0)
  })

  it("issues：复用审校台的判定（1 词的短句算黄，中文空算红）", () => {
    // 下标 1 是 "Short."（1 词，少于 3 词 → warn），下标 2 中文为空 → bad
    expect(pickRepairIndexes(list, "issues").indexes).toEqual([1, 2])
  })

  it("all：所有有英文的句子", () => {
    expect(pickRepairIndexes(list, "all").indexes).toEqual([0, 1, 2])
  })

  it("上限截断并报出剩余数量", () => {
    const many = Array.from({ length: REPAIR_MAX_SENTENCES + 5 }, (_, i) => s(`Sentence number ${i} here.`, `第 ${i} 句`))
    const { indexes, remaining } = pickRepairIndexes(many, "all")
    expect(indexes).toHaveLength(REPAIR_MAX_SENTENCES)
    expect(remaining).toBe(5)
  })

  it("每批调用句数是设计稿的量级（10 句/次）", () => {
    expect(REPAIR_BATCH_SIZE).toBe(10)
  })
})

describe("mergeRepairResults", () => {
  const base = [s("First sentence.", "第一句"), s("Second sentence.", "第二句")]

  it("中文非空才覆盖，空串当成模型漏了", () => {
    const out = mergeRepairResults(base, [{ index: 0, chinese: "" }])
    expect(out.sentences[0].chinese).toBe("第一句")
    expect(out.changed).toBe(0)
  })

  it("正常覆盖中文与词表，并保留原词性/音标", () => {
    const out = mergeRepairResults(base, [
      {
        index: 1,
        chinese: "改过的第二句",
        words: [{ english: "Second", chinese: "第二", phonetic: "/ˈsekənd/", pos: "" }],
      },
    ])
    expect(out.sentences[1].chinese).toBe("改过的第二句")
    expect(out.sentences[1].words[0].phonetic).toBe("/ˈsekənd/")
    expect(out.changed).toBe(1)
  })

  it("越界 index 被忽略（模型乱报也不许改错句）", () => {
    const out = mergeRepairResults(base, [{ index: 99, chinese: "越界" }])
    expect(out.changed).toBe(0)
    expect(out.sentences[1].chinese).toBe("第二句")
  })
})
