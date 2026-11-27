/**
 * 直播绿幕模式（chroma-safe）的烟花调色板。
 *
 * 绿幕抠像按色相抠：粒子里只要还有绿(#22c55e 之类)或青(#06b6d4)，
 * 直播画面上就会看到一个个透明的小洞。练习页的 CSS 由
 * scripts/gen-chroma-safe-css.py 统一改色，canvas 画的粒子改不到，
 * 所以在 confetti.ts 里另备一套调色板 —— 这个测试守住「不含绿/青」。
 */
import { describe, it, expect } from "vitest"
import { CHROMA_SAFE_COLORS, CHROMA_SAFE_COMPLETION_COLORS } from "@/lib/confetti"
import { posColor } from "@/lib/annotated-sentence"

/** #rrggbb → HSL 色相（度），灰度返回 null */
function hueOf(hex: string): number | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`不是 #rrggbb：${hex}`)
  const n = parseInt(m[1], 16)
  const r = ((n >> 16) & 0xff) / 255
  const g = ((n >> 8) & 0xff) / 255
  const b = (n & 0xff) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  if (d === 0) return null
  let h: number
  if (max === r) h = ((g - b) / d) % 6
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return (h * 60 + 360) % 360
}

/** 与生成器一致的危险区间：绿 70–168°、青 168–200° */
function isChromaKeyed(hex: string): boolean {
  const h = hueOf(hex)
  if (h === null) return false
  return h >= 70 && h <= 200
}

describe("chroma-safe 烟花调色板", () => {
  it("每颗粒子都避开会被抠掉的绿/青色相", () => {
    for (const hex of [...CHROMA_SAFE_COLORS, ...CHROMA_SAFE_COMPLETION_COLORS]) {
      expect(isChromaKeyed(hex), `${hex} 的色相会落在绿幕抠像区间`).toBe(false)
    }
  })

  it("逐词注音的词性色也不含绿/青（内联色 CSS 覆盖不到，只能改调色板）", () => {
    const poss = [
      "verb",
      "modal verb",
      "noun",
      "pronoun",
      "adverb",
      "adjective",
      "conjunction",
      "preposition",
      "determiner",
      "person name",
      "infinitive",
      "连词",
      "",
    ]
    for (const pos of poss) {
      const hex = posColor(pos)
      expect(isChromaKeyed(hex), `posColor(${JSON.stringify(pos)}) = ${hex} 会落在绿幕抠像区间`).toBe(
        false
      )
    }
  })

  it("仍然是彩色（不是全灰），且没有重复色", () => {
    for (const palette of [CHROMA_SAFE_COLORS, CHROMA_SAFE_COMPLETION_COLORS]) {
      expect(palette.length).toBeGreaterThan(3)
      expect(new Set(palette).size).toBe(palette.length)
      expect(palette.some((hex) => hueOf(hex) !== null)).toBe(true)
    }
  })
})
