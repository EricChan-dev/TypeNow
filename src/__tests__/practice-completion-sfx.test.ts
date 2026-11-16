/**
 * 完成音效：句子短音必须还在；课时长音走过一轮「移除 → 恢复」，现在**是接上的**。
 *
 * 历史（别照着旧注释改回去）：
 *   · 2026-10 用户要求去掉课时完成音效（老站那套 2.3s `finish` 收尾太急）；
 *   · 2026-11 用户又说「结束的音效重新做一版、要 3-5s 好听的」，于是恢复；
 *   · 2026-11-12 练习页音效整体迁到 `@/lib/practice-sound`（照抄 typlingo 的
 *     Web Audio 合成参数，不再走 `sfx.ts` 的独立 `<audio>`）。句子完成短音变成
 *     `sfxChime()` → `playSuccessSound()`，课时完成变成
 *     `playLessonCompleteSound()` → `/sounds/finished.mp3`（5.1s 新版长音）。
 *
 * `@/lib/sfx` 里的 `playSentenceComplete` / `playLessonComplete` 与三份老素材
 * 全部保留（排错时「听到 0.6s / 2.3s 老音 = 调用点没换干净」），但练习页不许
 * 再接回去：两套播放器并存会重复响。这里钉的就是这条。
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

  it("练习页：句子完成用短音；不走 sfx.ts 的那两个老入口", () => {
    const practice = read("src/components/home/learn/DictationPractice.tsx")
    // 句子完成短音：答对后调 sfxChime()（包装 playSuccessSound，bingo.wav / 经典合成）
    expect(practice).toContain("sfxChime()")
    expect(practice).toContain("playSuccessSound")
    // 老入口一个都不许接回练习页：playSentenceComplete 是 0.6s 独立 <audio>，
    // playLessonComplete 是 2.3s 旧课时音（2026-11 已换 5.1s 新版）。
    // 用带 `(` 的正则而不是裸子串：`playLessonCompleteSound` 必须放行。
    expect(practice).not.toMatch(/playSentenceComplete\(/)
    expect(practice).not.toMatch(/playLessonComplete\(/)
    expect(practice).not.toContain("lessonSoundRef")
  })

  it("长音的音频与播放入口仍在 lib 里（保留以便将来恢复）", () => {
    const sfx = read("src/lib/sfx.ts")
    expect(sfx).toContain("export function playLessonComplete")
  })
})
