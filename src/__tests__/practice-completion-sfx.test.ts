/**
 * 完成音效：句子短、课时长，音频资源确实存在。
 *
 * 音效取自哇学社前端包：`success` 组 0.6s（句子完成）、`finish` 组 2.3s
 * （课时完成）。测试钉住「文件在、函数在、接线在」。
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

  it("练习页：句子完成用短音，进入完成态放长音", () => {
    const practice = read("src/components/home/learn/DictationPractice.tsx")
    expect(practice).toContain("playSentenceComplete")
    expect(practice).toContain("playLessonComplete()")
    expect(practice).toMatch(/status !== "complete"[\s\S]{0,200}?lessonSoundRef/)
    expect(practice).toContain("window.setTimeout(() => playLessonComplete(), 650)")
  })
})
