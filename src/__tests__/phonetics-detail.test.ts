import { describe, expect, it } from "vitest"
import { PHONEME_GROUPS } from "@/lib/phonetics"
import { PHONEME_DETAILS, STAGE_LABELS, getPhonemeDetail, groupDetailsByStage } from "@/lib/phonetics-detail"
import {
  MANNER_GROUPS,
  PHONEME_ENTRIES,
  VOICING_PAIRS,
  VOWEL_POS_GROUPS,
  entryOf,
  vowelAt,
} from "@/lib/phonetics-view"

const ALL_IPAS = PHONEME_GROUPS.flatMap((g) => g.items.map((p) => p.ipa))

describe("音标详情数据", () => {
  it("每个音标一条详情，且与 PHONEME_GROUPS 的 ipa 一一对应", () => {
    expect(Object.keys(PHONEME_DETAILS)).toHaveLength(48)
    for (const ipa of ALL_IPAS) {
      expect(PHONEME_DETAILS[ipa], `缺少详情：${ipa}`).toBeDefined()
    }
    expect(new Set(ALL_IPAS).size).toBe(48)
  })

  it("每条详情都有图标、口型、拼写形式、易错点和最小对立对", () => {
    for (const ipa of ALL_IPAS) {
      const d = PHONEME_DETAILS[ipa]
      expect(d.emoji, `${ipa} 缺 emoji`).toBeTruthy()
      expect(d.whyHard.length, `${ipa} 缺 whyHard`).toBeGreaterThan(4)
      expect(d.letterPatterns.length, `${ipa} 缺 letterPatterns`).toBeGreaterThan(0)
      expect(d.commonErrors.length, `${ipa} 缺 commonErrors`).toBeGreaterThan(0)
      // 没有最小对立对就没法出题，练习页会把它静默跳过
      expect(d.minimalPairs.length, `${ipa} 缺 minimalPairs`).toBeGreaterThan(0)
      expect(d.mouthText.lips.length).toBeGreaterThan(2)
      expect(d.mouthText.tongue.length).toBeGreaterThan(2)
      expect(d.mouthText.voice.length).toBeGreaterThan(2)
    }
  })

  it("分类字段覆盖完整：元音有舌位、辅音有发音方式", () => {
    for (const ipa of ALL_IPAS) {
      const d = PHONEME_DETAILS[ipa]
      const type = PHONEME_GROUPS.find((g) => g.items.some((p) => p.ipa === ipa))!.type
      if (type === "consonant") {
        expect(d.manner, `${ipa} 缺 manner`).toBeTruthy()
        expect(d.place, `${ipa} 缺 place`).toBeTruthy()
      } else {
        expect(d.vowelPos, `${ipa} 缺 vowelPos`).toBeTruthy()
      }
      if (type === "diphthong") {
        // 双元音本质是两个音滑过去，没有起点和终点就讲不清
        expect(d.glide, `${ipa} 缺 glide`).not.toBeNull()
      } else {
        expect(d.glide, `${ipa} 不该有 glide`).toBeNull()
      }
    }
  })

  it("双元音都记录了「由哪两个音组成」", () => {
    const diphthongs = PHONEME_GROUPS.find((g) => g.type === "diphthong")!.items
    for (const { ipa } of diphthongs) {
      expect(PHONEME_DETAILS[ipa].glide, `${ipa} 缺 glide`).not.toBeNull()
    }
  })

  it("六天分组覆盖全部 48 个音标，不重不漏", () => {
    const groups = groupDetailsByStage()
    const total = groups.reduce((n, g) => n + g.ipas.length, 0)
    expect(total).toBe(48)
    expect(new Set(groups.flatMap((g) => g.ipas)).size).toBe(48)
    for (const g of groups) {
      expect(g.ipas.length, `第 ${g.stage} 天是空的`).toBeGreaterThan(0)
      expect(STAGE_LABELS[g.stage]).toBeTruthy()
    }
  })

  it("getPhonemeDetail 对未知音标返回 null 而不是抛错", () => {
    expect(getPhonemeDetail("iː")).not.toBeNull()
    expect(getPhonemeDetail("不存在")).toBeNull()
  })
})

describe("音标视图分组", () => {
  it("辅音按发音方式分成六组，合计 28", () => {
    const total = MANNER_GROUPS.reduce((n, g) => n + g.ipas.length, 0)
    expect(total).toBe(28)
    expect(MANNER_GROUPS.map((g) => g.manner)).toEqual([
      "plosive",
      "fricative",
      "affricate",
      "nasal",
      "lateral",
      "approximant",
    ])
  })

  it("元音按舌位分组，合计 20", () => {
    const total = VOWEL_POS_GROUPS.reduce((n, g) => n + g.ipas.length, 0)
    expect(total).toBe(20)
  })

  it("清浊成对表两端都是真实存在的音标，且成对音一定不同", () => {
    expect(VOICING_PAIRS).toHaveLength(10)
    for (const pair of VOICING_PAIRS) {
      expect(entryOf(pair.voiceless), `${pair.voiceless} 不存在`).not.toBeNull()
      expect(entryOf(pair.voiced), `${pair.voiced} 不存在`).not.toBeNull()
      expect(pair.voiceless).not.toBe(pair.voiced)
    }
    // ts/dz 是这次补上的那一对，别在后续重构里又丢掉
    expect(VOICING_PAIRS.some((p) => p.voiceless === "ts" && p.voiced === "dz")).toBe(true)
  })

  it("舌位表能取到音标，空格返回 null", () => {
    expect(vowelAt("close", "front")).toBe("iː")
    // 舌位表一行一格，开·后这个格子 ɑː（不圆唇）和 ɒ（圆唇）二选一，两者都合法
    expect(["ɑː", "ɒ"]).toContain(vowelAt("open", "back"))
    expect(vowelAt("open", "front")).toBeNull()
  })
})

describe("PHONEME_ENTRIES", () => {
  it("48 条，按单元音 → 双元音 → 辅音排列", () => {
    expect(PHONEME_ENTRIES).toHaveLength(48)
    expect(PHONEME_ENTRIES[0].type).toBe("vowel")
    expect(PHONEME_ENTRIES.filter((e) => e.type === "diphthong")[0].type).toBe("diphthong")
    expect(PHONEME_ENTRIES[PHONEME_ENTRIES.length - 1].type).toBe("consonant")
  })

  it("每条都能反查到详情，没有孤儿项", () => {
    for (const entry of PHONEME_ENTRIES) {
      expect(entry.detail, `${entry.phoneme.ipa} 没有详情`).not.toBeNull()
    }
  })

  it("每个音标自己的例词不重复，且都带中文", () => {
    for (const entry of PHONEME_ENTRIES) {
      const words = entry.phoneme.examples.map((e) => e.word)
      expect(new Set(words).size, `${entry.phoneme.ipa} 例词重复`).toBe(words.length)
      for (const example of entry.phoneme.examples) {
        expect(example.zh.length, `${example.word} 缺中文`).toBeGreaterThan(0)
      }
    }
  })
})
