import { describe, expect, it } from "vitest"
import { ecdictSize, lookupEcdict } from "@/lib/ecdict"
import { splitPhonetic } from "@/lib/phonetic-split"

/**
 * ECDICT 本地词库的读取与字段解析。
 *
 * 这些断言跑的是**真实种子文件**（`db/seed/ecdict-words.tsv`），不是 mock ——
 * 数据文件本身是这次改动的一部分，它退回错的值时这里必须红。
 */

describe("lookupEcdict 基本读取", () => {
  it("词库加载得到全部 33,702 行", () => {
    expect(ecdictSize()).toBe(33702)
  })

  it("查不到的词返回 null，不抛异常", () => {
    expect(lookupEcdict("zzzzznotaword")).toBeNull()
    expect(lookupEcdict("")).toBeNull()
    expect(lookupEcdict(null)).toBeNull()
    expect(lookupEcdict(undefined)).toBeNull()
  })

  it("大小写与首尾空格不敏感", () => {
    expect(lookupEcdict("  ARM ")?.zh.length).toBeGreaterThan(0)
    expect(lookupEcdict("Arm")?.zh).toEqual(lookupEcdict("arm")?.zh)
  })
})

describe("中文释义", () => {
  it("arm 给出三组按词性分组的中文", () => {
    const arm = lookupEcdict("arm")!
    expect(arm.zh).toHaveLength(3)
    expect(arm.zh[0]).toContain("手臂")
    expect(arm.zh[1]).toContain("武装")
  })

  it("行业标注（[计]/[网络]）被剔掉", () => {
    const arm = lookupEcdict("arm")!
    const joined = arm.zh.join("")
    expect(joined).not.toContain("[计]")
    expect(joined).not.toContain("[网络]")
  })
})

describe("考纲与词频", () => {
  it("arm 是中考 + 高考词，柯林斯五星，牛津 3000", () => {
    const arm = lookupEcdict("arm")!
    expect(arm.tags).toEqual(["zk", "gk"])
    expect(arm.tagLabels).toEqual(["中考", "高考"])
    expect(arm.collins).toBe(5)
    expect(arm.oxford).toBe(true)
  })

  it("词频取 bnc 与 frq 里较小的一个，0 当作没有", () => {
    expect(lookupEcdict("arm")!.rank).toBe(491)
    expect(lookupEcdict("now")!.rank).toBe(67)
    // a-b-c 两个词频都是 0
    const abc = lookupEcdict("a-b-c")!
    expect(abc.bnc).toBeNull()
    expect(abc.frq).toBeNull()
    expect(abc.rank).toBeNull()
  })
})

describe("词形变化", () => {
  it("arm 的变位去重后给出中文标签", () => {
    const forms = lookupEcdict("arm")!.forms
    const words = forms.map((f) => f.word)
    expect(words).toContain("arms")
    expect(words).toContain("armed")
    expect(words).toContain("arming")
    // arms 同时是「复数」和「第三人称单数」，只保留一条
    expect(words.filter((w) => w === "arms")).toHaveLength(1)
    expect(forms.find((f) => f.word === "arms")!.label).toContain("复数")
  })

  it("没有 exchange 的词返回空数组", () => {
    expect(lookupEcdict("now")!.forms).toEqual([])
  })
})

describe("音标：只放行能完整切分的", () => {
  it("arm 的 ɑːm 属于本站音标体系，放行", () => {
    expect(lookupEcdict("arm")!.phonetic).toBe("ɑːm")
  })

  it("now 的 nau / eyes 的 ai 不属于，挡掉但保留原文", () => {
    const now = lookupEcdict("now")!
    expect(now.phonetic).toBeNull()
    expect(now.phoneticRaw).toBe("nau")

    const eyes = lookupEcdict("eyes")!
    expect(eyes.phonetic).toBeNull()
    expect(eyes.phoneticRaw).toBe("ai")
  })

  it("凡是给出的 phonetic，切分后都不含 unknown 令牌", () => {
    // 抽样：这条不变式是「不给假音标」的唯一保证
    for (const w of ["arm", "about", "cat", "book", "ship", "mother", "teacher"]) {
      const entry = lookupEcdict(w)
      if (!entry?.phonetic) continue
      const tokens = splitPhonetic(entry.phonetic)
      expect(tokens.every((t) => t.kind !== "unknown")).toBe(true)
    }
  })
})

describe("来源标记", () => {
  it("直接命中的是 ecdict，靠原形借来的是 lemma", () => {
    expect(lookupEcdict("arm")!.source).toBe("ecdict")
    expect(lookupEcdict("eyes")!.source).toBe("lemma")
  })
})
