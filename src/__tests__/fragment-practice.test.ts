import { describe, expect, it } from "vitest"

import {
  extractCoreWords,
  filterPersonNameOnlyFragments,
  fragmentsForSentence,
  linearizeChunks,
  mergedFragmentGroups,
  personNameTokensFromWords,
} from "@/lib/fragment-practice"
import type { Sentence, Word } from "@/types"

/**
 * 库里真实的层级累积型 chunks（取真实样例，非构造）。
 *
 * 注意这一条**在 `are` 上有缺口** —— 数组里没有任何片段覆盖 `are`，
 * 所以它是「铺不满」的反例，见下面 `铺不满` 那个用例。它在真实库里
 * 正是 DP 覆盖率只有 83.7% 的那 16.3%。
 */
const CUMULATIVE_GAP = [
  { order: 1, text: "Our relationships", chinese: "我们的关系" },
  { order: 2, text: "with others", chinese: "与他人" },
  { order: 3, text: "Our relationships with others", chinese: "我们与他人的关系" },
  { order: 4, text: "the single most important factor", chinese: "最重要的因素" },
  { order: 5, text: "in our well-being", chinese: "在我们的幸福中" },
  {
    order: 6,
    text: "the single most important factor in our well-being",
    chinese: "我们幸福中最重要的因素",
  },
  {
    order: 7,
    text: "Our relationships with others are the single most important factor in our well-being.",
    chinese: "完整句",
  },
]

const GAP_SENTENCE =
  "Our relationships with others are the single most important factor in our well-being."

/**
 * 库里真实可精确铺满的样例（`scripts/tmp-db-tile4.mjs` 导出）。
 * chunks 是累积型且**顺序量乱**：`order` 3 的 `They stopped talking`
 * 排在 `order` 2 的从句之后 —— 只能用忽略顺序的 DP 铺满。
 */
const REAL_TILE = {
  english: "They stopped talking when the teacher entered the classroom suddenly.",
  chunks: [
    { order: 1, text: "when the teacher entered the classroom", chinese: "当老师走进教室时" },
    { order: 2, text: "when the teacher entered the classroom suddenly", chinese: "当老师突然走进教室时" },
    { order: 3, text: "They stopped talking", chinese: "他们停止了说话" },
  ],
}

/** 另一条真实样例，三段且 order 完全乱序。 */
const REAL_TILE_3 = {
  english: "I would like to request a quotation for your standard packaging service.",
  chunks: [
    { order: 3, text: "for your standard packaging service", chinese: "关于贵公司的标准包装服务" },
    { order: 1, text: "I would like to request", chinese: "我想请求" },
    { order: 2, text: "a quotation", chinese: "一份报价" },
  ],
}

