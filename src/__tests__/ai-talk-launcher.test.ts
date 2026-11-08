/**
 * AI 口语入口的回归约束：
 *   · 换助教试听必须走对话同一套有道音色，不能退回浏览器 speechSynthesis
 *     （系统音色只能按 lang 挑第一个，四个助教会变成同一个声音）；
 *   · 首屏文案要讲清楚产品目标：纠音 + 把课程词汇用出来；
 *   · 场景数量不能写死「六个」——目录里实际有 12 个场景，另有自定义场景；
 *   · 设置弹窗里的语速/学习阶段要真的写进对话链接，不能只是摆设。
 */
import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8")

describe("AI 口语入口", () => {
  it("换助教试听使用 persona.voice，而不是系统语音", () => {
    const src = read("src/components/home/ai-talk/TalkLauncher.tsx")
    expect(src).toContain("globalSpeak(persona.sampleLine")
    expect(src).toContain("youdaoVoice: persona.voice")
    expect(src).not.toContain("SpeechSynthesisUtterance")
  })

  it("首屏文案突出纠音和课程词汇，且不再宣称六个场景", () => {
    const src = read("src/components/home/ai-talk/TalkLauncher.tsx")
    expect(src).toContain("实时纠正口语")
    expect(src).toContain("课程里学过的词汇")
    expect(src).not.toContain("六个生活场景")
  })

  it("设置弹窗的语速/学习阶段会写进对话链接", () => {
    const launcher = read("src/components/home/ai-talk/TalkLauncher.tsx")
    const prefs = read("src/lib/ai-talk/prefs.ts")
    expect(launcher).toContain("talk-modal-mask")
    expect(launcher).toContain("update({ speed: s.value })")
    expect(launcher).toContain("update({ levelId: l.id })")
    expect(prefs).toContain('q.set("lv", prefs.levelId)')
    expect(prefs).toContain('q.set("spd", String(prefs.speed ?? 1))')
  })
})
