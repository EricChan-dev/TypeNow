/**
 * 视频跟练「显示答案」浮层（2026-11 用户反馈）：
 *   「显示答案的最后一个词显示不出来，是不是换行了」
 *
 * 根因是覆盖层 `max-height:72%` 只够一行半：两句词的最后一个词落在第二行，
 * 被 `overflow-y:auto` 藏在带子下方，用户不会想到去滚它。
 * 约束：最多占满画幅；字号/行距收紧，让两行答案 + 中文脚注一起露出来。
 */
import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"

const css = fs.readFileSync(
  path.join(process.cwd(), "src/app/home/animation/animation-practice.css"),
  "utf8",
)

describe("视频跟练显示答案浮层", () => {
  it("覆盖层允许占满画幅，不再用 72% 截掉第二行", () => {
    expect(css).toContain(".practice-shell .anim-band.is-overlay {")
    expect(css).toContain("max-height: 100%")
    expect(css).not.toContain("max-height: 72%")
  })

  it("答案带用更小的字号和行距容纳两行", () => {
    expect(css).toContain("--dictation-review-font-scale: 0.56")
    expect(css).toContain("gap: 6px 12px")
    expect(css).toContain(".practice-shell .anim-band.is-overlay .sentence-line")
  })
})