describe("linearizeChunks — 层级累积型 chunks 的线性化", () => {
  it("把乱序的累积数组裁成不重叠、能铺满的片段", () => {
    const got = linearizeChunks(REAL_TILE.chunks, REAL_TILE.english)
    expect(got).not.toBeNull()
    expect(got!.length).toBe(2)
    // 按数组顺序贪心会是 1 段（从句排在主句前），DP 必须能跨顺序拼回来
    expect(got!.map((f) => f.text)).toEqual([
      "They stopped talking",
      "when the teacher entered the classroom suddenly",
    ])
  })

  it("三段乱序样例按 order 升序输出，拼回来等于原句", () => {
    const got = linearizeChunks(REAL_TILE_3.chunks, REAL_TILE_3.english)!
    expect(got.map((f) => f.text)).toEqual([
      "I would like to request",
      "a quotation",
      "for your standard packaging service",
    ])
    expect(got.map((f) => f.text).join(" ")).toBe(REAL_TILE_3.english.replace(/\.$/, ""))
  })

  it("带中文翻译逐段透传", () => {
    const got = linearizeChunks(REAL_TILE_3.chunks, REAL_TILE_3.english)!
    expect(got.map((f) => f.meaning)).toEqual([
      "我想请求",
      "一份报价",
      "关于贵公司的标准包装服务",
    ])
  })

 it("component 硬编码为 chunk", () => {
    const got = linearizeChunks(REAL_TILE_3.chunks, REAL_TILE_3.english)!
    for (const f of got) expect(f.component).toBe("chunk")
  })

  it("接受 JSON 字符串形式（列可能是 TEXT）", () => {
    const got = linearizeChunks(JSON.stringify(REAL_TILE_3.chunks), REAL_TILE_3.english)
    expect(got).not.toBeNull()
    expect(got!.length).toBe(3)
  })

  it("null / 空数组 / 非数组 / 坏 JSON 都返回 null", () => {
    expect(linearizeChunks(null, REAL_TILE.english)).toBeNull()
    expect(linearizeChunks([], REAL_TILE.english)).toBeNull()
    expect(linearizeChunks("not json", REAL_TILE.english)).toBeNull()
    expect(linearizeChunks({ a: 1 }, REAL_TILE.english)).toBeNull()
  })

  it("原句为空返回 null", () => {
    expect(linearizeChunks(REAL_TILE.chunks, "")).toBeNull()
  })

  it("`are` 没有片段覆盖时跳过这个虚词，仍然能拆（不再整句退化）", () => {
    const got = linearizeChunks(CUMULATIVE_GAP, GAP_SENTENCE)!
    expect(got.map((f) => f.text)).toEqual([
      "Our relationships with others",
      "the single most important factor in our well-being",
    ])
    // 两段之间就是被跳过的 `are`
    expect(got[0].end).toBe(4)
    expect(got[1].start).toBe(5)
  })

  it("铺不满（数据有缺口）返回 null —— 实测样例 `Daddy's number?`", () => {
    expect(
      linearizeChunks(
        [{ order: 1, text: "Daddy's number?", chinese: "爸爸的号码？" }],
        "Do you remember Daddy's number ?",
      ),
    ).toBeNull()
  })

 it("只有一个片段且等于整句 → null（跳过条件）", () => {
    expect(linearizeChunks([{ order: 1, text: GAP_SENTENCE, chinese: "整句" }], GAP_SENTENCE)).toBeNull()
  })

  it("忽略数组顺序，只要能铺满就能线性化（DP 而非贪心）", () => {
    // 故意把原子片段放在长片段之后，且整体倒序
    const scrambled = [
      { order: 9, text: "and the second half", chinese: "后半" },
      { order: 8, text: "the first half and the second half", chinese: "整句" },
      { order: 7, text: "the first half", chinese: "前半" },
    ]
    const got = linearizeChunks(scrambled, "the first half and the second half")
    expect(got).not.toBeNull()
    expect(got!.map((f) => f.text)).toEqual(["the first half", "and the second half"])
  })

  it("同层级候选里取片段数最少的分解（少过几关）", () => {
    const chunks = [
      { order: 1, text: "a b c d", chinese: "整" },
      { order: 2, text: "a b", chinese: "前" },
      { order: 3, text: "c d", chinese: "后" },
    ]
    const got = linearizeChunks(chunks, "a b c d")!
    expect(got.map((f) => f.text)).toEqual(["a b", "c d"])
  })

  it("整句候选被排除后，两段大短语胜过四段原子片段", () => {
    const chunks = [
      { order: 1, text: "What did Jenny do last Sunday ?", chinese: "整句" },
      { order: 2, text: "What did", chinese: "什么" },
      { order: 3, text: "Jenny", chinese: "珍妮" },
      { order: 4, text: "do", chinese: "做" },
      { order: 5, text: "last Sunday ?", chinese: "上周日" },
      { order: 6, text: "What did Jenny", chinese: "珍妮做了什么" },
      { order: 7, text: "Jenny do", chinese: "珍妮做" },
      { order: 8, text: "do last Sunday ?", chinese: "上周日做" },
    ]
    const got = linearizeChunks(chunks, "What did Jenny do last Sunday?")!
    expect(got.map((f) => f.text)).toEqual(["What did Jenny", "do last Sunday ?"])
  })

  it("纯虚词的候选不单独成段（`is` 被跳过而不是练一遍）", () => {
    const chunks = [
      { order: 1, text: "Li Wei", chinese: "李伟" },
      { order: 2, text: "is", chinese: "是" },
      { order: 3, text: "my friend", chinese: "我的朋友" },
    ]
    const got = linearizeChunks(chunks, "Li Wei is my friend")!
    expect(got.map((f) => f.text)).toEqual(["Li Wei", "my friend"])
    expect(got.map((f) => f.text)).not.toContain("is")
  })

  it("实词一个都不能漏 —— 有实词没被覆盖时返回 null", () => {
    // 三段的中间夹一个没有任何候选覆盖的实词 `banana`
    const chunks = [
      { order: 1, text: "I eat", chinese: "我吃" },
      { order: 2, text: "every day", chinese: "每天" },
    ]
    expect(linearizeChunks(chunks, "I eat a banana every day")).toBeNull()
  })

  it("同长度候选里 order 小者胜出", () => {
    const chunks = [
      { order: 5, text: "a b", chinese: "后号" },
      { order: 2, text: "a b", chinese: "先号" },
      { order: 9, text: "c d", chinese: "尾" },
    ]
    const got = linearizeChunks(chunks, "a b c d")!
    expect(got[0].meaning).toBe("先号")
  })

  it("丢弃 text 为空的候选", () => {
    const chunks = [
      { order: 1, text: "a b", chinese: "前" },
      { order: 2, text: "", chinese: "空" },
      { order: 3, text: "c d", chinese: "后" },
    ]
    const got = linearizeChunks(chunks, "a b c d")!
    expect(got.map((f) => f.text)).toEqual(["a b", "c d"])
  })

  it("容错弯引号与标点差异", () => {
    const chunks = [
      { order: 1, text: "It\u2019s fine", chinese: "前" },
      { order: 2, text: "don't worry", chinese: "后" },
    ]
    const got = linearizeChunks(chunks, '" It\'s fine , don\'t worry !"')
    expect(got).not.toBeNull()
    expect(got!.length).toBe(2)
  })

  it("missing meaning 退化成空串，不产生 undefined 文案", () => {
    const chunks = [
      { order: 1, text: "a b", chinese: "前" },
      { order: 2, text: "c d", chinese: "" },
    ]
    const got = linearizeChunks(chunks, "a b c d")!
    expect(got[1].meaning).toBe("")
  })

  it("纯数字片段被剔除", () => {
    const chunks = [
      { order: 1, text: "a b", chinese: "前" },
      { order: 2, text: "123", chinese: "数字" },
      { order: 3, text: "c d", chinese: "后" },
    ]
    const got = linearizeChunks(chunks, "a b 123 c d")!
    expect(got.map((f) => f.text)).toEqual(["a b", "c d"])
  })

 it("全部被过滤时回退原始片段（兜底）", () => {
    const chunks = [
      { order: 1, text: "12", chinese: "数一" },
      { order: 2, text: "34", chinese: "数二" },
    ]
    const got = linearizeChunks(chunks, "12 34")!
    expect(got.map((f) => f.text)).toEqual(["12", "34"])
  })
})

