/**
 * 音标清单计数守卫。
 *
 * 背景：`src/lib/phonetics.ts` 曾经只有 47 个音标，漏了 /dz/，而页面又恰好
 * 硬编码「47 个国际音标」，两处一起错、互相掩护，看代码看不出问题。
 * 家长/老师按国内教材 48 数一遍就会发现少一个，所以这里把计数钉死。
 *
 * 口径：国内教材（人教版）48 音标 = 20 元音（12 单元音 + 8 双元音）+ 28 辅音。
 */
import { describe, expect, it } from "vitest"
import { PHONEME_GROUPS } from "@/lib/phonetics"

const groupOf = (type: string) => PHONEME_GROUPS.find((g) => g.type === type)

const all = PHONEME_GROUPS.flatMap((g) => g.items)

describe("音标清单（国内教材 48 音标体系）", () => {
  it("单元音 12 个", () => {
    expect(groupOf("vowel")?.items).toHaveLength(12)
  })

  it("双元音 8 个", () => {
    expect(groupOf("diphthong")?.items).toHaveLength(8)
  })

  it("辅音 28 个", () => {
    expect(groupOf("consonant")?.items).toHaveLength(28)
  })

  it("合计 48 个，且 20 元音 + 28 辅音", () => {
    expect(all).toHaveLength(48)
    const vowels = all.filter((_, i) => i < 20)
    expect(vowels).toHaveLength(20)
  })

  it("含 /dz/ —— 这一次漏掉的正是它", () => {
    expect(all.map((p) => p.ipa)).toContain("dz")
  })

  it("三对破擦音（ts/dz、tr/dr、tʃ/dʒ）成对齐全", () => {
    const ipas = all.map((p) => p.ipa)
    for (const pair of [
      ["ts", "dz"],
      ["tr", "dr"],
      ["tʃ", "dʒ"],
    ]) {
      for (const p of pair) expect(ipas, `缺 /${p}/`).toContain(p)
    }
  })

  it("IPA 符号不重复", () => {
    const ipas = all.map((p) => p.ipa)
    expect(new Set(ipas).size).toBe(ipas.length)
  })

  it("每个音标都有助记名、谐音字、发音要点和至少 4 个示例词", () => {
    for (const p of all) {
      expect(p.name.trim(), `/${p.ipa}/ 缺助记名`).not.toBe("")
      expect(p.mnemonic.trim(), `/${p.ipa}/ 缺谐音字`).not.toBe("")
      expect(p.tip.trim(), `/${p.ipa}/ 缺发音要点`).not.toBe("")
      expect(p.examples.length, `/${p.ipa}/ 示例词少于 4 个`).toBeGreaterThanOrEqual(4)
      for (const ex of p.examples) {
        expect(ex.word.trim(), `/${p.ipa}/ 有空示例词`).not.toBe("")
        expect(ex.zh.trim(), `/${p.ipa}/ 的 ${ex.word} 缺中文`).not.toBe("")
      }
    }
  })

  it("示例词在每个音标内部不重复", () => {
    for (const p of all) {
      const words = p.examples.map((e) => e.word)
      expect(new Set(words).size, `/${p.ipa}/ 有重复示例词`).toBe(words.length)
    }
  })
})
