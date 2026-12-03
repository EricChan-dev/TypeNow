import { afterEach, describe, expect, it, vi } from "vitest"
import fs from "node:fs"
import path from "node:path"
import {
  DEFAULT_PRACTICE_SETTINGS,
  loadPracticeSettings,
  normalizePracticeSettings,
  savePracticeSettings,
} from "@/lib/practice-settings"

const ROOT = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), "utf8")
const stripComments = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1")

describe("统一练习设置模型", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("包含八项设置并保留既定默认值", () => {
    expect(DEFAULT_PRACTICE_SETTINGS).toMatchObject({
      showChinese: true,
      showPhonetics: true,
      slotPhonetics: false,
      showCourseImage: true,
      nextPreview: true,
      confetti: true,
      audioVisualizer: true,
      toolbarDensity: "normal",
    })
  })

  it("普通练习答题与平板输入设置使用安全默认值并归一化", () => {
    expect(DEFAULT_PRACTICE_SETTINGS).toMatchObject({
      puzzleAutoAdvance: false,
      autoRevealAfter: 0,
      practiceInputMode: "auto",
      suppressSystemKeyboard: false,
      tabletHandwritingEnabled: false,
      externalKeyboardEnglishOnly: false,
    })
    expect(normalizePracticeSettings({
      autoRevealAfter: 99,
      practiceInputMode: "unknown",
      suppressSystemKeyboard: 1,
      tabletHandwritingEnabled: "yes",
      externalKeyboardEnglishOnly: 1,
    })).toMatchObject({
      autoRevealAfter: 0,
      practiceInputMode: "auto",
      suppressSystemKeyboard: false,
      tabletHandwritingEnabled: false,
      externalKeyboardEnglishOnly: false,
    })
    expect(normalizePracticeSettings({
      tabletHandwritingEnabled: true,
      externalKeyboardEnglishOnly: true,
    })).toMatchObject({
      tabletHandwritingEnabled: true,
      externalKeyboardEnglishOnly: true,
    })
    expect(normalizePracticeSettings({ autoRevealAfter: 3, practiceInputMode: "hardware" })).toMatchObject({
      autoRevealAfter: 3,
      practiceInputMode: "hardware",
    })
  })

  it("老盘里遗留的自动跳转会被迁成关闭，用户之后手动开的会保留", () => {
    const store = new Map<string, string>()
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, value),
      },
    })
    // 旧版本只存过一次设置 → puzzleAutoAdvance: true 是被默认值顺带落盘的
    store.set("tn_practice_settings", JSON.stringify({ puzzleAutoAdvance: true }))
    expect(loadPracticeSettings().puzzleAutoAdvance).toBe(false)

    // 迁移后用户主动打开，必须保住
    savePracticeSettings({ ...DEFAULT_PRACTICE_SETTINGS, puzzleAutoAdvance: true })
    expect(loadPracticeSettings().puzzleAutoAdvance).toBe(true)
  })

  it("只接受合法的工具栏密度并归一化布尔值", () => {
    const normalized = normalizePracticeSettings({
      toolbarDensity: "dense",
      showChinese: false,
      showPhonetics: false,
      slotPhonetics: false,
      showCourseImage: false,
      nextPreview: true,
      confetti: false,
      audioVisualizer: "",
    })
    expect(normalized.toolbarDensity).toBe("normal")
    expect(normalized.showChinese).toBe(false)
    expect(normalized.showPhonetics).toBe(false)
    expect(normalized.slotPhonetics).toBe(false)
    expect(normalized.showCourseImage).toBe(false)
    expect(normalized.nextPreview).toBe(true)
    expect(normalized.confetti).toBe(false)
    expect(normalized.audioVisualizer).toBe(true)
  })
})

describe("练习设置面板统一入口", () => {
  it("普通设置按参考练习页顺序展示，视频独有分类不混入", () => {
    const source = read("src/components/home/learn/PracticeSettingsPanel.tsx").split("const TABS: TabDef[] = [")[1].split("]\n")[0]
    expect([...source.matchAll(/\btitle: "([^"]+)"/g)].map(m => m[1])).toEqual(["个性化", "发音", "音效", "答题", "听力", "快捷键"])
  })

  it("面板渲染八项设置且不再提供更多设置入口", () => {
    const code = stripComments(read("src/components/home/learn/PracticeSettingsPanel.tsx"))
    for (const label of ["显示音标", "输入框音标", "显示中文", "显示练习配图", "下一句预览", "答对烟花", "声音频谱", "底部工具栏样式", "答对后自动进入下一题", "自动显示答案", "平板输入", "不主动弹出系统虚拟键盘", "平板手写输入", "外接键盘英文输入", "系统输入法执行手写", "只抑制主动弹出软键盘", "阻止最终中文输入"]) {
      expect(code).toContain(label)
    }
    expect(code).not.toContain("onOpenMoreSettings")
    expect(code).not.toContain("moreSettingsCount")
    expect(code).not.toContain("更多设置")
  })

  it("DictationPractice 仍从既有键加载并通过面板接入保存", () => {
    const code = stripComments(read("src/components/home/learn/DictationPractice.tsx"))
    for (const loader of ["loadShowPhonetics", "loadSlotPhonetics", "loadShowChinese(lessonId)", "loadSentenceImage", "loadNextPreview", "loadConfetti", "loadAudioVisualizer", "loadToolbarDensity"]) {
      expect(code).toContain(loader)
    }
    for (const saver of ["saveShowPhonetics", "saveSlotPhonetics", "saveShowChinese", "saveSentenceImage", "saveNextPreview", "saveConfetti", "saveAudioVisualizer", "saveToolbarDensity"]) {
      expect(code).toContain(saver)
    }
    expect(code).not.toContain("moreSettingsOpen")
    expect(code).not.toContain("moreSettingsModal")
  })
})
