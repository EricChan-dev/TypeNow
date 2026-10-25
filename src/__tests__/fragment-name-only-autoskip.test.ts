import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { buildSlotHints, dictationTokens, isAutoFilledToken } from "@/lib/dictation-tokens"

/**
 * 拆句重组里「整段都是人名」的片段必须能自动过去。
 *
 * 线上实测（6000 句随机抽样，真实片段序列 15,970 个）有 195 个片段整段都是
 * 人名预设槽：`Li Wei.`、`Liu Jia`、`, Lingling`、`Kangkang :` —— 用户既没有
 * 可输入的槽位，也触发不了空格/回车提交，整页卡死在这一段。
 *
 * 这是装配性缺口（组件与数据形状的交互），Node 侧只能锁两件事：
 *   1. 数据里确实存在这种片段（判定口径不能悄悄失效）；
 *   2. 组件里确实有「没有可输入槽就自动过」的分支。
 */
const words = [
  { english: "Li Wei", pos: "人名" },
  { english: "Lingling", pos: "人名" },
  { english: "is", pos: "动词" },
] as never

describe("整段是人名的片段", () => {
  it("确实会被判成「没有可输入的槽」", () => {
    for (const text of ["Li Wei.", "Lingling", ", Lingling"]) {
      const toks = dictationTokens(text)
      const hints = buildSlotHints(text, words)
      const editable = toks.filter(
        (t, i) => !(hints[i]?.isName === true || isAutoFilledToken(t)),
      )
      expect(editable, text).toHaveLength(0)
    }
  })

  it("混进一个普通词就不是全预设了（口径不能过宽）", () => {
    const text = "Lingling is"
    const toks = dictationTokens(text)
    const hints = buildSlotHints(text, words)
    const editable = toks.filter(
      (t, i) => !(hints[i]?.isName === true || isAutoFilledToken(t)),
    )
    expect(editable).toEqual(["is"])
  })
})

describe("组件的兜底分支", () => {
  const SRC = readFileSync(
    join(process.cwd(), "src/components/home/learn/DictationPractice.tsx"),
    "utf8",
  )

  it("有「没有可输入槽」的判定，并会自动判题过去", () => {
    expect(SRC).toContain("hasEditableSlot")
    expect(SRC).toMatch(/if \(hasEditableSlot\) return/)
    expect(SRC).toMatch(/autoDoneKeyRef/)
  })

  it("只读槽上按空格/回车也能提交（否则焦点落上去就出不来）", () => {
    expect(SRC).toMatch(/if \(slot\.readonly\) \{/)
    expect(SRC).toMatch(/focusNearestEditable/)
    expect(SRC).toMatch(/onFocusCapture/)
  })
})

/**
 * 拆句重组时，手动播放（底栏按钮 + 快捷键）必须念**当前片段**。
 *
 * 自动播放一直是对的（进回合时按 inFragmentPractice 选文本），但手动播放两处
 * 都写死了 `sentence.english` —— 屏幕上只有片段的两三个词，按播放键却念整句，
 * 用户听到的和看到的对不上。
 */
describe("手动播放的朗读文本", () => {
  const SRC = readFileSync(
    join(process.cwd(), "src/components/home/learn/DictationPractice.tsx"),
    "utf8",
  )

  it("快捷键与底栏按钮都读 speakTextRef，而不是整句", () => {
    const playUsages = SRC.match(/globalSpeak\(speakTextRef\.current, \{ count: manualPlayCount\(\) \}\)/g) ?? []
    expect(playUsages).toHaveLength(2)
    // 手动播放路径里不应再出现「直接拿整句去念」
    expect(SRC).not.toMatch(/globalSpeak\(s\.english/)
    expect(SRC).not.toMatch(/globalSpeak\(sentence\.english/)
  })

  it("自动播放与手动播放同源：都按 inFragmentPractice 选文本", () => {
    expect(SRC).toMatch(/const text = inFragmentPractice \? currentFragment\?\.text : sentence\.english/)
    expect(SRC).toMatch(/speakTextRef\.current = inFragmentPractice/)
  })
})
