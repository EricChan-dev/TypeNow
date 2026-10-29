import { describe, expect, it } from "vitest"
import { PHONEME_GROUPS } from "@/lib/phonetics"
import { phonemeFor, splitPhonetic } from "@/lib/phonetic-split"

/** 只挑音素，方便断言顺序 */
function ipas(text: string) {
  return splitPhonetic(text)
    .filter((t) => t.kind === "phoneme")
    .map((t) => t.ipa)
}

describe("splitPhonetic 切分", () => {
  it("单词逐音节切成单音素", () => {
    expect(ipas("ɡʊd")).toEqual(["g", "ʊ", "d"])
    expect(splitPhonetic("ɡʊd").every((t) => t.kind === "phoneme")).toBe(true)
  })

  it("保留原字形：U+0261 ɡ 不写成 ASCII g", () => {
    const raw = splitPhonetic("ɡʊd").map((t) => t.raw)
    expect(raw).toEqual(["ɡ", "ʊ", "d"])
    // 归一后的 ipa 才用音标表里的写法
    expect(ipas("ɡʊd")[0]).toBe("g")
  })

  it("最长匹配优先：双字符音标不被拆成两半", () => {
    expect(ipas("iː")).toEqual(["iː"])
    expect(ipas("eɪ")).toEqual(["eɪ"])
    expect(ipas("tʃɜːtʃ")).toEqual(["tʃ", "ɜː", "tʃ"])
    expect(ipas("dʒʌdʒ")).toEqual(["dʒ", "ʌ", "dʒ"])
  })

  it("重音符号单独成 token，不参与发音", () => {
    const tokens = splitPhonetic("ˈɪntə")
    expect(tokens[0]).toEqual({ kind: "stress", raw: "ˈ" })
    expect(ipas("ˈɪntə")).toEqual(["ɪ", "n", "t", "ə"])
  })

  it("带斜杠/方括号的音标保留括注，供调用方决定是否显示", () => {
    const tokens = splitPhonetic("/kæt/")
    expect(tokens[0]).toEqual({ kind: "break", raw: "/" })
    expect(tokens[tokens.length - 1]).toEqual({ kind: "break", raw: "/" })
    expect(ipas("/kæt/")).toEqual(["k", "æ", "t"])
  })

  it("未知符号如实标成 unknown，不硬塞成某个音", () => {
    const tokens = splitPhonetic("ɚ")
    expect(tokens).toEqual([{ kind: "unknown", raw: "ɚ" }])
  })

  it("空输入返回空数组", () => {
    expect(splitPhonetic("")).toEqual([])
    expect(splitPhonetic(null)).toEqual([])
    expect(splitPhonetic("   ")).toEqual([])
  })

  it("48 个音标逐个都能单独切出来（新增音标时这条会先炸）", () => {
    for (const group of PHONEME_GROUPS) {
      for (const item of group.items) {
        expect(ipas(item.ipa), `${item.ipa} 应切成单个音素`).toEqual([item.ipa])
      }
    }
  })
})

describe("phonemeFor 取音素数据", () => {
  it("按音标取到名字与例词", () => {
    const p = phonemeFor("iː")
    expect(p?.name).toBeTruthy()
    expect(p?.examples.length ?? 0).toBeGreaterThan(0)
  })

  it("ɡ 与 g 视为同一个音素", () => {
    expect(phonemeFor("ɡ")?.ipa).toBe("g")
    expect(phonemeFor("g")?.ipa).toBe("g")
  })

  it("不存在的音标返回 null", () => {
    expect(phonemeFor("ɚ")).toBeNull()
    expect(phonemeFor("")).toBeNull()
  })

  it("每个可点音素都有例词可播（否则点了没声音）", () => {
    for (const group of PHONEME_GROUPS) {
      for (const item of group.items) {
        const p = phonemeFor(item.ipa)
        expect(p?.examples?.[0]?.word, `${item.ipa} 缺例词`).toBeTruthy()
      }
    }
  })
})