describe("filterPersonNameOnlyFragments", () => {
  const frags = [
    { text: "Sophie Dupont", meaning: "人名", component: "chunk" },
    { text: "Miss Sophie", meaning: "称呼", component: "chunk" },
  ]

  it("token 全是人名 → 整段剔除", () => {
    const got = filterPersonNameOnlyFragments(frags, new Set(["sophie", "dupont"]))
    expect(got.map((f) => f.text)).toEqual(["Miss Sophie"])
  })

  it("所有格剥除后命中同样剔除", () => {
    const got = filterPersonNameOnlyFragments(
      [{ text: "Sophie's", meaning: "", component: "chunk" }],
      new Set(["sophie"]),
    )
    expect(got).toEqual([])
  })

  it("空人名集不做任何过滤（我们没有 NER，常态）", () => {
    expect(filterPersonNameOnlyFragments(frags, new Set())).toEqual(frags)
  })
})

describe("personNameTokensFromWords — 当前数据下为空集", () => {
  it("中文词性不命中 person_name/name", () => {
    const words: Word[] = [
      { english: "Sophie", chinese: "索菲", phonetic: null, pos: "名词" },
      { english: "Dupont", chinese: "杜邦", phonetic: null, pos: "代词" },
    ]
    expect(personNameTokensFromWords(words).size).toBe(0)
  })

  it("英文 NER 词性命中时建立 token（含所有格）", () => {
    const words: Word[] = [
      { english: "Jeremy Short's", chinese: "杰瑞米", phonetic: null, pos: "person_name" },
    ]
    const set = personNameTokensFromWords(words)
    expect(set.has("jeremy")).toBe(true)
  })

  it("null/undefined 安全", () => {
    expect(personNameTokensFromWords(null).size).toBe(0)
    expect(personNameTokensFromWords(undefined).size).toBe(0)
  })
})

