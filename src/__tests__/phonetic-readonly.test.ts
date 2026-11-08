import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 单词卡 / 查词 / 词本只保留「音标拆解展示 + 整词朗读」。
 *
 * 2026-11 用户明确要求去掉音标拼读（逐个音素点读和 n → aʊ → now 的拼读按钮），
 * 但不希望音标退回成一整串不可读的文本。所以这些宿主统一传 `readOnly`，
 * 音标仍按音素拆格展示，点击音素与「拼读」按钮都不再出现。
 *
 * 音标教学页（PhoneticZoom / 音标课）不在此列，仍保留可点发音。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")

describe("看词场景的音标只展示不点读", () => {
  it("PhoneticSymbols 支持 readOnly，且 readOnly 下不渲染拼读按钮", () => {
    const src = read("src/components/home/phonetics/PhoneticSymbols.tsx")
    expect(src).toContain("readOnly?: boolean")
    expect(src).toContain("if (readOnly)")
    expect(src).toContain("!readOnly && blendPlan && blendWord")
  })

  it("单词卡只传 readOnly，不再传 blendWord", () => {
    const src = read("src/components/home/learn/WordDetailCard.tsx")
    expect(src).toMatch(/<PhoneticSymbols[\s\S]*?readOnly[\s\S]*?\/>/)
    expect(src).not.toContain("blendWord=")
  })

  it("查词、词本、词条弹层、回顾屏都传 readOnly", () => {
    const files = [
      "src/components/home/DictionaryClient.tsx",
      "src/components/home/WordbookClient.tsx",
      "src/components/home/learn/WordDetailPopover.tsx",
      "src/components/home/learn/CompletedSentence.tsx",
      "src/components/home/phonetics/PhoneticZoom.tsx",
    ]
    for (const file of files) {
      const src = read(file)
      expect(src, file).toMatch(/<PhoneticSymbols[^>]*readOnly/)
    }
  })
})
