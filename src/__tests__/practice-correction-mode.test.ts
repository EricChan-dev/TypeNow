import { describe, expect, it } from "vitest"
import fs from "node:fs"
import path from "node:path"
import { DEFAULT_PRACTICE_SETTINGS, normalizePracticeSettings } from "@/lib/practice-settings"

const ROOT = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8")
const stripComments = (src: string) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

/**
 * 纠错方式（2026-11-24 用户要求）：
 *   「逐次纠错和句子纠错，视频跟练和句子练习都要增加设置，默认是现在的句子纠错」
 *
 * 这条需求的默认值很关键 —— 老用户升级后手感必须**完全不变**，所以这里把
 * 「默认整句」钉死，防止以后有人把 initial 值顺手改成逐词。
 */
describe("纠错方式设置", () => {
  it("默认整句纠错（升级后手感不变）", () => {
    expect(DEFAULT_PRACTICE_SETTINGS.instantWordCheck).toBe(false)
  })

  it("归一化沿用模块内既有的布尔口径（缺省/0 落回整句）", () => {
    expect(normalizePracticeSettings({ instantWordCheck: true }).instantWordCheck).toBe(true)
    // 本模块的布尔归一化是「有值即真」（与 showPhonetics 等同一口径），
    // 这里只钉「缺省/假值 → 整句」，避免和别的设置项出现两套解释。
    expect(normalizePracticeSettings({ instantWordCheck: 0 }).instantWordCheck).toBe(false)
    expect(normalizePracticeSettings({ instantWordCheck: null }).instantWordCheck).toBe(false)
    expect(normalizePracticeSettings({}).instantWordCheck).toBe(false)
  })

  it("句子练习设置面板提供两项并提供给面板入口", () => {
    const panel = stripComments(read("src/components/home/learn/PracticeSettingsPanel.tsx"))
    expect(panel).toContain("纠错方式")
    expect(panel).toContain("整句提交后纠错")
    expect(panel).toContain("逐词即时纠错")
    expect(panel).toContain("instantWordCheck")
  })

  it("句子练习在空格处逐词判，且只在逐词模式下生效", () => {
    const code = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
    expect(code).toContain("judgeWordNow")
    // 逐词判定必须自己再读一次 store：绑在一次性的 keydown 回调里，闭包会过期
    expect(code).toContain("getPracticeSettingsSnapshot().instantWordCheck")
  })

  it("视频跟练有齿轮设置入口，且空格在整句模式下只跳格", () => {
    const code = stripComments(read("src/components/home/animation/AnimationPractice.tsx"))
    expect(code).toContain('menu === "settings"')
    expect(code).toContain("focusNextEditable")
    expect(code).toContain("getPracticeSettingsSnapshot().instantWordCheck")
    // 齿轮菜单里不能混进字幕项：字幕在底部控制条已有「字」，重复入口会被当成 bug
    const settingsMenu = code.slice(code.indexOf('menu === "settings"'))
    const menuBody = settingsMenu.slice(0, settingsMenu.indexOf("anim-menu-note"))
    expect(menuBody).not.toContain("字幕")
  })
})