describe("extractCoreWords", () => {
  it("单个词直接返回", () => {
    expect(extractCoreWords("plants")).toEqual(["plants"])
  })

  it("虚词被过滤，实义词倒序返回（名词在后优先配图）", () => {
    expect(extractCoreWords("water the plants")).toEqual(["plants", "water"])
  })

  it("实义词超过 4 个返回 null", () => {
    expect(extractCoreWords("alpha beta gamma delta epsilon")).toBeNull()
  })

  it("全是虚词返回 null", () => {
    expect(extractCoreWords("the a of to")).toBeNull()
  })

  it("空输入返回 null", () => {
    expect(extractCoreWords("")).toBeNull()
    expect(extractCoreWords("   ")).toBeNull()
    expect(extractCoreWords("...")).toBeNull()
  })

  it("去重后返回", () => {
    expect(extractCoreWords("plants plants")).toEqual(["plants"])
  })
})

describe("fragmentsForSentence — Sentence 封装", () => {
  const base: Sentence = {
    id: "s1",
    chinese: "中文",
    english: REAL_TILE.english,
    words_count: 11,
    category: "c",
    difficulty: 1,
    tags: [],
  }

  it("null 句子返回 null", () => {
    expect(fragmentsForSentence(null)).toBeNull()
  })

  it("无 chunks 返回 null", () => {
    expect(fragmentsForSentence(base)).toBeNull()
  })

  it("有 chunks 时走线性化", () => {
    const got = fragmentsForSentence({ ...base, chunks: REAL_TILE.chunks })
    expect(got).not.toBeNull()
    expect(got!.length).toBe(2)
    expect(got!.map((f) => f.text)).toEqual([
      "They stopped talking",
      "when the teacher entered the classroom suddenly",
    ])
  })

  it("chunks 铺不满时跳过虚词照样能拆（不再整句退化）", () => {
    const got = fragmentsForSentence({
      ...base,
      english: GAP_SENTENCE,
      chunks: CUMULATIVE_GAP,
    })
    expect(got).not.toBeNull()
    expect(got!.map((f) => f.text)).toEqual([
      "Our relationships with others",
      "the single most important factor in our well-being",
    ])
  })
})

