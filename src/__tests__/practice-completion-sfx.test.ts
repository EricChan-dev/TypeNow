/**
 * 完成音效：句子短音保留，**课时完成长音已从练习页去掉**（2026-10 用户要求）。
 *
 * 音效取自哇学社前端包：`success` 组 0.6s（句子完成）、`finish` 组 2.3s
 * （课时完成）。长音那套资源与函数保留（将来要恢复只需在练习页挂一个
 * `status === "complete"` 的 effect），但**接线已移除** —— 所以这里断言
 * 「不再有 playLessonComplete() 调用」，防止有人照着旧代码又接回去。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const root = process.cwd()
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8")

describe("完成音效", () => {
  it("两个音频文件存在且非空", () => {
    for (const f of ["public/sfx/sentence-success.mp3", "public/sfx/lesson-complete.mp3"]) {
      const stat = fs.statSync(path.join(root, f))
      expect(stat.size).toBeGreaterThan(1000)
    }
  })

  it("sfx 暴露两个播放入口，指向正确文件", () => {
    const sfx = read("src/lib/sfx.ts")
    expect(sfx).toContain("export function playSentenceComplete")
    expect(sfx).toContain('playSoundFile("/sfx/sentence-success.mp3"')
    expect(sfx).toContain("export function playLessonComplete")
    expect(sfx).toContain('playSoundFile("/sfx/lesson-complete.mp3"')
    expect(sfx).toContain("isSfxEnabled()")
  })

  it("练习页：句子完成用短音；课时完成长音已不再接线", () => {
    const practice = read("src/components/home/learn/DictationPractice.tsx")
    expect(practice).toContain("playSentenceComplete")
    expect(practice).not.toContain("playLessonComplete()")
    expect(practice).not.toContain("lessonSoundRef")
  })

  it("长音的音频与播放入口仍在 lib 里（保留以便将来恢复）", () => {
    const sfx = read("src/lib/sfx.ts")
    expect(sfx).toContain("export function playLessonComplete")
  })
})
