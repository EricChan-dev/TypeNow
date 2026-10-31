import { describe, it, expect } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { mergeAndSplit } from "../../scripts/build-course-from-video"

/**
 * 导入流水线不能把静音吸收进句子时长（2026-11）。
 *
 * 现象：佩奇 249 个课时里 141 个的时间轴是「首尾相连」的（每句 start == 上句 end），
 * 顺着累加越播越偏 —— 实测 20 秒内就差了 6.9 秒，用户看到的是
 * 「字幕显示的时间和人物说话对不上」。
 *
 * 根因在 `mergeAndSplit`：只要前一段没有句末标点，就把下一段无条件接上
 * （本意是接回「换气切断」的半句），连中间两秒的停顿也一起吞了；随后按字符数
 * 铺满整个跨度，静音就变成了台词时长。
 *
 * 修法：两段之间空隙 > 400ms 视为真实停顿，先收句、不合并。
 */
const line = (text: string, startMs: number, endMs: number) => ({ text, startMs, endMs })

describe("mergeAndSplit：跨静音不合并", () => {
  it("短空隙（换气）仍然合并回一句", () => {
    // 「Can we…」+「go out?」是同一个句子被换气切断
    const out = mergeAndSplit(
      [line("Can we", 0, 800), line("go out?", 1000, 1800)],
      [],
    )
    expect(out).toHaveLength(1)
    expect(out[0].text).toBe("Can we go out?")
  })

  it("两秒停顿不合并（这正是产生「首尾相连假时间轴」的场景）", () => {
    const out = mergeAndSplit(
      [line("I like it", 0, 1500), line("where are you", 3500, 5000)],
      [],
    )
    expect(out).toHaveLength(2)
    expect(out[0].text).toBe("I like it")
    expect(out[1].text).toBe("where are you")
  })

  it("合并后的句尾不会被拉到下一段（静音不再算进时长）", () => {
    const out = mergeAndSplit(
      [line("Hello there", 0, 1200), line("good morning", 4000, 5200)],
      [],
    )
    expect(out[0].endMs).toBeLessThanOrEqual(1200)
  })

  it("同段内拆句仍按字符占比、保持连续（不制造空洞）", () => {
    // 逗号处切开：splitText 只在标点处机械拆句（不按词数硬切），
    // 拆出来的两片应当首尾相接、覆盖到原段末尾。
    const long = "one two three four five six seven eight, nine ten eleven twelve"
    const out = mergeAndSplit([line(long, 0, 6000)], [])
    expect(out.length).toBeGreaterThan(1)
    expect(out[0].startMs).toBe(0)
    expect(out[0].endMs).toBe(out[1].startMs)
    expect(out[out.length - 1].endMs).toBe(6000)
  })
})

describe("脚本仍然只做机械处理", () => {
  const src = fs.readFileSync(path.join(process.cwd(), "scripts/build-course-from-video.ts"), "utf8")

  it("跨静音阈值参数存在且默认 400ms", () => {
    expect(src).toContain("gapToleranceMs = 400")
  })

  it("判断在合并之前（先收句再接下一段）", () => {
    const check = src.indexOf("lines[i].startMs - cur.endMs > gapToleranceMs")
    const merge = src.indexOf("cur = { text: `${cur.text} ${text}`")
    expect(check).toBeGreaterThan(-1)
    expect(merge).toBeGreaterThan(check)
  })
})