describe("mergedFragmentGroups — 相邻 3 段合并档", () => {
  const frags = (texts: string[], meanings?: string[]) =>
    texts.map((text, i) => ({
      text,
      meaning: meanings?.[i] ?? "",
      component: "chunk",
    }))

  it("少于 4 段（1/2/3 段）返回 null —— 只有一组时拼接即整句，与整句档重复", () => {
    expect(mergedFragmentGroups([])).toBeNull()
    expect(mergedFragmentGroups(frags(["a"]))).toBeNull()
    expect(mergedFragmentGroups(frags(["a", "b"]))).toBeNull()
    expect(mergedFragmentGroups(frags(["a", "b", "c"]))).toBeNull()
  })

  it("4 段 → [f1f2f3, f4]（余数并入最后一组）", () => {
    const got = mergedFragmentGroups(frags(["a", "b", "c", "d"]))!
    expect(got.map((f) => f.text)).toEqual(["a b c", "d"])
  })

  it("5 段 → [f1f2f3, f4f5]", () => {
    const got = mergedFragmentGroups(frags(["a", "b", "c", "d", "e"]))!
    expect(got.map((f) => f.text)).toEqual(["a b c", "d e"])
  })

  it("6 段 → 两组恰好各 3 段", () => {
    const got = mergedFragmentGroups(frags(["a", "b", "c", "d", "e", "f"]))!
    expect(got.map((f) => f.text)).toEqual(["a b c", "d e f"])
  })

  it("7 段 → [3, 3, 1]", () => {
    const got = mergedFragmentGroups(frags(["a", "b", "c", "d", "e", "f", "g"]))!
    expect(got.map((f) => f.text)).toEqual(["a b c", "d e f", "g"])
  })

  it("meaning 用「；」连接，空翻译被跳过；component 仍为 chunk", () => {
    const got = mergedFragmentGroups(
      frags(["a", "b", "c", "d"], ["甲", "", "丙", "丁"]),
    )!
    expect(got).toEqual([
      { text: "a b c", meaning: "甲；丙", component: "chunk" },
      { text: "d", meaning: "丁", component: "chunk" },
    ])
  })

  it("全部 meaning 为空 → meaning 为空串（不产生 undefined 文案）", () => {
    const got = mergedFragmentGroups(frags(["a", "b", "c", "d"]))!
    expect(got.every((f) => f.meaning === "")).toBe(true)
  })

  it("自定义 groupSize=2：5 段 → [f1f2, f3f4, f5]", () => {
    const got = mergedFragmentGroups(frags(["a", "b", "c", "d", "e"]), 2)!
    expect(got.map((f) => f.text)).toEqual(["a b", "c d", "e"])
  })

  it("不改动入参（纯函数）", () => {
    const input = frags(["a", "b", "c", "d"])
    const snapshot = input.map((f) => ({ ...f }))
    mergedFragmentGroups(input)
    expect(input).toEqual(snapshot)
  })

  it("带下标的片段遇到断口（中间跳了词）另起一组，不拼出原句里没有的文本", () => {
    const withPos = [
      { text: "I get up", meaning: "我起床", component: "chunk", start: 0, end: 3 },
      // 3→4 之间跳过了 `early`
      { text: "at six", meaning: "六点", component: "chunk", start: 4, end: 6 },
      { text: "in the morning", meaning: "早上", component: "chunk", start: 6, end: 9 },
      { text: "every day", meaning: "每天", component: "chunk", start: 9, end: 11 },
    ]
    const got = mergedFragmentGroups(withPos)!
    // 3→5 之间跳过了 `early`，所以「I get up」单独成组，后面三段落一组
    expect(got.map((g) => g.text)).toEqual(["I get up", "at six in the morning every day"])
  })

  it("与 linearizeChunks 串起来：4 段线性化结果能生成合并档", () => {
    const linear = linearizeChunks(
      [
        { order: 1, text: "I would like to request", chinese: "我想请求" },
        { order: 2, text: "a quotation", chinese: "一份报价" },
        { order: 3, text: "for your standard packaging service", chinese: "关于贵公司的标准包装服务" },
        { order: 4, text: "as soon as possible", chinese: "尽快" },
      ],
      "I would like to request a quotation for your standard packaging service as soon as possible.",
    )!
    expect(linear.map((f) => f.text)).toEqual([
      "I would like to request",
      "a quotation",
      "for your standard packaging service",
      "as soon as possible",
    ])
    const merged = mergedFragmentGroups(linear)!
    expect(merged.map((f) => f.text)).toEqual([
      "I would like to request a quotation for your standard packaging service",
      "as soon as possible",
    ])
    expect(merged.map((f) => f.meaning)).toEqual([
      "我想请求；一份报价；关于贵公司的标准包装服务",
      "尽快",
    ])
  })
})

