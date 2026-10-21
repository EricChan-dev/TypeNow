import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

/**
 * 复习模式两处提示增强：
 *
 * 1. 复习界面显示音标，跟随练习页的「显示音标」开关（practice-prefs 同一偏好）；
 * 2. 复习界面底部显示「下一句预览」（即将练习的下一句中文），跟随练习页
 *    的「下一句预览」开关。
 *
 * 背景：练习页设置面板里这两行文案本来就写着「复习界面…」，但复习页
 * （ReviewClient）从未实现读取，属于设置与实现脱节；用户拍板补齐 1、2。
 */

const ROOT = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), "utf8")
function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")
}

describe("复习模式：音标跟随「显示音标」设置", () => {
  it("ReviewClient 读取与练习页同一份偏好", () => {
    const code = stripComments(read("src/components/home/ReviewClient.tsx"))
    expect(code).toContain('from "@/lib/practice-prefs"')
    expect(code).toContain("loadShowPhonetics()")
    // 挂载后再读 localStorage，避免 SSR 水合不一致
    expect(code).toMatch(/useEffect\(\(\) => \{[\s\S]*?setShowPhonetics\(loadShowPhonetics\(\)\)/)
  })

  it("逐词输入格带音标行，关闭时用 invisible 保位（不塌陷、不跳动）", () => {
    const code = stripComments(read("src/components/home/ReviewClient.tsx"))
    expect(code).toContain("{phoneticDisplay(word.phonetic)}")
    expect(code).toContain('!showPhonetics && "invisible"')
    // phoneticDisplay 从 CompletedSentence 导出复用，斜杠口径与评分页一致
    expect(code).toContain("import { CompletedSentence, phoneticDisplay }")
  })

  it("评分页 CompletedSentence 音标同样跟随开关", () => {
    const code = stripComments(read("src/components/home/ReviewClient.tsx"))
    expect(code).toContain("<CompletedSentence words={words} showPhonetics={showPhonetics} />")
  })

  it("CompletedSentence 支持 showPhonetics（默认 true，行为不变）", () => {
    const code = stripComments(read("src/components/home/learn/CompletedSentence.tsx"))
    expect(code).toMatch(/showPhonetics\?: boolean/)
    expect(code).toMatch(/showPhonetics = true/)
    expect(code).toContain('${showPhonetics ? "" : " invisible"}')
  })
})

describe("复习模式：底部「下一句预览」", () => {
  it("ReviewClient 读取 next_sentence_preview 偏好", () => {
    const code = stripComments(read("src/components/home/ReviewClient.tsx"))
    expect(code).toContain("loadNextPreview()")
    expect(code).toMatch(/useEffect\(\(\) => \{[\s\S]*?setNextPreview\(loadNextPreview\(\)\)/)
  })

  it("底部预览渲染下一句中文，无中文时给占位", () => {
    const code = stripComments(read("src/components/home/ReviewClient.tsx"))
    expect(code).toContain("{nextPreview && items[currentIdx + 1] && (")
    expect(code).toContain("即将练习 {currentIdx + 2}/{items.length}")
    expect(code).toContain('{items[currentIdx + 1].chinese || "（无中文翻译）"}')
  })
})
