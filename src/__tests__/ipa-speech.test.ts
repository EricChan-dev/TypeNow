import { describe, expect, it } from "vitest"
import { IPA_TO_ESPEAK, canSynthesizeIpa, ipaCacheKey, toEspeakPhonemes } from "@/lib/ipa-speech"
import { PHONEME_GROUPS } from "@/lib/phonetics"

/**
 * IPA → eSpeak 助记符的映射。
 *
 * 这张表是 eSpeak 合成的唯一入口：映射错一个字符，用户听到的就是另一个音。
 * 但音频好坏单测听不出来，所以这里锁的是**结构性约束**：
 *   · 48 个音标一个都不能漏；
 *   · 认不出的输入必须整段拒绝，不许"跳过它继续合成"；
 *   · 映射出来的串必须是 eSpeak 语法里的安全字符。
 */

const ALL_IPA = PHONEME_GROUPS.flatMap((g) => g.items.map((i) => i.ipa))

describe("映射表完整性", () => {
  it("48 个音标全部有映射", () => {
    expect(ALL_IPA).toHaveLength(48)
    const missing = ALL_IPA.filter((ipa) => !IPA_TO_ESPEAK[ipa])
    expect(missing).toEqual([])
  })

  it("助记符里不含会破坏 [[ ]] 解析的字符", () => {
    for (const [ipa, mnemonic] of Object.entries(IPA_TO_ESPEAK)) {
      expect(mnemonic, ipa).not.toMatch(/[[\]\s]/)
      expect(mnemonic.length, ipa).toBeGreaterThan(0)
    }
  })
})

describe("toEspeakPhonemes", () => {
  it("单音节词逐个音素转换", () => {
    expect(toEspeakPhonemes("kæt")).toBe("kat")
    expect(toEspeakPhonemes("naʊ")).toBe("naU")
    expect(toEspeakPhonemes("ʃɪp")).toBe("SIp")
  })

  it("重音符号转成 eSpeak 的 ' 与 ,，斜杠被丢掉", () => {
    expect(toEspeakPhonemes("/ˈvɪʒən/")).toBe("'vIZ@n")
    expect(toEspeakPhonemes("ˌeɪ biː")).toBe(",eIbi:")
  })

  it("多音节词整段转换（拼读 B 的主要用途）", () => {
    expect(toEspeakPhonemes("bəˈnɑːnə")).toBe("b@'nA:n@")
  })

  it("含未收录音素时整段返回 null，不做近似替换", () => {
    // `ɡ` 未被 ALIAS 归一（splitPhonetic 会归一成 g，这里用真未知符号）
    expect(toEspeakPhonemes("kætɑ")).toBeNull()
    expect(toEspeakPhonemes("xyz")).toBeNull()
  })

  it("空输入 / 只有重音 / 只有斜杠都返回 null", () => {
    expect(toEspeakPhonemes("")).toBeNull()
    expect(toEspeakPhonemes(null)).toBeNull()
    expect(toEspeakPhonemes(undefined)).toBeNull()
    expect(toEspeakPhonemes("ˈ")).toBeNull()
    expect(toEspeakPhonemes("//")).toBeNull()
  })

  it("canSynthesizeIpa 与 toEspeakPhonemes 语义一致", () => {
    expect(canSynthesizeIpa("kæt")).toBe(true)
    expect(canSynthesizeIpa("kætɑ")).toBe(false)
    expect(canSynthesizeIpa("")).toBe(false)
  })
})

describe("缓存键", () => {
  it("同一音标 + 同一 voice 稳定，换 voice 就变", () => {
    const a = ipaCacheKey("naʊ", "en-gb")
    expect(a).toMatch(/^[a-f0-9]{64}$/)
    expect(ipaCacheKey("naʊ", "en-gb")).toBe(a)
    expect(ipaCacheKey("naʊ", "en-us")).not.toBe(a)
    expect(ipaCacheKey("kæt", "en-gb")).not.toBe(a)
  })
})