describe("整段都是预设只读槽的片段会被剔除", () => {
  /**
   * 线上实测：15,970 个片段里有 195 个整段都是人名（`Li Wei.`、`, Lingling`、
   * `Kangkang :`）。这种片段用户既打不了字也提交不了，显示出来只会卡一下。
   * 现在在建片段时直接剔掉；`namePreset` 关掉时人名要自己敲，就不能剔。
   */
  const sentence = {
    id: "s1",
    english: "Li Wei is my friend",
    chinese: "李伟是我的朋友",
    chunks: [
      { text: "Li Wei", order: 1 },
      { text: "is", order: 2 },
      { text: "my friend", order: 3 },
    ],
    words: [
      { english: "Li Wei", pos: "人名" },
      { english: "is", pos: "动词" },
      { english: "my", pos: "代词" },
      { english: "friend", pos: "名词" },
    ],
  } as never

  it("人名预设开着：只剩「my friend」一段可用 → 退化整句听写（返回 null）", () => {
    const frags = fragmentsForSentence(sentence, { namePreset: true })
    expect(frags).toBeNull()
  })

  it("人名预设关掉：人名要自己敲，片段保留", () => {
    const frags = fragmentsForSentence(sentence, { namePreset: false })
    expect(frags).not.toBeNull()
    expect(frags!.map((f) => f.text)).toContain("Li Wei")
  })
})

/**
 * 切点均衡（2026-11 用户反馈）。
 *
 * 原话：「拆句重组打开后……第三句不应该是 it is not important for me 吗」。
 * 用户实际看到的是把 `It is` 单独切出来、后面接一大坨 `not important for me`。
 *
 * 根因不在数据：这句的 chunks 里同时存在 `It is not important` 和 `not important for me`
 * 两种合并块，于是「2 词 + 4 词」和「4 词 + 2 词」两种切法的 token 代价**完全相同**，
 * 由遍历顺序（chunk 序号小的优先 = 原子片段优先）裁决 —— 系统性地切出
 * 「小头 + 大尾」，最难看的时候是一个 `you` 单独成一关。
 *
 * 修法：代价相同时再比「最长那一段的字符数」，越小越好（打字负担按字符算）。
 * 下面两条用库里的真实 chunks 锁住结果。
 */
describe("linearizeChunks — 代价相同时按字符数均衡切点", () => {
  /** 真实数据（星荣·第1课 #93）。 */
  const REAL_IT_IS = {
    english: "It is not important for me",
    chunks: [
      { order: 0, text: "It is" },
      { order: 1, text: "not important" },
      { order: 2, text: "for me" },
      { order: 3, text: "It is not important" },
      { order: 4, text: "not important for me" },
      { order: 5, text: "It is not important for me" },
    ],
  }

  /** 真实数据（星荣·第四课 #25）：旧算法把它切成 `you` / `don't like to do it`。 */
  const REAL_YOU = {
    english: "you don't like to do it",
    chunks: [
      { order: 1, text: "you" },
      { order: 2, text: "don't like" },
      { order: 3, text: "to do it" },
      { order: 4, text: "you don't like" },
      { order: 5, text: "don't like to do it" },
      { order: 6, text: "you don't like to do it" },
    ],
  }

  it("It is not important for me → 切成「It is not important」/「for me」", () => {
    const got = linearizeChunks(REAL_IT_IS.chunks, REAL_IT_IS.english)!
    expect(got.map((f) => f.text)).toEqual(["It is not important", "for me"])
  })

  it("不会再把单个 you 切成一整关", () => {
    const got = linearizeChunks(REAL_YOU.chunks, REAL_YOU.english)!
    expect(got.map((f) => f.text)).toEqual(["you don't like", "to do it"])
    // 保守不变量：任何一段都不该只有一个词（这句有更好的切法时）
    for (const f of got) expect(f.text.trim().split(/\s+/).length).toBeGreaterThan(1)
  })

  it("最长段的字符数不超过「原子优先」那种切法（均衡判据生效）", () => {
    const got = linearizeChunks(REAL_IT_IS.chunks, REAL_IT_IS.english)!
    const maxChars = Math.max(...got.map((f) => f.text.length))
    // 旧切法 `not important for me` 是 20 字符；新切法最长 18（`It is not important`）
    expect(maxChars).toBeLessThan(20)
  })
})
