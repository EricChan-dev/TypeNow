import { describe, expect, it } from "vitest"
import { analyzeBlend } from "@/lib/phoneme-blend"
import { phonemeAudioUrl } from "@/lib/phoneme-audio"
import { splitPhonetic } from "@/lib/phonetic-split"

/**
 * 拼读（blending）的判定逻辑。
 *
 * 播放在 `analyzeBlend` 之外（要 Audio 和 TTS 接口），所以这里只测**放不放行**：
 * 宁可少给一个按钮，也不能让「点了之后第三段念错词」。
 */

const ipas = (text: string) =>
  splitPhonetic(text)
    .filter((t) => t.kind === "phoneme")
    .map((t) => t.ipa)

describe("analyzeBlend 放行条件", () => {
  it("单音节词可以拼读，步骤按音素顺序", () => {
    const plan = analyzeBlend("naʊ")
    expect(plan).not.toBeNull()
    expect(plan!.steps.map((s) => s.ipa)).toEqual(["n", "aʊ"])
  })

  it("带斜杠的音标串，tokenIndex 指回切分结果里的真实下标", () => {
    const plan = analyzeBlend("/kæt/")!
    expect(plan.steps.map((s) => s.ipa)).toEqual(["k", "æ", "t"])
    // / k æ t /  → 音素落在 1、2、3
    expect(plan.steps.map((s) => s.tokenIndex)).toEqual([1, 2, 3])
    expect(ipas("/kæt/")).toEqual(["k", "æ", "t"])
  })

  it("每步都拿得到单音素材地址", () => {
    const plan = analyzeBlend("ʃɪp")!
    for (const step of plan.steps) {
      expect(step.url).toBe(phonemeAudioUrl(step.ipa))
      expect(step.url).toBeTruthy()
    }
  })

  it("双元音算一个元音，不拆成两个音节", () => {
    expect(analyzeBlend("haʊs")).not.toBeNull()
    expect(analyzeBlend("boʊt")).not.toBeNull()
  })

  it("多音节词不放行——第三段整词不等于任何一个音节", () => {
    expect(analyzeBlend("bəˈnɑːnə")).toBeNull() // banana：三个元音
    expect(analyzeBlend("ˈtəˈmɒrəʊ")).toBeNull() // tomorrow
  })

  it("只有一个音素不放行：没什么可拼的", () => {
    expect(analyzeBlend("ɔː")).toBeNull()
  })

  it("没有元音不放行：念不出音节", () => {
    expect(analyzeBlend("hm")).toBeNull()
  })

  it("空串 / 只有重音符号不放行", () => {
    expect(analyzeBlend("")).toBeNull()
    expect(analyzeBlend(null)).toBeNull()
    expect(analyzeBlend(undefined)).toBeNull()
    expect(analyzeBlend("ˈˌ")).toBeNull()
  })

  it("重音和分隔符不进入步骤，但计音素时被跳过", () => {
    const plan = analyzeBlend("ˈgʊd")!
    expect(plan.steps.map((s) => s.ipa)).toEqual(["g", "ʊ", "d"])
  })
})
